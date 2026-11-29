import { Cell, Grid } from './physics/grid'
import { CanvasRenderer } from './render/canvas'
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

let selected = Cell.SAND
let paused = false
let dirty = true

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
  gravity.setAttribute('aria-pressed', String(grid.gravityFlipped))
})
clear.addEventListener('click', () => {
  grid.clear()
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
  elapsed = paused ? 0 : Math.min(elapsed + time - (previousTime ?? time), tick * 4)
  previousTime = time
  let stepped = false
  while (elapsed >= tick) {
    for (const current of strokes.values()) stamp(current)
    grid.step()
    elapsed -= tick
    stepped = true
  }
  if (stepped || dirty) renderer.draw(stepped)
  dirty = false
  requestAnimationFrame(frame)
}

requestAnimationFrame(frame)
