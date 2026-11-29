import type { ImageSegmenter } from '@mediapipe/tasks-vision'
import { coverCrop, Foreground, silhouetteMask, thresholdMask } from './mask'

export type CameraMode = 'off' | 'ai' | 'dark' | 'bright'
export type CameraFacing = 'user' | 'environment'

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32/wasm'
const MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite'

function cameraError(error: unknown): string {
  const name = error instanceof Error ? error.name : ''
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera access is blocked. Allow camera access in your browser and try again.'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No compatible camera was found.'
    case 'NotReadableError':
    case 'AbortError':
      return 'The camera could not start. Close other apps using it and try again.'
    default:
      return 'The camera could not start.'
  }
}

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
  private facing: CameraFacing = 'user'
  private cameraNotice = ''
  private mode: CameraMode = 'off'
  private lastVideoTime = -1
  private lastSampleTime = -Infinity
  private lastFrameSize = ''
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

  get facingMode(): CameraFacing {
    return this.facing
  }

  async select(mode: CameraMode, facing = this.facing): Promise<void> {
    const revision = ++this.revision
    this.mode = 'off'
    this.onMask(null)
    if (mode === 'off') {
      this.releaseCamera()
      this.onStatus('No camera', 'off')
      return
    }

    if (globalThis.isSecureContext === false || typeof navigator.mediaDevices?.getUserMedia !== 'function') {
      this.releaseCamera()
      const message = globalThis.isSecureContext === false
        ? 'Camera access requires HTTPS or localhost.'
        : 'Camera access is unavailable in this browser.'
      this.onStatus(`${message} Mouse and touch drawing are still active.`, 'off')
      return
    }

    if (facing !== this.facing) {
      this.releaseCamera()
      this.facing = facing
    }

    this.onStatus(this.stream ? 'Starting collision mode…' : 'Waiting for camera permission…', mode)
    try {
      if (this.opening || !this.stream) {
        const generation = this.cameraGeneration
        this.opening ??= this.open(generation, facing).finally(() => {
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
      const status = mode === 'ai' ? 'AI silhouette active' : 'Threshold collision active'
      this.onStatus(this.cameraNotice + status, mode)
    } catch (error) {
      if (revision !== this.revision) return
      this.releaseCamera()
      this.onStatus(`${cameraError(error)} Mouse and touch drawing are still active.`, 'off')
    }
  }

  invalidate(): void {
    this.lastVideoTime = -1
    this.lastSampleTime = -Infinity
  }

  captureBackground(): boolean {
    const frame = this.frameGeometry()
    if (this.mode !== 'ai' || !frame || !this.sampler) return false
    try {
      this.background = this.sample(frame.crop).data
      this.backgroundSize = frame.key
      this.invalidate()
      return true
    } catch {
      return false
    }
  }

  update(time: number): void {
    if (this.mode === 'off' || !this.stream) return
    const interval = this.mode === 'ai' ? 1000 / 15 : 1000 / 30
    if (time - this.lastSampleTime < interval) return
    const frame = this.frameGeometry()
    if (!frame || (this.lastFrameSize === frame.key && this.lastVideoTime === this.video.currentTime)) return

    this.lastFrameSize = frame.key
    this.lastVideoTime = this.video.currentTime
    this.lastSampleTime = time
    const { crop, key } = frame
    try {
      if (this.mode === 'ai') {
        this.segmenter!.segmentForVideo(this.video, time, result => {
          // The float16 selfie model has a single person confidence channel.
          const confidence = result.confidenceMasks?.[0]
          if (!confidence) throw new Error('Selfie segmenter returned no mask')
          silhouetteMask(
            confidence.getAsFloat32Array(), confidence.width, confidence.height,
            this.mask, this.width, frame.normalizedCrop, this.facing === 'user',
          )
          if (this.background && this.backgroundSize === key) {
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
        this.mode = 'off'
        this.releaseCamera()
        this.onStatus('Camera processing unavailable. Mouse and touch drawing are still active.', 'off')
      }
    }
  }

  private async open(generation: number, facing: CameraFacing): Promise<boolean> {
    const requestedFacing = facing
    const video = {
      width: { ideal: 640 },
      height: { ideal: 480 },
      frameRate: { ideal: 24, max: 30 },
    }
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { ...video, facingMode: facing === 'environment' ? { exact: facing } : { ideal: facing } },
      })
    } catch (error) {
      if (generation !== this.cameraGeneration) return false
      const name = error instanceof Error ? error.name : ''
      if (facing !== 'environment' || (name !== 'OverconstrainedError' && name !== 'NotFoundError')) throw error
      facing = 'user'
      stream = await navigator.mediaDevices.getUserMedia({ video: { ...video, facingMode: { ideal: 'user' } } })
    }
    if (generation !== this.cameraGeneration) {
      stream.getTracks().forEach(track => track.stop())
      return false
    }
    this.stream = stream
    const tracks = stream.getVideoTracks()
    const actualFacing = tracks[0]?.getSettings?.().facingMode
    this.facing = actualFacing === 'user' || actualFacing === 'environment' ? actualFacing : facing
    if (requestedFacing === 'environment' && this.facing === 'user') {
      this.cameraNotice = 'Rear camera unavailable. Using the front camera. '
    }
    this.video.dataset.facing = this.facing
    for (const track of tracks) {
      track.addEventListener('ended', () => {
        if (this.stream !== stream) return
        this.mode = 'off'
        this.revision++
        this.releaseCamera()
        this.onStatus('Camera disconnected. Mouse and touch drawing are still active.', 'off')
      }, { once: true })
    }
    this.video.srcObject = stream
    this.video.hidden = false
    await this.video.play()
    return this.stream === stream
  }

  private releaseCamera(): void {
    this.cameraGeneration++
    this.opening = undefined
    this.stream?.getTracks().forEach(track => track.stop())
    this.stream = undefined
    this.video.srcObject = null
    this.video.hidden = true
    this.background = undefined
    this.cameraNotice = ''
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
    const mirrored = this.facing === 'user'
    this.sampler.setTransform(mirrored ? -1 : 1, 0, 0, 1, mirrored ? this.width : 0, 0)
    this.sampler.drawImage(this.video, crop.x, crop.y, crop.width, crop.height, 0, 0, this.width, this.height)
    return this.sampler.getImageData(0, 0, this.width, this.height)
  }

  private frameGeometry() {
    const { clientWidth, clientHeight, videoWidth, videoHeight, readyState } = this.video
    if (readyState < 2 || !clientWidth || !clientHeight || !videoWidth || !videoHeight) return
    const aspect = clientWidth / clientHeight
    const crop = coverCrop(videoWidth, videoHeight, aspect)
    return {
      crop,
      key: `${videoWidth}:${videoHeight}:${aspect}`,
      normalizedCrop: {
        x: crop.x / videoWidth,
        y: crop.y / videoHeight,
        width: crop.width / videoWidth,
        height: crop.height / videoHeight,
      },
    }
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
