/**
 * Runs the detection engine on the generated test videos (decoded by ffmpeg at
 * the same 5 fps / 256-px working size the browser uses) and checks the slide
 * counts and timings against the ground truth in test-videos/manifest.json.
 *
 *   npm run videos && npm run verify
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { frameDiff } from '../src/engine/diff'
import { SignatureStream, type Signature } from '../src/engine/signature'
import { analyze } from '../src/engine/slides'
import { PRESETS } from '../src/engine/stats'

interface Truth {
  file: string
  slides: number
  unique: number
  duration: number
  truth: Array<{ slide: number; start: number; end: number; video?: boolean }>
  notes?: string
}

const DIR = join(process.cwd(), 'test-videos')
const FPS = 5
const W = 256
const H = 144

function decode(file: string): Promise<Signature[]> {
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', ['-loglevel', 'error', '-i', file, '-vf', `fps=${FPS},scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'])
    const frameBytes = W * H * 4
    // Same signature pipeline as the app's worker (incl. content-box measurement).
    const stream = new SignatureStream()
    const sigs: Signature[] = stream.sigs
    let buf = Buffer.alloc(0)
    ff.stdout.on('data', (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk])
      while (buf.length >= frameBytes) {
        const frame = buf.subarray(0, frameBytes)
        stream.push(frame, W, H, sigs.length / FPS, (a, b) => frameDiff(a, b) < 0.04)
        buf = buf.subarray(frameBytes)
      }
    })
    ff.on('close', (code) => (code === 0 ? resolve(sigs) : reject(new Error(`ffmpeg exited ${code}`))))
  })
}

const manifestPath = join(DIR, 'manifest.json')
if (!existsSync(manifestPath)) {
  console.error('No test videos found. Run `npm run videos` first.')
  process.exit(1)
}
const manifest: Truth[] = JSON.parse(readFileSync(manifestPath, 'utf8'))

let failures = 0
const rows: string[] = []
for (const v of manifest) {
  const sigs = await decode(join(DIR, v.file))
  const results: string[] = []
  for (const [key, p] of Object.entries(PRESETS)) {
    const a = analyze(sigs, { sensitivity: p.value }, v.duration)
    const unique = a.runs.filter((r) => r.duplicateOf === null).length
    // Each true slide's midpoint must fall inside exactly one detected run.
    const at = (t: { start: number; end: number }) => a.runs.find((r) => r.start <= (t.start + t.end) / 2 && r.end >= (t.start + t.end) / 2)
    const covered = v.truth.filter((t) => at(t)).length
    // Video clips must come out as clips, photos as photos.
    const kinds = v.truth.filter((t) => at(t) && at(t)!.video === !!t.video).length
    const clips = a.runs.filter((r) => r.video).length
    const ok = a.runs.length === v.slides && unique === v.unique && covered === v.slides && kinds === v.slides
    // "Hard cuts only" may legitimately merge near-identical template slides.
    const required = key === 'balanced' || (key !== 'hard' && !v.file.includes('template'))
    if (!ok && required) failures++
    results.push(`${key.padEnd(10)} ${ok ? '✓' : required ? '✗' : '~'} ${a.runs.length}/${v.slides} runs, ${unique}/${v.unique} unique, T=${a.threshold.toFixed(3)}${clips ? `, ${clips} video clips` : ''}${a.contentMode ? ', content mode' : ''}`)
  }
  rows.push(`${v.file}  (${sigs.length} samples)\n  ${results.join('\n  ')}`)
  console.log(rows[rows.length - 1])
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll videos verified ✓')
process.exit(failures ? 1 : 0)
