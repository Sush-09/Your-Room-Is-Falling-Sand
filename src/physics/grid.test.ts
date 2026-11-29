import { describe, expect, it } from 'vitest'
import { Cell, Grid } from './grid'

function at(grid: Grid, x: number, y: number): Cell {
  return grid.cells[y * grid.width + x]
}

function count(grid: Grid, cell: Cell): number {
  return grid.cells.reduce((total, value) => total + Number(value === cell), 0)
}

describe('sand', () => {
  it('falls one row per tick and settles at the floor', () => {
    const grid = new Grid(5, 4, () => 0)
    grid.set(2, 0, Cell.SAND)
    grid.step()
    expect(at(grid, 2, 0)).toBe(Cell.EMPTY)
    expect(at(grid, 2, 1)).toBe(Cell.SAND)
    for (let i = 0; i < 8; i++) grid.step()
    expect(at(grid, 2, 3)).toBe(Cell.SAND)
    expect(count(grid, Cell.SAND)).toBe(1)
  })

  it('slides diagonally and tries the opposite side when blocked', () => {
    const grid = new Grid(5, 4, () => 0)
    grid.set(2, 1, Cell.SAND)
    grid.set(1, 2, Cell.WALL)
    grid.set(2, 2, Cell.WALL)
    grid.step()
    expect(at(grid, 3, 2)).toBe(Cell.SAND)
  })

  it('forms layers in a bin and conserves every grain', () => {
    const grid = new Grid(5, 6, () => 0)
    for (let y = 0; y < grid.height; y++) {
      grid.set(0, y, Cell.WALL)
      grid.set(4, y, Cell.WALL)
    }
    for (let grain = 0; grain < 6; grain++) {
      grid.set(2, 0, Cell.SAND)
      for (let i = 0; i < grid.height; i++) grid.step()
    }
    for (const y of [4, 5]) {
      for (const x of [1, 2, 3]) expect(at(grid, x, y)).toBe(Cell.SAND)
    }
    expect(count(grid, Cell.SAND)).toBe(6)
    expect(count(grid, Cell.WALL)).toBe(12)
  })
})

describe('water', () => {
  it('prefers falling and moves horizontally only when supported', () => {
    const grid = new Grid(6, 4, () => 0.75)
    grid.set(2, 2, Cell.WATER)
    grid.step()
    expect(at(grid, 2, 3)).toBe(Cell.WATER)
    grid.step()
    expect(at(grid, 3, 3)).toBe(Cell.WATER)
    expect(at(grid, 4, 3)).toBe(Cell.EMPTY)
    expect(count(grid, Cell.WATER)).toBe(1)
  })

  it('disperses a column into a broad layer along the floor', () => {
    const grid = new Grid(9, 6, () => 0.75)
    for (let y = 0; y < 5; y++) grid.set(2, y, Cell.WATER)
    for (let i = 0; i < 16; i++) grid.step()
    expect(Array.from(grid.cells.subarray(45)).filter(cell => cell === Cell.WATER)).toHaveLength(5)
    expect(count(grid, Cell.WATER)).toBe(5)
  })

  it('tries the opposite side of a wall and falls off the platform', () => {
    const grid = new Grid(5, 5, () => 0)
    grid.set(2, 1, Cell.WATER)
    grid.set(1, 1, Cell.WALL)
    grid.set(2, 2, Cell.WALL)
    grid.step()
    expect(at(grid, 3, 1)).toBe(Cell.WATER)
    grid.step()
    expect(at(grid, 3, 2)).toBe(Cell.WATER)
    expect(count(grid, Cell.WALL)).toBe(2)
  })
})

describe('barriers and bounds', () => {
  it.each([Cell.SAND, Cell.WATER, Cell.FIRE])('contains material %i within solid walls', material => {
    const grid = new Grid(3, 3, () => 0)
    grid.cells.fill(Cell.WALL)
    grid.set(1, 1, material)
    grid.step()
    expect(at(grid, 1, 1)).toBe(material)
    expect(count(grid, Cell.WALL)).toBe(8)
  })

  it('never wraps a movement or an out-of-bounds paint into the next row', () => {
    const grid = new Grid(3, 3, () => 0.75)
    grid.set(2, 1, Cell.WATER)
    grid.set(1, 1, Cell.WALL)
    grid.set(2, 2, Cell.WALL)
    grid.set(3, 1, Cell.FIRE)
    grid.set(-1, 2, Cell.SAND)
    grid.step()
    expect(at(grid, 2, 1)).toBe(Cell.WATER)
    expect(at(grid, 0, 2)).toBe(Cell.EMPTY)
  })
})

