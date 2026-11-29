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
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas 2D is unavailable')
    this.context = context
    this.pixels = context.createImageData(grid.width, grid.height)
  }

  draw(animate = true): void {
    if (animate) this.frame++
    const bytes = this.pixels.data
    for (let i = 0; i < this.grid.cells.length; i++) {
      const cell = this.grid.cellAt(i)
      const offset = i * 4
      if (cell === Cell.EMPTY || cell === Cell.AR_WALL) {
        bytes[offset + 3] = 0
        continue
      }
      const color = palette[cell]
      const seed = cell === Cell.FIRE ? i + (this.frame >> 1) * 104729 : i
      const noise = (Math.imul(seed ^ (seed >>> 8), 0x45d9f3b) >>> 24) / 255 - 0.5
      const variation = noise * (cell === Cell.FIRE ? 72 : 26)
      for (let channel = 0; channel < 3; channel++) {
        bytes[offset + channel] = color[channel] + variation
      }
      bytes[offset + 3] = cell === Cell.FIRE ? this.grid.fireIntensity(i) * 255 : 255
    }
    this.context.putImageData(this.pixels, 0, 0)
  }
}
