// Render the PWA / touch icons from public/favicon.svg.
import sharp from 'sharp'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const svg = await readFile(new URL('../public/favicon.svg', import.meta.url))
const out = (f) => fileURLToPath(new URL(`../public/${f}`, import.meta.url))

// "any" icons: the rounded tile as drawn.
for (const size of [192, 512]) await sharp(svg, { density: 1200 }).resize(size, size).png().toFile(out(`pwa-${size}.png`))

// Maskable + Apple: full-bleed background with the mark inside the safe zone.
const mark = (size, pad) =>
  sharp(svg, { density: 1200 })
    .resize(Math.round(size * (1 - 2 * pad)))
    .png()
    .toBuffer()
async function fullBleed(size, pad, file) {
  await sharp({ create: { width: size, height: size, channels: 4, background: '#0b0b0d' } })
    .composite([{ input: await mark(size, pad), gravity: 'center' }])
    .png()
    .toFile(out(file))
}
await fullBleed(512, 0.12, 'maskable-512.png')
await fullBleed(180, 0.06, 'apple-touch-icon.png')
console.log('Icons written to public/')
