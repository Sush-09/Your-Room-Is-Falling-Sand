import type { ImageSegmenter } from '@mediapipe/tasks-vision'
import { coverCrop, Foreground, silhouetteMask, thresholdMask } from './mask'

export type CameraMode = 'off' | 'ai' | 'dark' | 'bright'

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32/wasm'
const MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite'

export class Webcam {
  private readonly mask: Uint8Array
  private readonly foreground: Foreground
  private readonly sampler?: CanvasRenderingContext2D
  private stream?: MediaStream
  private opening?: Promise<boolean>
  private segmenter?: ImageSegmenter
  private loadingModel?: Promise<ImageSegmenter>
  private revision = 0
  private cameraGeneration = 0
  private mode: CameraMode = 'off'
  private lastVideoTime = -1
  private lastSampleTime = -Infinity
  private aspect = 0
  private background?: Uint8ClampedArray
  private backgroundSize = ''

  readonly thresholds = { dark: 80, bright: 200 }

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly width: number,
    private readonly height: number,
    private readonly onMask: (mask: Uint8Array | null) => void,
    private readonly onStatus: (status: string, mode: CameraMode) => void,
  ) {
    this.mask = new Uint8Array(width * height)
    this.foreground = new Foreground(width, height)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    this.sampler = canvas.getContext('2d', { willReadFrequently: true }) ?? undefined
  }

  async select(mode: CameraMode): Promise<void> {
    const revision = ++this.revision
    this.mode = 'off'
    this.onMask(null)
    if (mode === 'off') {
      this.stop()
      this.onStatus('No camera', 'off')
      return
    }

    this.onStatus(this.stream ? 'Starting collision mode…' : 'Waiting for camera permission…', mode)
    try {
      if (this.opening || !this.stream) {
        const generation = this.cameraGeneration
        this.opening ??= this.open(generation).finally(() => {
          if (generation === this.cameraGeneration) this.opening = undefined
        })
        if (!await this.opening) return
      }
      if (revision !== this.revision) return

      if (mode === 'ai') {
        this.onStatus('Loading AI silhouette…', mode)
        try {
          this.loadingModel ??= this.createSegmenter().catch(error => {
            this.loadingModel = undefined
            throw error
          })
          this.segmenter = await this.loadingModel
        } catch {
          if (revision === this.revision) this.fallback()
          return
        }
      }
      if (revision !== this.revision) return
      this.mode = mode
      this.invalidate()
      this.onStatus(mode === 'ai' ? 'AI silhouette active' : 'Threshold collision active', mode)
    } catch {
      if (revision !== this.revision) return
      this.stop()
      this.onStatus('Camera unavailable. Mouse and touch drawing are still active.', 'off')
    }
  }

  invalidate(): void {
    this.lastVideoTime = -1
    this.lastSampleTime = -Infinity
  }

  captureBackground(): boolean {
    if (this.mode !== 'ai' || this.video.readyState < 2 || !this.sampler) return false
    const aspect = this.video.clientWidth / this.video.clientHeight
    const crop = coverCrop(this.video.videoWidth, this.video.videoHeight, aspect)
    this.background = this.sample(crop).data
    this.backgroundSize = this.frameSize(aspect)
    this.invalidate()
    return true
  }

  update(time: number): void {
    if (this.mode === 'off' || !this.stream || this.video.readyState < 2) return
    const aspect = this.video.clientWidth / this.video.clientHeight
    if (!Number.isFinite(aspect) || aspect <= 0) return
    if (aspect !== this.aspect) this.invalidate()
    const interval = this.mode === 'ai' ? 1000 / 24 : 1000 / 30
    if (this.lastVideoTime === this.video.currentTime || time - this.lastSampleTime < interval) return

    this.aspect = aspect
    this.lastVideoTime = this.video.currentTime
    this.lastSampleTime = time
    const crop = coverCrop(this.video.videoWidth, this.video.videoHeight, aspect)
    try {
      if (this.mode === 'ai') {
        this.segmenter!.segmentForVideo(this.video, time, result => {
          // The float16 selfie model has a single person confidence channel.
          const confidence = result.confidenceMasks?.[0]
          if (!confidence) throw new Error('Selfie segmenter returned no mask')
          silhouetteMask(
            confidence.getAsFloat32Array(), confidence.width, confidence.height,
            this.mask, this.width, coverCrop(1, 1, aspect * this.video.videoHeight / this.video.videoWidth),
          )
          if (this.background && this.backgroundSize === this.frameSize(aspect)) {
            this.foreground.extend(this.mask, this.sample(crop).data, this.background)
          }
        })
      } else {
        thresholdMask(this.sample(crop).data, this.mask, this.thresholds[this.mode], this.mode === 'bright')
      }
      this.onMask(this.mask)
    } catch {
      if (this.mode === 'ai' && this.sampler) {
        this.fallback()
      } else {
        this.stop()
        this.onStatus('Camera processing unavailable. Mouse and touch drawing are still active.', 'off')
      }
    }
  }

  private async open(generation: number): Promise<boolean> {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } })
    if (generation !== this.cameraGeneration) {
      stream.getTracks().forEach(track => track.stop())
      return false
    }
    this.stream = stream
    for (const track of stream.getVideoTracks()) {
      track.addEventListener('ended', () => {
        if (this.stream !== stream) return
        this.stop()
        this.onStatus('Camera disconnected. Mouse and touch drawing are still active.', 'off')
      }, { once: true })
    }
    this.video.srcObject = stream
    await this.video.play()
    if (this.stream !== stream) return false
    this.video.hidden = false
    return true
  }

  private stop(): void {
    this.revision++
    this.cameraGeneration++
    this.mode = 'off'
    this.opening = undefined
    this.stream?.getTracks().forEach(track => track.stop())
    this.stream = undefined
    this.video.srcObject = null
    this.video.hidden = true
    this.background = undefined
    this.onMask(null)
  }

  private fallback(): void {
    this.mode = 'dark'
    this.onMask(null)
    this.invalidate()
    this.onStatus('AI unavailable. Dark threshold collision is active.', 'dark')
  }

  private sample(crop: ReturnType<typeof coverCrop>): ImageData {
    if (!this.sampler) throw new Error('Camera sampling canvas unavailable')
    this.sampler.setTransform(-1, 0, 0, 1, this.width, 0)
    this.sampler.drawImage(this.video, crop.x, crop.y, crop.width, crop.height, 0, 0, this.width, this.height)
    return this.sampler.getImageData(0, 0, this.width, this.height)
  }

  private frameSize(aspect: number): string {
    return `${this.video.videoWidth}:${this.video.videoHeight}:${aspect}`
  }

  private async createSegmenter(): Promise<ImageSegmenter> {
    const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision')
    const files = await FilesetResolver.forVisionTasks(WASM)
    return ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL },
      runningMode: 'VIDEO',
      outputCategoryMask: false,
      outputConfidenceMasks: true,
    })
  }
}
