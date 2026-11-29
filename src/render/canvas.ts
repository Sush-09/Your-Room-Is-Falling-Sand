import { Cell, type Grid } from '../physics/grid'

const palette = [
  [12, 17, 25],
  [232, 180, 103],
  [67, 163, 237],
  [255, 112, 52],
  [130, 145, 163],
]

export class CanvasRenderer {
  private readonly pixels: ImageData
  private readonly context: CanvasRenderingContext2D
  private frame = 0

  constructor(canvas: HTMLCanvasElement, private readonly grid: Grid) {
    canvas.width = grid.width
    canvas.height = grid.height
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Canvas 2D is unavailable')
    this.context = context
    this.pixels = context.createImageData(grid.width, grid.height)
    this.pixels.data.fill(255)
  }

  draw(animate = true): void {
    if (animate) this.frame++
    const bytes = this.pixels.data
    for (let i = 0; i < this.grid.cells.length; i++) {
      const cell = this.grid.cells[i]
      const color = palette[cell]
      const seed = cell === Cell.FIRE ? i + (this.frame >> 1) * 104729 : i
      const noise = (Math.imul(seed ^ (seed >>> 8), 0x45d9f3b) >>> 24) / 255 - 0.5
      const variation = noise * (cell === Cell.EMPTY ? 0 : cell === Cell.FIRE ? 72 : 26)
      const offset = i * 4
      const intensity = cell === Cell.FIRE ? this.grid.fireIntensity(i) : 1
      const background = palette[Cell.EMPTY]
      for (let channel = 0; channel < 3; channel++) {
        bytes[offset + channel] = background[channel] +
          (color[channel] + variation - background[channel]) * intensity
      }
    }
    this.context.putImageData(this.pixels, 0, 0)
  }
}
