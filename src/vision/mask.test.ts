import { describe, expect, it } from 'vitest'
import { Cell } from '../physics/grid'
import { coverCrop, Foreground, silhouetteMask, thresholdMask } from './mask'

const wall = Cell.AR_WALL

describe('camera masks', () => {
  it('matches a centered cover crop in portrait and landscape', () => {
    expect(coverCrop(640, 480, 0.5)).toEqual({ x: 200, y: 0, width: 240, height: 480 })
    expect(coverCrop(640, 480, 2)).toEqual({ x: 0, y: 80, width: 640, height: 320 })
  })

  it('mirrors and thresholds the person confidence inside the same center crop', () => {
    const mask = new Uint8Array(4)
    const confidence = Float32Array.of(1, 0.49, 0.5, 0, 0, 0.8, 0.1, 1)
    silhouetteMask(confidence, 4, 2, mask, 2, coverCrop(1, 1, 0.5), true)
    expect([...mask]).toEqual([wall, 0, 0, wall])
    silhouetteMask(confidence, 4, 2, mask, 2, coverCrop(1, 1, 0.5), false)
    expect([...mask]).toEqual([0, wall, wall, 0])
  })

  it('makes dark and bright pixels solid with inclusive cutoffs', () => {
    const rgb = Uint8ClampedArray.of(0, 0, 0, 255, 80, 80, 80, 255, 255, 255, 255, 255)
    const mask = new Uint8Array(3)
    thresholdMask(rgb, mask, 80, false)
    expect([...mask]).toEqual([wall, wall, 0])
    thresholdMask(rgb, mask, 80, true)
    expect([...mask]).toEqual([0, wall, wall])
  })

  it('extends the silhouette into connected foreground without row wrapping', () => {
    const mask = Uint8Array.of(0, 0, wall, 0, 0, 0, 0, 0, 0)
    const background = new Uint8ClampedArray(mask.length * 4)
    const pixels = background.slice()
    for (const index of [1, 3, 4, 6]) pixels[index * 4] = 255
    new Foreground(3, 3).extend(mask, pixels, background)
    expect([...mask]).toEqual([0, wall, wall, wall, wall, 0, wall, 0, 0])

    mask.set([0, 0, wall, 0, 0, 0, 0, 0, 0])
    pixels[4] = 0
    new Foreground(3, 3).extend(mask, pixels, background)
    expect([...mask]).toEqual([0, 0, wall, 0, 0, 0, 0, 0, 0])
  })
})
