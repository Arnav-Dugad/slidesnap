# SlideSnap: architecture and plan

## Architecture

```
┌──────────────── main thread (React, 60fps) ────────────────┐
│  UI (landing → processing → results), zustand store         │
│  EngineClient ──postMessage──┐                              │
│  FallbackSource (<video> seek + createImageBitmap) ──┐      │
└──────────────────────────────│───────────────────────│──────┘
                               ▼                       ▼
┌──────────────── engine.worker.ts (OffscreenCanvas) ─────────┐
│  Mp4Source: mp4box.js sample table → chunked File reads →   │
│             VideoDecoder → frames → signatures (pass 1)     │
│             GOP-targeted decode → full-res frames (pass 2)  │
│  SignatureStore (kept in memory: instant re-tuning)         │
│  analyze(): diff series → threshold → segment → slides      │
│  grab(): sharpest candidate → PNG Blob + thumbnail          │
└─────────────────────────────────────────────────────────────┘
```

* **Decoding.** MP4/MOV/M4V with a codec that `VideoDecoder.isConfigSupported` accepts goes
  through WebCodecs inside the worker. The file is read in 16 MB windows with
  `File.slice()`, so a 1 GB+ file is never fully in memory. Every `VideoFrame` is closed
  immediately unless it is a sample. WebM, fragmented MP4 and anything WebCodecs rejects
  fall back to a `<video>` element: it seeks, `createImageBitmap` makes a copy, and the copy
  is transferred to the worker for the same signature code.
* **Everything after decoding is pure functions** in `src/engine/`, shared by the worker,
  the unit tests and the Node verification script.

## Detection algorithm

**Pass 1: signatures** (default 5 fps, capped at about 12k samples for very long videos)

* Each sampled frame is drawn at 256×144. From that the engine stores 64×36 luma, a
  4×4×4 RGB histogram, a Sobel edge map, mean/std luma (to spot blank frames) and a
  Laplacian-variance sharpness value.
* `D(a,b)` combines three measures: mean absolute luma difference, Bhattacharyya
  histogram distance, and edge-map distance with a 1-px tolerance (Jaccard), so that
  compression noise and tiny shifts don't register as change.
* `d1[i] = D(s[i-1], s[i])`. Adaptive threshold `T = max(floor, median + k·1.4826·MAD)`.
  The Sensitivity slider maps to k and the floor.

**Segmentation**

1. *Events* are runs of samples with `d1 > T`: hard cuts, fast crossfades and slides.
2. *Gradual changes*: between events, each "moving" sub-run (`d1 > noise threshold`) that
   lasts at most `maxFadeSec`, has quiet frames on both sides, and changes the content
   (`D(before, after) > T`) is a slow crossfade or fade, so the engine splits there.
   A sustained moving sub-run is **Ken Burns**: one slide in motion. Inside it, a peak in
   the 1-second-lag difference (well above that run's median) marks a crossfade between
   two moving slides.
3. *Stable runs* are what is left between transitions. A run is dropped if it is blank
   (low luma std: black/white/fade frames) or if it is a crossfade *blend* (its frame is
   ≈ α·prev + (1-α)·next by least squares).
4. Adjacent runs that look identical are merged (spurious cuts).

**Pass 2: best frame.** For each run, up to 3 candidate samples from the middle 60% of
the run, ranked by pass-1 sharpness, are decoded at native resolution (only the GOPs
needed). The engine keeps the one with the highest Laplacian variance, optionally
removes letterbox/pillarbox bars, and encodes it as a PNG Blob.

**Dedupe.** dHash (64-bit) + pHash (32×32 DCT, 64-bit) of each slide's representative
signature. Both Hamming distances under the limit → "Duplicate of #n" (hidden by default).

**Per slide:** index, start/end, duration, resolution, sharpness, confidence (boundary
strength × in-run stability × duration).

## File structure

```
src/engine/      pure detection code + tests (signature, diff, stats, segment, hash, sharpness, crop, slides)
src/decode/      mp4 demux + WebCodecs (worker), <video> fallback (main)
src/worker/      engine.worker.ts, protocol types, EngineClient
src/export/      encode, zip (fflate), pdf (hand-rolled JPEG→PDF), filename templates, clipboard
src/store/       zustand app store, idb-keyval history
src/components/  ui/ (design system), landing/, processing/, results/, overlays
scripts/         make-test-videos.mjs (ffmpeg), verify-videos.ts (engine on real encodes), gen-icons.mjs
```

## Phases

1. Scaffold, design system, landing + drop zone animations
2. Decoding layer (worker, WebCodecs + fallback), metadata + poster
3. Detection engine + Vitest + ffmpeg-generated test videos with known slide counts
4. Gallery, lightbox, timeline editor, instant re-tuning
5. Export (PNG/JPEG/WebP, ZIP, PDF, clipboard), history, PWA, shortcuts
6. Polish: performance, a11y, mobile, README + deploy (GitHub Pages)

Deliberately left out: ffmpeg.wasm. It needs COOP/COEP headers on the host, and every
format it would add is covered by WebCodecs or `<video>` in current browsers. For other
codecs the UI gives a one-line ffmpeg command to convert the file.
