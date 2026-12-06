/**
 * MP4/MOV demuxing with mp4box.js, without loading the file into memory.
 *
 * Only the `moov` box is fed to mp4box (it carries the complete sample table:
 * offsets, sizes, timestamps, keyframe flags). Sample payloads are then read
 * on demand straight from the File in large windows.
 */
import { createFile, DataStream, Endianness, MP4BoxBuffer, type Movie, type Sample } from 'mp4box'

export interface Mp4Video {
  info: Movie
  trackId: number
  codec: string
  width: number
  height: number
  timescale: number
  /** Samples in decode order. */
  samples: Sample[]
  /** Presentation timestamp of the first frame (track timescale). */
  ctsOrigin: number
  duration: number
  fps: number
  bitrate: number
  config: VideoDecoderConfig
}

export class Mp4Error extends Error {
  constructor(
    message: string,
    public code: 'not-mp4' | 'fragmented' | 'no-video' | 'corrupt',
  ) {
    super(message)
  }
}

interface BoxRange {
  type: string
  start: number
  size: number
}

async function readTopLevelBoxes(file: File): Promise<BoxRange[]> {
  const boxes: BoxRange[] = []
  let pos = 0
  let guard = 0
  while (pos + 8 <= file.size && guard++ < 10_000) {
    const head = new DataView(await file.slice(pos, pos + 16).arrayBuffer())
    let size = head.getUint32(0)
    const type = String.fromCharCode(head.getUint8(4), head.getUint8(5), head.getUint8(6), head.getUint8(7))
    if (!/^[\x20-\x7e]{4}$/.test(type)) {
      if (!boxes.length) throw new Mp4Error('Not an MP4/MOV container', 'not-mp4')
      break
    }
    if (size === 1) size = Number(head.getBigUint64(8))
    else if (size === 0) size = file.size - pos
    if (size < 8) throw new Mp4Error('Corrupted box header', 'corrupt')
    boxes.push({ type, start: pos, size })
    pos += size
  }
  return boxes
}

function descriptionOf(mp4: ReturnType<typeof createFile>, trackId: number): Uint8Array | undefined {
  const trak = mp4.getTrackById(trackId)
  for (const entry of trak.mdia.minf.stbl.stsd.entries as unknown as Array<Record<string, { write: (s: DataStream) => void } | undefined>>) {
    const box = entry.avcC ?? entry.hvcC ?? entry.av1C
    if (box) {
      const stream = new DataStream(undefined, 0, Endianness.BIG_ENDIAN)
      box.write(stream)
      return new Uint8Array(stream.buffer, 8) // strip the box header
    }
  }
  return undefined
}

export async function openMp4(file: File): Promise<Mp4Video> {
  const boxes = await readTopLevelBoxes(file)
  if (!boxes.length || !boxes.some((b) => b.type === 'ftyp' || b.type === 'moov' || b.type === 'mdat'))
    throw new Mp4Error('Not an MP4/MOV container', 'not-mp4')
  const moov = boxes.find((b) => b.type === 'moov')
  if (!moov) throw new Mp4Error('This file has no index (moov box). It may be truncated or still recording.', 'corrupt')
  if (boxes.some((b) => b.type === 'moof')) throw new Mp4Error('Fragmented MP4', 'fragmented')

  const mp4 = createFile()
  let info: Movie | null = null
  let parseError: unknown = null
  mp4.onReady = (i) => (info = i)
  mp4.onError = (_mod: string, e: string) => (parseError = e)
  const ftyp = boxes.find((b) => b.type === 'ftyp')
  let fake = 0
  for (const b of [ftyp, moov]) {
    if (!b) continue
    const buf = await file.slice(b.start, b.start + b.size).arrayBuffer()
    mp4.appendBuffer(MP4BoxBuffer.fromArrayBuffer(buf, fake))
    fake += b.size
  }
  mp4.flush()
  if (!info) throw new Mp4Error(`Could not parse the video index${parseError ? `: ${parseError}` : ''}`, 'corrupt')
  const movie = info as Movie
  const track = movie.videoTracks[0]
  if (!track) throw new Mp4Error('No video track found', 'no-video')

  const samples = mp4.getTrackSamplesInfo(track.id)
  if (!samples.length) throw new Mp4Error('The video track is empty', 'fragmented')
  let ctsOrigin = Infinity
  let ctsEnd = 0
  for (const s of samples) {
    if (s.cts < ctsOrigin) ctsOrigin = s.cts
    if (s.cts + s.duration > ctsEnd) ctsEnd = s.cts + s.duration
  }
  const duration = (ctsEnd - ctsOrigin) / track.timescale || movie.duration / movie.timescale
  const width = track.video?.width ?? track.track_width
  const height = track.video?.height ?? track.track_height
  const description = descriptionOf(mp4, track.id)
  const config: VideoDecoderConfig = {
    codec: track.codec.startsWith('vp08') ? 'vp8' : track.codec,
    codedWidth: width,
    codedHeight: height,
    ...(description ? { description } : {}),
    optimizeForLatency: false,
  }
  return {
    info: movie,
    trackId: track.id,
    codec: track.codec,
    width,
    height,
    timescale: track.timescale,
    samples,
    ctsOrigin,
    duration,
    fps: duration > 0 ? samples.length / duration : 0,
    bitrate: track.bitrate || (file.size * 8) / Math.max(1, duration),
    config,
  }
}

/** Reads byte ranges from a File through a sliding window to minimise slice() calls. */
export class WindowedReader {
  private start = 0
  private end = 0
  private buf = new Uint8Array(0)
  constructor(
    private file: File,
    private windowSize = 16 * 1024 * 1024,
  ) {}

  async read(offset: number, size: number): Promise<Uint8Array> {
    if (offset < this.start || offset + size > this.end) {
      const len = Math.max(this.windowSize, size)
      this.start = offset
      this.end = Math.min(this.file.size, offset + len)
      this.buf = new Uint8Array(await this.file.slice(this.start, this.end).arrayBuffer())
      if (offset + size > this.end) throw new Mp4Error('Sample data runs past the end of the file', 'corrupt')
    }
    return this.buf.subarray(offset - this.start, offset - this.start + size)
  }

  release() {
    this.buf = new Uint8Array(0)
    this.start = this.end = 0
  }
}
