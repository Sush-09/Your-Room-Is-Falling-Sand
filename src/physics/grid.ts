export enum Cell {
  EMPTY,
  SAND,
  WATER,
  FIRE,
  WALL,
  AR_WALL,
}

const FIRE_LIFETIME = 30

export class Grid {
  readonly cells: Uint8Array
  private readonly arWalls: Uint8Array
  private readonly fireAge: Uint8Array
  private readonly moved: Uint8Array
  private gravity = 1

  constructor(
    readonly width = 320,
    readonly height = 180,
    private readonly random = Math.random,
  ) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
      throw new RangeError('Grid dimensions must be positive integers')
    }
    this.cells = new Uint8Array(width * height)
    this.arWalls = new Uint8Array(this.cells.length)
    this.fireAge = new Uint8Array(this.cells.length)
    this.moved = new Uint8Array(this.cells.length)
  }

  get gravityFlipped(): boolean {
    return this.gravity === -1
  }

  fireIntensity(index: number): number {
    return Math.min(1, (FIRE_LIFETIME - this.fireAge[index]) / 10)
  }

  flipGravity(): void {
    this.gravity *= -1
  }

  set(x: number, y: number, cell: Cell): void {
    if (!Number.isInteger(x) || !Number.isInteger(y) ||
        x < 0 || x >= this.width || y < 0 || y >= this.height) return
    const index = y * this.width + x
    if (cell === Cell.AR_WALL || (this.arWalls[index] && cell !== Cell.WALL && cell !== Cell.EMPTY)) return
    this.cells[index] = cell
    this.fireAge[index] = 0
  }

  cellAt(index: number): Cell {
    return this.cells[index] === Cell.WALL ? Cell.WALL : this.arWalls[index] || this.cells[index]
  }

  setARMask(mask: Uint8Array | null): void {
    if (!mask) {
      this.arWalls.fill(0)
      return
    }
    if (mask.length !== this.cells.length) throw new RangeError('Camera mask must match the grid')
    this.arWalls.set(mask)
  }

  clear(): void {
    this.cells.fill(Cell.EMPTY)
    this.fireAge.fill(0)
  }

  step(): boolean {
    let changed = false
    this.moved.fill(0)
    for (let row = 0; row < this.height; row++) {
      const y = this.gravity === 1 ? this.height - 1 - row : row
      const leftToRight = this.random() < 0.5
      for (let column = 0; column < this.width; column++) {
        const x = leftToRight ? column : this.width - 1 - column
        const index = y * this.width + x
        const cell = this.cells[index]
        if (cell === Cell.EMPTY || cell === Cell.WALL || this.moved[index]) continue

        if (cell === Cell.FIRE) {
          changed = true
          if (++this.fireAge[index] >= FIRE_LIFETIME) {
            this.cells[index] = Cell.EMPTY
            this.fireAge[index] = 0
            continue
          }
        }

        if (this.arWalls[index]) {
          if (this.lift(index, x, y)) changed = true
          continue
        }

        const nextY = y + (cell === Cell.FIRE ? -this.gravity : this.gravity)
        if (this.move(index, x, nextY)) {
          changed = true
          continue
        }

        const side = this.random() < 0.5 ? -1 : 1
        if (cell === Cell.WATER) {
          if (this.move(index, x + side, y) || this.move(index, x - side, y)) changed = true
        } else {
          if (this.move(index, x + side, nextY) || this.move(index, x - side, nextY)) changed = true
        }
      }
    }
    return changed
  }

  private lift(from: number, x: number, y: number): boolean {
    // Search a short distance toward the surface without crossing painted matter.
    for (let distance = 1; distance <= 6; distance++) {
      const targetY = y - distance * this.gravity
      if (targetY < 0 || targetY >= this.height) break
      if (this.move(from, x, targetY)) return true
      if (this.cells[targetY * this.width + x] !== Cell.EMPTY) break
    }
    return this.move(from, x - 1, y - this.gravity) || this.move(from, x + 1, y - this.gravity)
  }

  private move(from: number, x: number, y: number): boolean {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return false
    const to = y * this.width + x
    if (this.cells[to] !== Cell.EMPTY || this.arWalls[to]) return false
    this.cells[to] = this.cells[from]
    this.cells[from] = Cell.EMPTY
    this.fireAge[to] = this.fireAge[from]
    this.fireAge[from] = 0
    this.moved[to] = 1
    return true
  }
}
