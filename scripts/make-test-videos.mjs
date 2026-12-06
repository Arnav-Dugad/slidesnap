#!/usr/bin/env node
/**
 * Generates slideshow test videos with a known ground truth.
 *
 * Slides are rendered from SVG with sharp, transitions (crossfade, fade to black,
 * push, Ken Burns, cursor movement…) are composed frame by frame in JS, and raw
 * frames are piped into ffmpeg. This works with any ffmpeg that has libx264
 * (no xfade/zoompan needed).
 *
 *   npm run videos            → test-videos/*.mp4 + manifest.json
 *   node scripts/make-test-videos.mjs --only 03
 */
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'

const OUT = join(process.cwd(), 'test-videos')
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null

if (spawnSync('ffmpeg', ['-version']).status !== 0) {
  console.error('ffmpeg was not found on PATH. Install it from https://ffmpeg.org/download.html')
  process.exit(1)
}
mkdirSync(OUT, { recursive: true })

// ─── Slide artwork ──────────────────────────────────────────────────────
const PALETTES = [
  ['#0f172a', '#38bdf8', '#f8fafc'],
  ['#fefce8', '#ca8a04', '#1c1917'],
  ['#1e1b4b', '#a78bfa', '#eef2ff'],
  ['#ecfdf5', '#059669', '#064e3b'],
  ['#18181b', '#f97316', '#fafafa'],
  ['#fff1f2', '#e11d48', '#4c0519'],
  ['#f0f9ff', '#0284c7', '#0c4a6e'],
  ['#052e16', '#84cc16', '#f7fee7'],
]
const TITLES = [
  'Quarterly Review', 'Market Overview', 'Our Mission', 'Key Metrics', 'Roadmap 2027', 'Customer Stories',
  'The Problem', 'Our Solution', 'How It Works', 'Pricing', 'The Team', 'Thank You', 'Next Steps', 'Architecture',
  'Results', 'Timeline', 'Competition', 'Go-To-Market', 'Financials', 'Questions?', 'Research Findings', 'Methodology',
  'Hypothesis', 'Experiment Design', 'Conclusions', 'Appendix A', 'Appendix B', 'Risks', 'Opportunities', 'Summary',
  'Welcome', 'Agenda', 'Introductions', 'Background', 'Case Study', 'Lessons Learned', 'Recommendations', 'Budget',
  'Milestones', 'Retrospective',
]
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

