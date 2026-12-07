#!/usr/bin/env tsx
/**
 * Run the detection engine on any video from the command line (needs ffmpeg):
 * prints every detected slide with its time range, content box and duplicates.
 * Useful to see why a video splits or merges the way it does.
 *
 *   npm run analyze -- path/to/video.mp4 [sensitivity 0..1, default 0.5]
 */
import { spawnSync } from 'node:child_process'
import { frameDiff } from '../src/engine/diff'
import { SignatureStream } from '../src/engine/signature'
import { analyze } from '../src/engine/slides'

const [file, sens = '0.5'] = process.argv.slice(2)
if (!file) {
  console.error('Usage: npm run analyze -- <video> [sensitivity 0..1]')
  process.exit(1)
}
const W = 256
const H = 144
const FPS = 5
const ff = spawnSync('ffmpeg', ['-loglevel', 'error', '-i', file, '-vf', `fps=${FPS},scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 2 ** 31 })
if (ff.status !== 0) {
  console.error(ff.stderr?.toString() || 'ffmpeg failed (is it installed?)')
  process.exit(1)
}
const raw = ff.stdout as Buffer
const size = W * H * 4
const stream = new SignatureStream()
for (let i = 0; (i + 1) * size <= raw.length; i++) stream.push(raw.subarray(i * size, (i + 1) * size), W, H, i / FPS, (a, b) => frameDiff(a, b) < 0.04)

const a = analyze(stream.sigs, { sensitivity: Number(sens) })
const pct = (v: number) => `${Math.round(v * 100)}%`
const box = (b: { x: number; y: number; w: number; h: number } | null | undefined) =>
  b === undefined ? '' : b === null ? ' [full frame]' : ` [content ${pct(b.w)}×${pct(b.h)} at ${pct(b.x)},${pct(b.y)}]`
console.log(`${stream.sigs.length} samples · threshold ${a.threshold.toFixed(3)} · ${a.contentMode ? `content mode (layout${box(a.layout)})` : 'full frames'}`)
a.runs.forEach((r, i) => {
  const dup = r.duplicateOf !== null ? `  → duplicate of #${r.duplicateOf}` : ''
  console.log(`#${String(i).padStart(3)} ${r.start.toFixed(1).padStart(6)}–${r.end.toFixed(1).padEnd(6)}${r.video ? ' (VIDEO CLIP)' : r.motion ? ' (motion)' : ''}${box(r.box)}${dup}`)
})
console.log(`${a.runs.filter((r) => r.duplicateOf === null).length} unique of ${a.runs.length}`)
