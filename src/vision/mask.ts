import { Cell } from '../physics/grid'

export function coverCrop(width: number, height: number, aspect: number) {
  const cropWidth = Math.min(width, height * aspect)
  const cropHeight = Math.min(height, width / aspect)
  return {
    x: (width - cropWidth) / 2,
    y: (height - cropHeight) / 2,
    width: cropWidth,
    height: cropHeight,
  }
}

export function silhouetteMask(
  confidence: Float32Array,
  confidenceWidth: number,
  confidenceHeight: number,
  mask: Uint8Array,
  width: number,
  crop: ReturnType<typeof coverCrop>,
  mirrored: boolean,
): void {
  const height = mask.length / width
  for (let y = 0; y < height; y++) {
    const sourceY = Math.floor((crop.y + (y + 0.5) * crop.height / height) * confidenceHeight)
    for (let x = 0; x < width; x++) {
      const sampleX = mirrored ? width - x - 0.5 : x + 0.5
      const sourceX = Math.floor((crop.x + sampleX * crop.width / width) * confidenceWidth)
      mask[y * width + x] = confidence[sourceY * confidenceWidth + sourceX] >= 0.5 ? Cell.AR_WALL : 0
    }
  }
}

export function thresholdMask(pixels: Uint8ClampedArray, mask: Uint8Array, threshold: number, bright: boolean): void {
  for (let i = 0; i < mask.length; i++) {
    const p = i * 4
    const luminance = (54 * pixels[p] + 183 * pixels[p + 1] + 19 * pixels[p + 2]) / 256
    mask[i] = (bright ? luminance >= threshold : luminance <= threshold) ? Cell.AR_WALL : 0
  }
}

export class Foreground {
  private readonly queue: Int32Array
  private readonly changed: Uint8Array

  constructor(private readonly width: number, height: number) {
    this.queue = new Int32Array(width * height)
    this.changed = new Uint8Array(width * height)
  }

  extend(mask: Uint8Array, pixels: Uint8ClampedArray, background: Uint8ClampedArray): void {
    let length = 0
    for (let i = 0; i < mask.length; i++) {
      if (mask[i]) this.queue[length++] = i
      const p = i * 4
      const difference = Math.abs(pixels[p] - background[p]) +
        Math.abs(pixels[p + 1] - background[p + 1]) +
        Math.abs(pixels[p + 2] - background[p + 2])
      this.changed[i] = Number(difference >= 105)
    }
    const visit = (index: number) => {
      if (this.changed[index] && !mask[index]) {
        mask[index] = Cell.AR_WALL
        this.queue[length++] = index
      }
    }
    for (let i = 0; i < length; i++) {
      const index = this.queue[i]
      const x = index % this.width
      if (x > 0) visit(index - 1)
      if (x + 1 < this.width) visit(index + 1)
      if (index >= this.width) visit(index - this.width)
      if (index + this.width < mask.length) visit(index + this.width)
    }
  }
}
