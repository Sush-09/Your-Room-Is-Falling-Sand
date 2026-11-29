import { afterEach, describe, expect, it, vi } from 'vitest'
import { Cell } from '../physics/grid'
import { Webcam } from './webcam'

function setup(getUserMedia: () => Promise<MediaStream>) {
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
  const sampler = {
    setTransform: vi.fn(),
    drawImage: vi.fn(),
    getImageData: vi.fn(() => ({ data: Uint8ClampedArray.of(0, 0, 0, 255, 255, 255, 255, 255) })),
  }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => sampler }) })
  const video = {
    srcObject: null as MediaStream | null,
    hidden: true,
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

function makeStream() {
  const track = { stop: vi.fn(), addEventListener: vi.fn() }
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream
  return { stream, track }
}

afterEach(() => vi.unstubAllGlobals())

describe('webcam lifecycle', () => {
  it('returns to no-camera mode when permission is denied', async () => {
    const getUserMedia = vi.fn(async () => { throw new DOMException('Denied', 'NotAllowedError') })
    const { webcam, video, masks, status } = setup(getUserMedia)
    await webcam.select('ai')
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: 'user' } })
    expect(video.hidden).toBe(true)
    expect(masks).toHaveBeenLastCalledWith(null)
    expect(status).toHaveBeenLastCalledWith(expect.stringContaining('Camera unavailable'), 'off')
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
})
