import { afterEach, describe, expect, it, vi } from 'vitest'
import { Cell } from '../physics/grid'
import { Webcam } from './webcam'

function setup(getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>, secure = true) {
  vi.stubGlobal('isSecureContext', secure)
  vi.stubGlobal('navigator', { mediaDevices: getUserMedia ? { getUserMedia } : undefined })
  const sampler = {
    setTransform: vi.fn(),
    drawImage: vi.fn(),
    getImageData: vi.fn(() => ({ data: Uint8ClampedArray.of(0, 0, 0, 255, 255, 255, 255, 255) })),
  }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => sampler }) })
  const video = {
    srcObject: null as MediaStream | null,
    hidden: true,
    dataset: {} as DOMStringMap,
    play: vi.fn(async () => {}),
    readyState: 2,
    currentTime: 1,
    clientWidth: 2,
    clientHeight: 1,
    videoWidth: 2,
    videoHeight: 1,
  }
  const masks = vi.fn<(mask: Uint8Array | null) => void>()
  const status = vi.fn()
  const webcam = new Webcam(video as unknown as HTMLVideoElement, 2, 1, masks, status)
  return { webcam, video, masks, status, sampler }
}

function makeStream(facingMode?: string) {
  const track = { stop: vi.fn(), addEventListener: vi.fn(), getSettings: () => ({ facingMode }) }
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream
  return { stream, track }
}

afterEach(() => vi.unstubAllGlobals())

describe('webcam lifecycle', () => {
  it('returns to no-camera mode when permission is denied', async () => {
    const getUserMedia = vi.fn(async () => { throw new DOMException('Denied', 'NotAllowedError') })
    const { webcam, video, masks, status } = setup(getUserMedia)
    await webcam.select('ai')
    expect(getUserMedia).toHaveBeenCalledWith({
      video: expect.objectContaining({ facingMode: { ideal: 'user' } }),
    })
    expect(video.hidden).toBe(true)
    expect(masks).toHaveBeenLastCalledWith(null)
    expect(status).toHaveBeenLastCalledWith(expect.stringContaining('Camera access is blocked'), 'off')
  })

  it('samples the mirrored frame, switches polarity on the same stream, and releases the camera', async () => {
    const { stream, track } = makeStream()
    const getUserMedia = vi.fn(async () => stream)
    const { webcam, video, masks, sampler } = setup(getUserMedia)
    await webcam.select('dark')
    webcam.update(100)
    expect(video.hidden).toBe(false)
    expect(sampler.setTransform).toHaveBeenCalledWith(-1, 0, 0, 1, 2, 0)
    expect(masks).toHaveBeenLastCalledWith(Uint8Array.of(Cell.AR_WALL, 0))

    await webcam.select('bright')
    webcam.update(140)
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(masks).toHaveBeenLastCalledWith(Uint8Array.of(0, Cell.AR_WALL))

    await webcam.select('off')
    expect(track.stop).toHaveBeenCalledOnce()
    expect(video.hidden).toBe(true)
    expect(video.srcObject).toBeNull()
    expect(masks).toHaveBeenLastCalledWith(null)
  })

  it('stops a late permission grant after the user switches back to no camera', async () => {
    const { stream, track } = makeStream()
    let grant!: (stream: MediaStream) => void
    const { webcam, video } = setup(() => new Promise(resolve => { grant = resolve }))
    const request = webcam.select('dark')
    await webcam.select('off')
    grant(stream)
    await request
    expect(track.stop).toHaveBeenCalledOnce()
    expect(video.play).not.toHaveBeenCalled()
    expect(video.hidden).toBe(true)
  })

  it('explains insecure contexts before requesting access', async () => {
    const getUserMedia = vi.fn()
    const { webcam, status } = setup(getUserMedia, false)
    await webcam.select('dark')
    expect(getUserMedia).not.toHaveBeenCalled()
    expect(status).toHaveBeenLastCalledWith(expect.stringContaining('requires HTTPS or localhost'), 'off')
  })

  it('falls back when the browser lacks the camera API', async () => {
    const { webcam, status } = setup()
    await webcam.select('dark')
    expect(status).toHaveBeenLastCalledWith(expect.stringContaining('unavailable in this browser'), 'off')
  })

  it('releases the front camera before requesting the rear and stops mirroring', async () => {
    const front = makeStream('user')
    const rear = makeStream('environment')
    const getUserMedia = vi.fn()
      .mockResolvedValueOnce(front.stream)
      .mockImplementationOnce(async () => {
        expect(front.track.stop).toHaveBeenCalledOnce()
        return rear.stream
      })
    const { webcam, video, sampler } = setup(getUserMedia)
    await webcam.select('dark')
    webcam.update(100)
    await webcam.select('dark', 'environment')
    webcam.update(150)
    expect(getUserMedia).toHaveBeenLastCalledWith({
      video: expect.objectContaining({ facingMode: { exact: 'environment' } }),
    })
    expect(video.dataset.facing).toBe('environment')
    expect(sampler.setTransform).toHaveBeenLastCalledWith(1, 0, 0, 1, 0, 0)
  })

  it('reopens the front camera when a rear camera is unavailable', async () => {
    const front = makeStream()
    const getUserMedia = vi.fn()
      .mockRejectedValueOnce(new DOMException('No rear camera', 'OverconstrainedError'))
      .mockResolvedValueOnce(front.stream)
    const { webcam, video, status } = setup(getUserMedia)
    await webcam.select('dark', 'environment')
    expect(webcam.facingMode).toBe('user')
    expect(video.hidden).toBe(false)
    expect(status).toHaveBeenLastCalledWith(expect.stringContaining('Rear camera unavailable'), 'dark')
  })

  it('waits for usable metadata and recomputes the crop on orientation changes', async () => {
    const { stream } = makeStream()
    const { webcam, video, sampler } = setup(async () => stream)
    await webcam.select('bright')
    video.videoWidth = 0
    webcam.update(50)
    expect(sampler.drawImage).not.toHaveBeenCalled()
    video.videoWidth = 2
    webcam.update(100)
    expect(sampler.drawImage).toHaveBeenLastCalledWith(video, 0, 0, 2, 1, 0, 0, 2, 1)
    video.clientWidth = 1
    video.clientHeight = 2
    webcam.update(150)
    expect(sampler.drawImage).toHaveBeenLastCalledWith(video, 0.75, 0, 0.5, 1, 0, 0, 2, 1)
  })
})
