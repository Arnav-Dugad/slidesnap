import type { Rect } from '../engine/crop'
import type { Box } from '../engine/content'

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
  /** WebCodecs is using the GPU decoder (only when no software decoder exists). */
  hardwareDecode?: boolean
}

export interface GrabItem {
  key: string
  /** Candidate times (s); the sharpest at native resolution wins. */
  times: number[]
  /** Sample index of the slide's representative frame (to validate frames kept from pass 1). */
  ref?: number
  /** Moving content (Ken Burns): use the given candidates (the middle frame). */
  motion?: boolean
  /** Content box measured in pass 1 (null = fills the frame, undefined = unknown). */
  box?: Box | null
}

/** How to crop captured frames. */
export interface CropPlan {
  enabled: boolean
  /** Crop to the detected content (bars + app chrome), not just black bars. */
  content: boolean
  /** The video's main content box. */
  layout: Box | null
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
  | { type: 'grab'; id: number; items: GrabItem[]; crop: CropPlan }
  | { type: 'encode'; id: number; key: string; frames: Array<{ t: number; bitmap: ImageBitmap }>; crop: CropPlan; box?: Box | null }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'cancel' }

export type FromWorker =
  | { type: 'ready' }
  | { type: 'opened'; mode: DecoderKind; meta: Partial<VideoMeta>; poster?: Blob; reason?: string }
  | { type: 'error'; message: string; code: string }
  | { type: 'progress'; done: number; total: number; samples: number; decodeFps: number }
  | { type: 'live'; thumb: LiveThumb }
  | { type: 'scanned'; samples: number }
  | { type: 'analyzed'; id: number; result: import('../engine/slides').Analysis }
  | { type: 'grabbed'; id: number; image: GrabbedImage }
  | { type: 'grabFailed'; id: number; key: string; message: string }
  | { type: 'grabDone'; id: number }
