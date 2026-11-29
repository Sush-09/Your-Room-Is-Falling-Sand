import { Cell, Grid } from './physics/grid'
import { CanvasRenderer } from './render/canvas'
import { Webcam, type CameraFacing, type CameraMode } from './vision/webcam'
import './style.css'

const grid = new Grid()
const canvas = document.querySelector<HTMLCanvasElement>('#simulation')!
const renderer = new CanvasRenderer(canvas, grid)
const brushSize = document.querySelector<HTMLInputElement>('#brush-size')!
const brushValue = document.querySelector<HTMLOutputElement>('#brush-value')!
const pause = document.querySelector<HTMLButtonElement>('#pause')!
const gravity = document.querySelector<HTMLButtonElement>('#gravity')!
const clear = document.querySelector<HTMLButtonElement>('#clear')!
const elements = document.querySelectorAll<HTMLButtonElement>('#elements button')
const hud = document.querySelector<HTMLElement>('#simulation-controls')!
const hudToggle = document.querySelector<HTMLButtonElement>('#hud-toggle')!
const compactHud = window.matchMedia('(max-width: 36rem), (max-height: 32rem) and (pointer: coarse)')

function setHudExpanded(expanded: boolean): void {
  hud.hidden = !expanded
  hudToggle.setAttribute('aria-expanded', String(expanded))
  hudToggle.textContent = expanded ? 'Hide controls' : 'Controls'
}

function updateHudLayout(): void {
  hudToggle.hidden = !compactHud.matches
  if (compactHud.matches && hud.contains(document.activeElement)) hudToggle.focus()
  setHudExpanded(!compactHud.matches)
}

hudToggle.addEventListener('click', () => setHudExpanded(hud.hidden))
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !compactHud.matches || hud.hidden || event.defaultPrevented) return
  setHudExpanded(false)
  hudToggle.focus()
})
compactHud.addEventListener('change', updateHudLayout)
updateHudLayout()

let selected = Cell.SAND
let paused = false
let dirty = true
let needsPhysics = false

const cameraMode = document.querySelector<HTMLSelectElement>('#camera-mode')!
const cameraFacing = document.querySelector<HTMLSelectElement>('#camera-facing')!
const cameraFacingControls = document.querySelector<HTMLLabelElement>('#camera-facing-controls')!
const cameraStatus = document.querySelector<HTMLParagraphElement>('#camera-status')!
const threshold = document.querySelector<HTMLInputElement>('#threshold')!
const thresholdValue = document.querySelector<HTMLOutputElement>('#threshold-value')!
const thresholdControls = document.querySelector<HTMLLabelElement>('#threshold-controls')!
const backgroundControls = document.querySelector<HTMLDivElement>('#background-controls')!
const captureBackground = document.querySelector<HTMLButtonElement>('#capture-background')!
const webcam = new Webcam(
  document.querySelector<HTMLVideoElement>('#webcam')!,
  grid.width,
  grid.height,
  mask => {
    grid.setARMask(mask)
    dirty = true
    needsPhysics = true
  },
  (status, mode) => {
    cameraMode.value = mode
    cameraFacing.value = webcam.facingMode
    cameraFacingControls.hidden = mode === 'off'
    cameraStatus.textContent = status
    thresholdControls.hidden = mode !== 'dark' && mode !== 'bright'
    if (mode === 'dark' || mode === 'bright') {
      threshold.value = String(webcam.thresholds[mode])
      thresholdValue.value = threshold.value
    }
    backgroundControls.hidden = mode !== 'ai' || !status.endsWith('AI silhouette active')
  },
)

cameraMode.value = 'off'
cameraMode.addEventListener('change', () => { void webcam.select(cameraMode.value as CameraMode) })
cameraFacing.addEventListener('change', () => {
  void webcam.select(cameraMode.value as CameraMode, cameraFacing.value as CameraFacing)
})
threshold.addEventListener('input', () => {
  const mode = cameraMode.value
  if (mode !== 'dark' && mode !== 'bright') return
  webcam.thresholds[mode] = threshold.valueAsNumber
  thresholdValue.value = threshold.value
  webcam.invalidate()
})
captureBackground.addEventListener('click', () => {
  cameraStatus.textContent = webcam.captureBackground() ? 'Background captured' : 'Camera frame unavailable. Try again.'
})
window.addEventListener('pagehide', () => { void webcam.select('off') })

for (const button of elements) {
  button.addEventListener('click', () => {
    selected = Number(button.dataset.cell)
    for (const option of elements) option.setAttribute('aria-pressed', String(option === button))
  })
}

brushSize.addEventListener('input', () => { brushValue.value = brushSize.value })
pause.addEventListener('click', () => {
  paused = !paused
  pause.textContent = paused ? 'Resume' : 'Pause'
})
gravity.addEventListener('click', () => {
  grid.flipGravity()
  needsPhysics = true
  gravity.setAttribute('aria-pressed', String(grid.gravityFlipped))
})
clear.addEventListener('click', () => {
  grid.clear()
  needsPhysics = false
  dirty = true
})

interface Point { x: number; y: number }
const strokes = new Map<number, Point>()

function point(event: PointerEvent): Point {
  const rect = canvas.getBoundingClientRect()
  return {
    x: Math.max(0, Math.min(grid.width - 1, Math.floor((event.clientX - rect.left) * grid.width / rect.width))),
    y: Math.max(0, Math.min(grid.height - 1, Math.floor((event.clientY - rect.top) * grid.height / rect.height))),
  }
}

function stamp({ x, y }: Point): void {
  const size = brushSize.valueAsNumber
  const radius = size / 2
  const offset = Math.floor(size / 2)
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const dx = column + 0.5 - radius
      const dy = row + 0.5 - radius
      if (dx * dx + dy * dy <= radius * radius) {
        grid.set(x + column - offset, y + row - offset, selected)
      }
    }
  }
  dirty = true
  needsPhysics = true
}

canvas.addEventListener('pointerdown', event => {
  if (event.button !== 0) return
  const current = point(event)
  strokes.set(event.pointerId, current)
  canvas.setPointerCapture(event.pointerId)
  stamp(current)
})

canvas.addEventListener('pointermove', event => {
  const previous = strokes.get(event.pointerId)
  if (!previous) return
  const current = point(event)
  const dx = current.x - previous.x
  const dy = current.y - previous.y
  const steps = Math.max(Math.abs(dx), Math.abs(dy), 1)
  for (let i = 1; i <= steps; i++) {
    stamp({ x: previous.x + Math.round(dx * i / steps), y: previous.y + Math.round(dy * i / steps) })
  }
  strokes.set(event.pointerId, current)
})

for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
  canvas.addEventListener(name, event => { strokes.delete(event.pointerId) })
}

const tick = 1000 / 60
let previousTime: number | undefined
let elapsed = 0

function frame(time: number): void {
  webcam.update(time)
  elapsed = paused || !needsPhysics ? 0 : Math.min(elapsed + time - (previousTime ?? time), tick * 2)
  previousTime = time
  let stepped = false
  while (elapsed >= tick && needsPhysics) {
    for (const current of strokes.values()) stamp(current)
    needsPhysics = grid.step() || strokes.size > 0
    elapsed -= tick
    stepped = true
  }
  if (stepped || dirty) renderer.draw(stepped)
  dirty = false
  requestAnimationFrame(frame)
}

requestAnimationFrame(frame)
