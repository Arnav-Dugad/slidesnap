import type { Rect } from '../engine/crop'

export type DecoderKind = 'webcodecs' | 'video-element'

export interface VideoMeta {
  name: string
  size: number
  type: string
  duration: number
  width: number
  height: number
  fps: number | null
  codec: string | null
  bitrate: number | null
  container: string
  decoder: DecoderKind
}

export interface GrabItem {
  key: string
  /** Candidate times (s); the sharpest at native resolution wins. */
  times: number[]
}

export interface GrabbedImage {
  key: string
  t: number
  blob: Blob
  thumb: Blob
  width: number
  height: number
  sharpness: number
  crop: Rect | null
}

export interface LiveThumb {
  id: number
  t: number
  blob: Blob
}

export type ToWorker =
  | { type: 'open'; file: File }
  | { type: 'scan'; fps: number }
  | { type: 'beginFeed'; duration: number }
  | { type: 'feed'; t: number; bitmap: ImageBitmap; done: number; total: number }
  | { type: 'endFeed' }
  | { type: 'analyze'; id: number; params: import('../engine/segment').SegmentParams }
  | { type: 'derive'; id: number; runs: Array<{ startIdx: number; endIdx: number }>; params: import('../engine/segment').SegmentParams }
  | { type: 'grab'; id: number; items: GrabItem[]; smartCrop: boolean }
  | { type: 'encode'; id: number; key: string; frames: Array<{ t: number; bitmap: ImageBitmap }>; smartCrop: boolean }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'cancel' }

export type FromWorker =
  | { type: 'opened'; mode: DecoderKind; meta: Partial<VideoMeta>; poster?: Blob; reason?: string }
  | { type: 'error'; message: string; code: string }
  | { type: 'progress'; done: number; total: number; samples: number; decodeFps: number }
  | { type: 'live'; thumb: LiveThumb }
  | { type: 'scanned'; samples: number }
  | { type: 'analyzed'; id: number; result: import('../engine/slides').Analysis }
  | { type: 'grabbed'; id: number; image: GrabbedImage }
  | { type: 'grabFailed'; id: number; key: string; message: string }
  | { type: 'grabDone'; id: number }
