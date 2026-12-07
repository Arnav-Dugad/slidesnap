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
/** A photo-like picture (gradients, shapes, fine texture) for the screen-recording video. */
function photoSvg(id, w, h) {
  let seed = id * 9973 + 17
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const hue = Math.floor(r() * 360)
  const blobs = Array.from({ length: 14 }, () => {
    const c = `hsl(${Math.floor(hue + r() * 160)},${40 + Math.floor(r() * 50)}%,${25 + Math.floor(r() * 55)}%)`
    return `<ellipse cx="${(r() * w).toFixed(0)}" cy="${(r() * h).toFixed(0)}" rx="${(w * (0.05 + r() * 0.2)).toFixed(0)}" ry="${(h * (0.05 + r() * 0.2)).toFixed(0)}" fill="${c}" opacity="${(0.55 + r() * 0.45).toFixed(2)}"/>`
  }).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},55%,62%)"/><stop offset="1" stop-color="hsl(${(hue + 70) % 360},45%,30%)"/></linearGradient>
    <pattern id="tex" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="3" height="6" fill="#fff" opacity=".07"/></pattern></defs>
    <rect width="100%" height="100%" fill="url(#bg)"/>${blobs}<rect width="100%" height="100%" fill="url(#tex)"/>
    <text x="${w * 0.72}" y="${h * 0.94}" font-size="${h * 0.05}" fill="#ff5a1f" font-family="Consolas, monospace">${String(10 + (id % 20)).padStart(2, '0')} 10 2010</text></svg>`
}

/**
 * A photo as it appears in a screen recording: inside an application window
 * (title bar, toolbar icons, dark panels, taskbar) or a fullscreen viewer
 * (black bars, a "next" button and the mouse cursor on the right).
 */
async function framedPhoto(id, w, h, mode) {
  const s = w / 1280
  if (mode === 'viewer') {
    const pw = Math.round(h * 4 / 3)
    const photo = await sharp(Buffer.from(photoSvg(id, pw, h))).png().toBuffer()
    const ui = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect x="${w - 30 * s}" y="${h / 2 - 22 * s}" width="${16 * s}" height="${44 * s}" rx="${4 * s}" fill="#3a3a3a"/><path d="M${w - 25 * s} ${h / 2 - 8 * s} l${8 * s} ${8 * s} l${-8 * s} ${8 * s}" stroke="#ddd" stroke-width="${2 * s}" fill="none"/><path d="M${w - 40 * s} ${h * 0.7} l0 ${22 * s} l${6 * s} ${-6 * s} l${8 * s} ${10 * s} l${3 * s} ${-2 * s} l${-7 * s} ${-10 * s} l${8 * s} 0 z" fill="#e23" /></svg>`
    return sharp({ create: { width: w, height: h, channels: 4, background: '#000000' } })
      .composite([{ input: photo, left: Math.round((w - pw) / 2), top: 0 }, { input: Buffer.from(ui), left: 0, top: 0 }])
      .ensureAlpha().raw().toBuffer()
  }
  const pw = Math.round(640 * s)
  const ph = Math.round(480 * s)
  const photo = await sharp(Buffer.from(photoSvg(id, pw, ph))).png().toBuffer()
  const icons = Array.from({ length: 8 }, (_, i) => `<rect x="${(520 + i * 34) * s}" y="${14 * s}" width="${14 * s}" height="${14 * s}" rx="${3 * s}" fill="#c9cbe0"/>`).join('')
  const tasks = Array.from({ length: 16 }, (_, i) => `<rect x="${(420 + i * 28) * s}" y="${h - 36 * s}" width="${20 * s}" height="${20 * s}" rx="${4 * s}" fill="hsl(${i * 37},60%,45%)"/>`).join('')
  const chrome = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#20232f"/>
    <rect width="100%" height="${42 * s}" fill="#2a2d3a"/>${icons}<text x="${20 * s}" y="${27 * s}" font-size="${14 * s}" fill="#c9cbe0" font-family="Segoe UI, Arial">DSC0${8000 + id}.jpg</text>
    <rect y="${h - 48 * s}" width="100%" height="${48 * s}" fill="#d4d6e4"/>${tasks}</svg>`
  return sharp(Buffer.from(chrome))
    .composite([{ input: photo, left: Math.round((w - pw) / 2 + 40 * s), top: Math.round(90 * s) }])
    .ensureAlpha().raw().toBuffer()
}

async function slidePixels(id, w, h, opts = {}) {
  const key = `${id}:${w}x${h}:${JSON.stringify(opts)}`
  if (opts.frame) {
    if (!cache.has(key)) cache.set(key, await framedPhoto(id, w, h, opts.frame))
    return cache.get(key)
  }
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
/** Ken Burns: bilinear crop-zoom of a 2× source. `amount` scales the zoom and pan (1 = gentle). */
function kenBurns(src, sw, sh, w, h, u, amount = 1) {
  const zoom = 1 + 0.25 * Math.min(3, amount) * u
  const vw = sw / zoom
  const vh = sh / zoom
  const ox = (sw - vw) * (0.5 + (Math.min(1, 0.6 * amount) * (u - 0.5)))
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
/**
 * A home-video clip: a camera looking at a scene (a photo-like picture 2× the
 * frame), panning with handheld jitter or locked on a tripod, a person-like
 * shape walking through, sensor noise and slight exposure drift. In 'viewer'
 * framing it plays pillarboxed (4:3 between black bars), as a photo viewer shows it.
 */
const sceneCache = new Map()
async function clipFrame(hold, w, h, k, n) {
  const viewer = hold.opts?.frame === 'viewer'
  const cw = viewer ? Math.round((h * 4) / 3) : w
  const sw = cw * 2
  const sh = h * 2
  const key = `${hold.slide}:${sw}x${sh}`
  if (!sceneCache.has(key)) sceneCache.set(key, await sharp(Buffer.from(photoSvg(hold.slide, sw, sh))).ensureAlpha().raw().toBuffer())
  const src = sceneCache.get(key)
  const u = n > 1 ? k / (n - 1) : 0
  const t = k / 30
  const tripod = hold.clip === 'tripod'
  const zoom = 1.6
  const vw = sw / zoom
  const vh = sh / zoom
  const jx = tripod ? 0 : 9 * Math.sin(t * 7.3) + 5 * Math.sin(t * 13.1 + 1)
  const jy = tripod ? 0 : 7 * Math.sin(t * 6.1 + 2) + 4 * Math.sin(t * 15.7)
  const ox = Math.max(0, Math.min(sw - vw, (sw - vw) * (tripod ? 0.4 : 0.15 + 0.6 * u) + jx))
  const oy = Math.max(0, Math.min(sh - vh, (sh - vh) * 0.5 + jy))
  const gain = 1 + 0.04 * Math.sin(t * 2.3)
  // The walking subject (in scene coordinates).
  const px = sw * (0.15 + 0.7 * u)
  const py = sh * 0.55 + 12 * Math.abs(Math.sin(t * 8))
  let seed = (hold.slide * 7919 + k * 104729) >>> 0
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
  const out = Buffer.alloc(w * h * 4)
  const x0 = viewer ? Math.round((w - cw) / 2) : 0
  const fx = vw / cw
  const fy = vh / h
  for (let y = 0; y < h; y++) {
    const sy = Math.min(sh - 1, Math.max(0, Math.round(oy + y * fy)))
    for (let x = 0; x < cw; x++) {
      const sx = Math.min(sw - 1, Math.max(0, Math.round(ox + x * fx)))
      const p = (sy * sw + sx) * 4
      const d = (y * w + x0 + x) * 4
      let r = src[p], g = src[p + 1], b = src[p + 2]
      const dx = (sx - px) / (sw * 0.05)
      const dy = (sy - py) / (sh * 0.16)
      if (dx * dx + dy * dy < 1) { r = 215; g = 160; b = 120 } // body
      const noise = (rnd() - 0.5) * 14
      out[d] = Math.max(0, Math.min(255, r * gain + noise))
      out[d + 1] = Math.max(0, Math.min(255, g * gain + noise))
      out[d + 2] = Math.max(0, Math.min(255, b * gain + noise))
    }
  }
  for (let c = 3; c < out.length; c += 4) out[c] = 255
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
  const frameAt = async (hold, u, k = 0, n = 1) => {
    if (hold.clip) return clipFrame(hold, w, h, u >= 1 ? n - 1 : k, n)
    if (hold.kb) return kenBurns(await slidePixels(hold.slide, w * 2, h * 2, hold.opts), w * 2, h * 2, w, h, u, typeof hold.kb === 'number' ? hold.kb : 1)
    const base = await slidePixels(hold.slide, w, h, hold.opts)
    return hold.cursor ? cursor(base, w, h, u) : base
  }
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i]
    if (st.slide !== undefined) {
      const n = Math.max(1, Math.round(st.sec * fps))
      truth.push({ slide: st.slide, start: frame / fps, end: (frame + n) / fps, ...(st.clip ? { video: true } : {}) })
      for (let k = 0; k < n; k++) await write(await frameAt(st, n > 1 ? k / (n - 1) : 0, k, n))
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
  // `uid` marks the same picture shown in different framings (one unique slide).
  const unique = new Set(holds.map((h) => h.uid ?? `${h.slide}:${h.clip ?? ''}:${JSON.stringify(h.opts ?? {})}`)).size
  const clips = holds.filter((h) => h.clip).length
  console.log(`✓ ${name}  ${holds.length} slides (${unique} unique${clips ? `, ${clips} video clips` : ''}), ${(frame / fps).toFixed(1)}s`)
  return { file: name, slides: holds.length, unique, clips, duration: frame / fps, truth, notes: spec.notes }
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
  '09-screen-recording.mp4': {
    gop: 250,
    notes: 'Screen recording of a photo viewer: photos in an app window, then fullscreen between black bars with on-screen controls; one photo shown in both framings, quick 0.5s steps, a repeat. Smart crop turns on by itself.',
    steps: seq(
      [
        { slide: 60, sec: 3, opts: { frame: 'window' }, uid: 'p60' },
        { slide: 60, sec: 2, opts: { frame: 'viewer' }, uid: 'p60' },
        ...[61, 62, 63, 64, 65].map((id, i) => ({ slide: id, sec: [1.2, 0.5, 0.5, 0.5, 1.2][i], opts: { frame: 'viewer' }, uid: `p${id}` })),
        { slide: 66, sec: 2, opts: { frame: 'window' }, uid: 'p66' },
        ...[67, 68, 61].map((id) => ({ slide: id, sec: 1.4, opts: { frame: 'viewer' }, uid: `p${id}` })),
      ],
      { t: 'cut' },
    ),
  },
  '10-photos-with-clips.mp4': {
    gop: 250,
    notes: 'Photo slideshow (fullscreen viewer) with home-video clips playing in between: handheld (6s), tripod with only a person moving (4s), and a short handheld clip (2.5s); one photo is a fast Ken Burns pan and must stay a photo. Expect 5 photos and 3 videos.',
    steps: seq(
      [
        { slide: 70, sec: 3, opts: { frame: 'viewer' } },
        { slide: 80, sec: 6, clip: 'handheld', opts: { frame: 'viewer' } },
        { slide: 71, sec: 2.5, opts: { frame: 'viewer' } },
        { slide: 72, sec: 5, kb: 2 }, // a fast Ken Burns pan (50% zoom): still one photo
        { slide: 81, sec: 4, clip: 'tripod', opts: { frame: 'viewer' } },
        { slide: 73, sec: 3, opts: { frame: 'viewer' } },
        { slide: 82, sec: 2.5, clip: 'handheld', opts: { frame: 'viewer' } },
        { slide: 74, sec: 2, opts: { frame: 'viewer' } },
      ],
      (i) => (i === 3 ? { t: 'fade', sec: 0.6 } : { t: 'cut' }),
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