function slideSvg(id, w, h, opts = {}) {
  const [bg, accent, fg] = PALETTES[id % PALETTES.length]
  const title = TITLES[id % TITLES.length]
  const layout = opts.layout ?? id % 5
  const s = w / 1280
  let body = ''
  if (layout === 0) {
    body = `<text x="${100 * s}" y="${330 * s}" font-size="${84 * s}" font-weight="700" fill="${fg}" font-family="Segoe UI, Arial, sans-serif">${esc(title)}</text>
      <rect x="${100 * s}" y="${370 * s}" width="${220 * s}" height="${10 * s}" rx="${5 * s}" fill="${accent}"/>
      <text x="${100 * s}" y="${450 * s}" font-size="${32 * s}" fill="${fg}" opacity=".7" font-family="Segoe UI, Arial, sans-serif">Slide ${id + 1} · Prepared for the test suite</text>
      <circle cx="${1050 * s}" cy="${200 * s}" r="${110 * s}" fill="${accent}" opacity=".85"/>`
  } else if (layout === 1 || opts.bullets) {
    const bullets = opts.bullets ?? [`Point ${id}a about ${title.toLowerCase()}`, `A second insight #${id * 3 + 1}`, `Evidence and data ${id * 7}`, `Closing thought ${id}`]
    body = `<text x="${90 * s}" y="${150 * s}" font-size="${60 * s}" font-weight="700" fill="${fg}" font-family="Segoe UI, Arial, sans-serif">${esc(title)}</text>
      ${bullets.map((b, i) => `<circle cx="${110 * s}" cy="${(262 + i * 90) * s}" r="${12 * s}" fill="${accent}"/><text x="${145 * s}" y="${(275 + i * 90) * s}" font-size="${38 * s}" fill="${fg}" font-family="Segoe UI, Arial, sans-serif">${esc(b)}</text>`).join('')}`
  } else if (layout === 2) {
    const bars = Array.from({ length: 7 }, (_, i) => 80 + (((id + 3) * (i + 5) * 37) % 300))
    body = `<text x="${90 * s}" y="${130 * s}" font-size="${56 * s}" font-weight="700" fill="${fg}" font-family="Segoe UI, Arial, sans-serif">${esc(title)}</text>
      ${bars.map((bh, i) => `<rect x="${(140 + i * 150) * s}" y="${(620 - bh) * s}" width="${90 * s}" height="${bh * s}" rx="${8 * s}" fill="${accent}" opacity="${0.45 + i * 0.08}"/>`).join('')}
      <line x1="${110 * s}" y1="${622 * s}" x2="${1180 * s}" y2="${622 * s}" stroke="${fg}" stroke-width="${3 * s}" opacity=".5"/>`
  } else if (layout === 3) {
    body = `<defs><linearGradient id="g${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${accent}"/><stop offset="1" stop-color="${fg}" stop-opacity=".3"/></linearGradient></defs>
      <rect x="${70 * s}" y="${70 * s}" width="${620 * s}" height="${580 * s}" rx="${24 * s}" fill="url(#g${id})"/>
      <path d="M${70 * s} ${560 * s} L${260 * s} ${330 * s} L${400 * s} ${470 * s} L${520 * s} ${380 * s} L${690 * s} ${560 * s} Z" fill="${fg}" opacity=".35"/>
      <text x="${740 * s}" y="${250 * s}" font-size="${54 * s}" font-weight="700" fill="${fg}" font-family="Segoe UI, Arial, sans-serif">${esc(title)}</text>
      <text x="${740 * s}" y="${330 * s}" font-size="${30 * s}" fill="${fg}" opacity=".7" font-family="Segoe UI, Arial, sans-serif">Image slide number ${id + 1}</text>`
  } else {
    body = `<text x="${120 * s}" y="${250 * s}" font-size="${200 * s}" fill="${accent}" font-family="Georgia, serif">“</text>
      <text x="${220 * s}" y="${330 * s}" font-size="${50 * s}" font-style="italic" fill="${fg}" font-family="Georgia, serif">${esc(title)} is what matters</text>
      <text x="${220 * s}" y="${400 * s}" font-size="${50 * s}" font-style="italic" fill="${fg}" font-family="Georgia, serif">most to everyone. (#${id + 1})</text>
      <text x="${220 * s}" y="${500 * s}" font-size="${30 * s}" fill="${accent}" font-family="Segoe UI, Arial, sans-serif">— Someone wise</text>`
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${bg}"/>${body}</svg>`
}

const cache = new Map()
async function slidePixels(id, w, h, opts = {}) {
  const key = `${id}:${w}x${h}:${JSON.stringify(opts)}`
  if (!cache.has(key)) {
    let img = sharp(Buffer.from(slideSvg(id, opts.contentW ?? w, opts.contentH ?? h, opts)))
    if (opts.contentW) {
      // Pillar/letterbox the content inside a black frame.
      img = sharp({ create: { width: w, height: h, channels: 4, background: '#000000' } }).composite([
        { input: await img.png().toBuffer(), left: Math.round((w - opts.contentW) / 2), top: Math.round((h - opts.contentH) / 2) },
      ])
    }
    cache.set(key, await img.ensureAlpha().raw().toBuffer())
  }
  return cache.get(key)
}

// ─── Frame composition ─────────────────────────────────────────────────
function blend(a, b, t) {
  const out = Buffer.allocUnsafe(a.length)
  for (let i = 0; i < a.length; i++) out[i] = a[i] + (b[i] - a[i]) * t
  return out
}
function push(a, b, t, w, h) {
  const out = Buffer.allocUnsafe(a.length)
  const shift = Math.round(t * w)
  const row = w * 4
  for (let y = 0; y < h; y++) {
    const o = y * row
    a.copy(out, o, o + shift * 4, o + row)
    b.copy(out, o + (w - shift) * 4, o, o + shift * 4)
  }
  return out
}
/** Ken Burns: bilinear crop-zoom of a 2× source. */
function kenBurns(src, sw, sh, w, h, u) {
  const zoom = 1 + 0.25 * u
  const vw = sw / zoom
  const vh = sh / zoom
  const ox = (sw - vw) * (0.2 + 0.6 * u)
  const oy = (sh - vh) * 0.5
  const out = Buffer.allocUnsafe(w * h * 4)
  const fx = vw / w
  const fy = vh / h
  for (let y = 0; y < h; y++) {
    const syf = oy + (y + 0.5) * fy - 0.5
    const y0 = Math.max(0, Math.floor(syf))
    const y1 = Math.min(sh - 1, y0 + 1)
    const wy = syf - y0
    for (let x = 0; x < w; x++) {
      const sxf = ox + (x + 0.5) * fx - 0.5
      const x0 = Math.max(0, Math.floor(sxf))
      const x1 = Math.min(sw - 1, x0 + 1)
      const wx = sxf - x0
      const p00 = (y0 * sw + x0) * 4, p01 = (y0 * sw + x1) * 4, p10 = (y1 * sw + x0) * 4, p11 = (y1 * sw + x1) * 4
      const d = (y * w + x) * 4
      for (let c = 0; c < 3; c++) {
        const top = src[p00 + c] + (src[p01 + c] - src[p00 + c]) * wx
        const bot = src[p10 + c] + (src[p11 + c] - src[p10 + c]) * wx
        out[d + c] = top + (bot - top) * wy
      }
      out[d + 3] = 255
    }
  }
  return out
}
function cursor(frame, w, h, u) {
  const out = Buffer.from(frame)
  const cx = Math.round(w * (0.2 + 0.6 * u))
  const cy = Math.round(h * (0.3 + 0.3 * Math.sin(u * 6)))
  for (let y = -9; y <= 9; y++)
    for (let x = -6; x <= 6; x++) {
      if (x * x + y * y > 70) continue
      const px = cx + x, py = cy + y
      if (px < 0 || py < 0 || px >= w || py >= h) continue
      const p = (py * w + px) * 4
      out[p] = out[p + 1] = out[p + 2] = 255
    }
  return out
}

// ─── Video builder ───────────────────────────────────────────────────────
/**
 * spec.steps: holds { slide, sec, kb?, cursor?, opts? } separated by transitions
 * { t: 'cut' | 'fade' | 'black' | 'push', sec }.
 */
async function build(name, spec) {
  const { w = 1280, h = 720, fps = 30, codec = 'h264', steps } = spec
  const file = join(OUT, name)
  const args =
    codec === 'vp8'
      ? ['-c:v', 'libvpx', '-b:v', '2M', '-auto-alt-ref', '0']
      : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(spec.crf ?? 22), '-pix_fmt', 'yuv420p', ...(spec.faststart === false ? [] : ['-movflags', '+faststart']), '-g', String(spec.gop ?? 120)]
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-r', String(fps), '-i', '-', ...args, file], {
    stdio: ['pipe', 'inherit', 'inherit'],
  })
  const write = (buf) => (ff.stdin.write(buf) ? Promise.resolve() : new Promise((r) => ff.stdin.once('drain', r)))

  const holds = steps.filter((s) => s.slide !== undefined)
  const truth = []
  let frame = 0
  const frameAt = async (hold, u) => {
    if (hold.kb) return kenBurns(await slidePixels(hold.slide, w * 2, h * 2, hold.opts), w * 2, h * 2, w, h, u)
    const base = await slidePixels(hold.slide, w, h, hold.opts)
    return hold.cursor ? cursor(base, w, h, u) : base
  }
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i]
    if (st.slide !== undefined) {
      const n = Math.max(1, Math.round(st.sec * fps))
      truth.push({ slide: st.slide, start: frame / fps, end: (frame + n) / fps })
      for (let k = 0; k < n; k++) await write(await frameAt(st, n > 1 ? k / (n - 1) : 0))
      frame += n
    } else if (st.t !== 'cut') {
      const a = await frameAt(steps[i - 1], 1)
      const b = await frameAt(steps[i + 1], 0)
      const n = Math.max(1, Math.round(st.sec * fps))
      const black = Buffer.alloc(a.length, 0)
      for (let k = 1; k <= n; k++) {
        const p = k / (n + 1)
        let f
        if (st.t === 'fade') f = blend(a, b, p)
        else if (st.t === 'push') f = push(a, b, p, w, h)
        else f = p < 0.5 ? blend(a, black, Math.min(1, p * 2.2)) : blend(black, b, Math.min(1, (p - 0.5) * 2.2))
        for (let c = 3; c < f.length; c += 4) f[c] = 255
        await write(f)
      }
      frame += n
    }
  }
  ff.stdin.end()
  await new Promise((r, j) => ff.on('close', (code) => (code === 0 ? r() : j(new Error(`ffmpeg exited ${code}`)))))
  const unique = new Set(holds.map((h) => `${h.slide}:${JSON.stringify(h.opts ?? {})}`)).size
  console.log(`✓ ${name}  ${holds.length} slides (${unique} unique), ${(frame / fps).toFixed(1)}s`)
  return { file: name, slides: holds.length, unique, duration: frame / fps, truth, notes: spec.notes }
}