describe('fire and gravity', () => {
  it('rises once per tick and expires even when it reaches the ceiling', () => {
    const grid = new Grid(3, 5, () => 0)
    grid.set(1, 4, Cell.FIRE)
    grid.step()
    expect(at(grid, 1, 3)).toBe(Cell.FIRE)
    expect(grid.fireIntensity(10)).toBe(1)
    for (let i = 0; i < 28; i++) grid.step()
    expect(at(grid, 1, 0)).toBe(Cell.FIRE)
    expect(grid.fireIntensity(1)).toBeCloseTo(0.1)
    grid.step()
    expect(count(grid, Cell.FIRE)).toBe(0)
  })

  it('reverses all moving elements and leaves walls in place', () => {
    const grid = new Grid(5, 5, () => 0)
    grid.set(0, 2, Cell.SAND)
    grid.set(1, 2, Cell.WATER)
    grid.set(2, 2, Cell.FIRE)
    grid.set(3, 2, Cell.WALL)
    grid.flipGravity()
    grid.step()
    expect(grid.gravityFlipped).toBe(true)
    expect(at(grid, 0, 1)).toBe(Cell.SAND)
    expect(at(grid, 1, 1)).toBe(Cell.WATER)
    expect(at(grid, 2, 3)).toBe(Cell.FIRE)
    expect(at(grid, 3, 2)).toBe(Cell.WALL)
    grid.flipGravity()
    grid.step()
    expect(at(grid, 0, 2)).toBe(Cell.SAND)
    expect(at(grid, 1, 2)).toBe(Cell.WATER)
    expect(at(grid, 2, 2)).toBe(Cell.FIRE)
  })

  it('clears all cells and gives newly painted fire a full lifetime', () => {
    const grid = new Grid(1, 1)
    grid.set(0, 0, Cell.FIRE)
    for (let i = 0; i < 29; i++) grid.step()
    grid.clear()
    expect(at(grid, 0, 0)).toBe(Cell.EMPTY)
    grid.set(0, 0, Cell.FIRE)
    grid.step()
    expect(at(grid, 0, 0)).toBe(Cell.FIRE)
  })
})

describe('AR walls', () => {
  it('blocks sand and water and clears only the camera collision layer', () => {
    const grid = new Grid(3, 4, () => 0)
    const mask = new Uint8Array(grid.cells.length)
    mask.fill(Cell.AR_WALL, 6, 9)
    grid.set(0, 2, Cell.WALL)
    grid.set(1, 1, Cell.SAND)
    grid.set(2, 1, Cell.WATER)
    grid.setARMask(mask)
    grid.step()
    expect(grid.cellAt(6)).toBe(Cell.WALL)
    expect(grid.cellAt(7)).toBe(Cell.AR_WALL)
    expect(at(grid, 1, 1)).toBe(Cell.SAND)
    expect(at(grid, 2, 1)).toBe(Cell.WATER)

    grid.setARMask(null)
    grid.step()
    expect(grid.cellAt(6)).toBe(Cell.WALL)
    expect(at(grid, 1, 2)).toBe(Cell.SAND)
    expect(at(grid, 2, 2)).toBe(Cell.WATER)
  })

  it.each([Cell.SAND, Cell.WATER])('lifts newly covered material %i to the surface without losing it', material => {
    const grid = new Grid(3, 5, () => 0)
    const mask = new Uint8Array(grid.cells.length)
    grid.set(1, 3, material)
    mask[7] = mask[10] = Cell.AR_WALL
    grid.setARMask(mask)
    grid.step()
    expect(at(grid, 1, 1)).toBe(material)
    expect(grid.cellAt(10)).toBe(Cell.AR_WALL)
    expect(count(grid, material)).toBe(1)
  })

  it('preserves a trapped particle until the camera barrier moves away', () => {
    const grid = new Grid(1, 4)
    grid.set(0, 0, Cell.WALL)
    grid.set(0, 2, Cell.SAND)
    grid.setARMask(Uint8Array.of(0, Cell.AR_WALL, Cell.AR_WALL, 0))
    grid.step()
    expect(at(grid, 0, 2)).toBe(Cell.SAND)
    grid.setARMask(null)
    grid.step()
    expect(at(grid, 0, 3)).toBe(Cell.SAND)
  })

  it('lifts against flipped gravity and leaves camera walls active after clear', () => {
    const grid = new Grid(1, 4)
    grid.set(0, 1, Cell.SAND)
    grid.setARMask(Uint8Array.of(0, Cell.AR_WALL, 0, 0))
    grid.flipGravity()
    grid.step()
    expect(at(grid, 0, 2)).toBe(Cell.SAND)
    grid.clear()
    expect(grid.cellAt(1)).toBe(Cell.AR_WALL)
    expect(count(grid, Cell.SAND)).toBe(0)
  })
})