const seq = (holds, trans) => holds.flatMap((h, i) => (i ? [typeof trans === 'function' ? trans(i) : trans, h] : [h]))

const VIDEOS = {
  '01-hard-cuts.mp4': {
    notes: 'Hard cuts with very different durations (0.6s to 10s).',
    steps: seq([0.6, 4, 1.2, 10, 2, 0.8, 6, 3].map((sec, i) => ({ slide: i, sec })), { t: 'cut' }),
  },
  '02-crossfades.mp4': {
    notes: 'Crossfades from 0.3s to 2s.',
    steps: seq(Array.from({ length: 7 }, (_, i) => ({ slide: 10 + i, sec: 3 })), (i) => ({ t: 'fade', sec: [0.3, 0.8, 1.5, 2, 0.5, 1][i - 1] })),
  },
  '03-mixed.mp4': {
    notes: 'Fade-to-black, push, cut, crossfade, two Ken Burns slides, a moving cursor, and the first slide repeated at the end.',
    steps: seq(
      [
        { slide: 20, sec: 3 },
        { slide: 21, sec: 2.5 },
        { slide: 22, sec: 7, kb: true },
        { slide: 23, sec: 3 },
        { slide: 24, sec: 5, cursor: true },
        { slide: 25, sec: 1.5 },
        { slide: 26, sec: 6, kb: true },
        { slide: 27, sec: 2 },
        { slide: 28, sec: 3 },
        { slide: 20, sec: 3 },
      ],
      (i) => [{ t: 'black', sec: 1.2 }, { t: 'push', sec: 0.5 }, { t: 'cut' }, { t: 'fade', sec: 0.8 }][i % 4],
    ),
  },
  '04-ken-burns.mp4': {
    notes: 'Every slide moves (Ken Burns) and they crossfade into each other.',
    steps: seq(Array.from({ length: 5 }, (_, i) => ({ slide: 30 + i, sec: 6, kb: true })), { t: 'fade', sec: 1 }),
  },
  '05-letterbox.mp4': {
    notes: '4:3 slides pillarboxed inside a 16:9 frame (try Smart crop).',
    steps: seq(Array.from({ length: 5 }, (_, i) => ({ slide: 2 + i * 3, sec: 3, opts: { contentW: 960, contentH: 720 } })), { t: 'cut' }),
  },
  '06-same-template.mp4': {
    notes: 'Six slides with the same layout, only bullet text changes (balanced should find all 6).',
    steps: seq(
      Array.from({ length: 6 }, (_, i) => ({
        slide: 1,
        sec: 3,
        opts: { layout: 1, bullets: [`Bullet one for step ${i + 1}`, i > 0 ? `Second item: ${'detail '.repeat(i)}` : 'Second item', `Step ${i + 1} of six`, i % 2 ? 'Odd step' : 'Even step'] },
      })),
      { t: 'cut' },
    ),
  },
  '07-webm-vp8.webm': {
    codec: 'vp8',
    notes: 'WebM/VP8: exercises the <video> fallback decoder.',
    steps: seq(Array.from({ length: 5 }, (_, i) => ({ slide: 40 + i, sec: 3 })), { t: 'fade', sec: 0.6 }),
  },
  '08-long-720p.mp4': {
    fps: 15,
    faststart: false,
    gop: 250,
    notes: '~4 minutes, 36 slides, moov at the end of the file, mixed transitions.',
    steps: seq(
      Array.from({ length: 36 }, (_, i) => ({ slide: 50 + i, sec: 3 + ((i * 7) % 10), kb: i % 9 === 4 })),
      (i) => [{ t: 'cut' }, { t: 'fade', sec: 1 }, { t: 'black', sec: 1 }, { t: 'push', sec: 0.6 }][i % 4],
    ),
  },
}

const manifest = []
for (const [name, spec] of Object.entries(VIDEOS)) {
  if (only && !name.startsWith(only)) continue
  manifest.push(await build(name, spec))
}
writeFileSync(join(OUT, only ? `manifest-${only}.json` : 'manifest.json'), JSON.stringify(manifest, null, 2))
console.log(`\nWrote ${manifest.length} videos to ${OUT}`)
