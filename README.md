<div align="center">

<img src="public/pwa-192.png" width="72" alt="" />

# SlideSnap

**Every slide from your video. None of the duplicates.**

Drop in a slideshow video (a recorded talk, a webinar, an exported deck) and get back every
distinct slide as a full-resolution image. Download one, a ZIP, or a PDF.

**[Open SlideSnap →](https://arnav-dugad.github.io/slidesnap/)**

🔒 Runs 100% in your browser. Your video never leaves your device.

<img src="docs/screenshots/results.png" alt="SlideSnap results: nine unique slides, a timeline with detected cuts, and sensitivity controls" width="860" />

</div>

---

## Using it

1. **Open a video.** Drag it anywhere onto the page, click **browse files**, or paste a copied file with <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>V</kbd>. MP4, MOV, M4V and WebM work, including files of several GB.
2. **Watch it work.** A progress ring, time left and a live strip of slides found so far. You can pause or cancel at any time.
3. **Review the slides.**
   - Pick a preset: **Hard cuts only**, **Balanced** or **Catch everything**. Or drag the sensitivity slider. The slides re-detect instantly without decoding the video again.
   - Slides that appear more than once are flagged *Duplicate of #3* and hidden by default. Turn on **Show duplicates** to see them.
   - The **timeline** plots how much each frame changed. Drag a cut marker to move it, focus it and press <kbd>Delete</kbd> to merge two slides, or pause anywhere and click **Add slide here** to capture a frame by hand.
   - Click a picture for the full-screen viewer: zoom, pan, arrow keys or swipe to browse, and **Jump to** that moment in the video.
   - <kbd>Ctrl</kbd>/<kbd>⌘</kbd>-click or <kbd>Shift</kbd>-click to select several slides. Drag cards (or use the grip button with the keyboard) to reorder them.
   - **Smart crop** trims whatever surrounds the slide: black letterbox / pillarbox bars, and in screen recordings the app window around it (title bar, toolbars, taskbar). It switches itself on when a video is clearly a screen recording or letterboxed. You get a notice and a one-click "Keep full frame".
   - Screen recordings often show the same slide twice in different framings, for example first in a window and then fullscreen. SlideSnap recognises these as duplicates and keeps the largest framing.
   - **Video clips** playing inside a slideshow (a photo viewer playing a home video between photos) become one card each, marked *Clip*. Open one to play it; it exports as its own video file.
   - **Describe with AI** (optional, <kbd>A</kbd>): writes a title, caption and tags for each photo and reads the date. Many cameras of the 2000s printed the date into the corner ("11 10 2010"); the AI copies that stamp and otherwise estimates the year. Correct any title or date in the viewer, search the descriptions (<kbd>/</kbd>), and sort by date. Three ways to run it:
     - **On this PC, free and private** (the default): a vision model in [Ollama](https://ollama.com). Photos never leave your computer. See [Free AI on your PC](#free-ai-on-your-pc).
     - **Claude** or **Gemini** with your own API key: the most capable, billed to your account.
4. **Export.**
   - Formats: PNG (lossless), JPEG or WebP, with quality and maximum-width settings.
   - Output: a ZIP, a PDF (one page per slide) or separate files.
   - File names follow a template such as `{name}_{index}_{timestamp}`.
   - You can also copy a single slide straight to the clipboard.
   - Video clips export as MP4 (H.264, with sound), cut at the exact first and last frame and cropped like the photos. Or choose *Still frame* to export one image instead.
   - With AI descriptions, JPEGs carry the date taken, caption, title and tags in their EXIF data, so Google Photos, Apple Photos and Windows sort them by when they were taken. Camera date stamps and dates you set are written as the date taken; estimated years only if you switch that on. Described photos are named by date and title automatically (`2010-10-11_Baby on the sofa_03.jpg`) unless you set your own file name template, and the ZIP includes `photos.csv` and `photos.json`.
5. **Come back later.** Finished sessions are kept in your browser under **Recent sessions** (<kbd>H</kbd>). The slides are stored; the video is not.

Press <kbd>?</kbd> in the app for every keyboard shortcut.

SlideSnap is an installable PWA: use your browser's *Install app* option and it works offline afterwards.

<table>
<tr>
<td><img src="docs/screenshots/processing.png" alt="Processing view with progress ring and live slide strip" /></td>
<td><img src="docs/screenshots/lightbox.png" alt="Full-screen slide viewer" /></td>
<td><img src="docs/screenshots/export.png" alt="Export dialog" /></td>
</tr>
</table>

### Free AI on your PC

Open models that describe photos well and read date stamps, all free and runnable on an 8 GB graphics card:

| Model | Download | Notes |
|---|---|---|
| `qwen3-vl:8b-instruct` | 6.1 GB | Recommended. Detailed and accurate; about 7-10 s a photo on an RTX 4060. |
| `qwen3-vl:4b-instruct` | 3.3 GB | Fastest: about 3 s a photo, fits entirely on an 8 GB card; plainer captions. |
| `gemma3:4b` | 3.3 GB | Google's small model; good captions. |

Ambiguous stamps such as "11 10 2010" are read in the order the camera's other stamps prove ("20 10 2010" can only be day-month-year).

Use the `-instruct` builds: the plain `qwen3-vl:8b` tag is a "thinking" build that reasons at length before answering (it works, but took about 45 s a photo on an RTX 4060).

One-time setup (Windows):

1. Install [Ollama](https://ollama.com/download).
2. In a terminal: `ollama pull qwen3-vl:8b-instruct`
3. Let the web app talk to Ollama: `setx OLLAMA_ORIGINS "https://arnav-dugad.github.io"`, then quit Ollama from the taskbar tray and start it again. (Not needed when running SlideSnap on `localhost`.)
4. In SlideSnap, open **Describe with AI** and pick **On this PC**. If the browser asks to let the site connect to apps on your device, choose Allow.

### Browser support

| Browser | How it decodes |
|---|---|
| Chrome / Edge 94+, Safari 16.4+, Firefox 130+ | **WebCodecs** for MP4/MOV/M4V. This is the fast path. |
| Anything else, WebM, or fragmented MP4 | Falls back to the browser's `<video>` element, seeking frame by frame. Slower, but it works for any format the browser can play. |

If a file can't be decoded at all (for example an HEVC video on a machine without HEVC support), the error screen explains why and gives a one-line `ffmpeg` command to convert it.

**Laptops with two GPUs (e.g. Intel + NVIDIA):** browsers often run on the integrated Intel graphics. Measured on an i7-13650HX with an RTX 4060, exporting a video clip was about 20× faster with Chrome on the RTX: set your browser to *High performance* in Windows Settings → System → Display → Graphics, then restart it. The export dialog suggests this when it detects integrated Intel graphics.

---

## How it works

Everything runs in a Web Worker so the page stays responsive.

**Decoding.**
- [mp4box.js](https://github.com/gpac/mp4box.js) reads only the MP4's index (the `moov` box), even when it sits at the end of a 1 GB file.
- Compressed samples are streamed from disk in 16 MB windows into a WebCodecs `VideoDecoder`.
- The decoder runs in software where the browser has one. Every sampled frame is read back as pixels, and reading a GPU-decoded frame waits on a GPU round trip (about 90 ms per frame in Chrome on Windows, five times the cost of decoding). Codecs without a software decoder, such as HEVC on many PCs, still use the GPU.
- About 5 frames per second are sampled and scaled to 256 px with a plain area average.

**Pass 1: find the slides.** For every sample the engine computes a small *signature*:
- a 64×36 luma thumbnail
- a colour histogram
- a 128×72 edge map
- sharpness (Laplacian variance)

Consecutive signatures are compared with a combined score:
- pixel difference
- histogram distance
- edge mismatch
- a *local* term, so one new line of text on a busy slide still counts

The cut threshold adapts to each video: `median + k · MAD` of the scores, so noise in one video doesn't set the bar for another. The sensitivity slider sets `k`. Segmentation then separates **stable runs** (slides) from **transitions**:
- hard cuts and fast crossfades
- slow fades, accepted only if the content really changed
- fades to black, and blank frames (dropped)
- crossfade blend frames (detected with a least-squares fit)
- Ken Burns pan/zoom, which stays one slide: sustained motion only cuts when a change stands well above the motion's own level

**Where is the slide on screen?** Once a picture holds still, the engine looks for its *content box*: the slide or photo rectangle inside whatever surrounds it.
- It finds long, straight step edges and builds candidate rectangles from them.
- A rectangle is accepted only if the surroundings look like chrome (one or two flat colours, or black bars), the inside has detail, and the shape has a standard picture ratio.
- Nested windows are peeled one level at a time.
- This is only used when the same box recurs across the video. In an ordinary slide deck, a picture slide may look boxed, but that is never consistent, so nothing changes there.

**Video clips.** A clip is a stretch where the picture keeps changing that is neither a transition nor a Ken Burns pan:
- A transition's frames are a blend of the pictures on either side (fitted as `a·before + b·after + c`, which also covers fades to black).
- A Ken Burns pan is a still picture moving along a smooth path: each frame is the previous one shifted and zoomed. Consecutive 64×36 thumbnails are aligned, and a stretch counts as a pan when alignment explains most steps and the path doesn't wobble (handheld footage does).
- Footage is never dead still: even a calm moment changes a little (noise, small movements), while a photo held on screen repeats exactly. Calm moments therefore don't split a clip.
- Clips are left out of the statistics that set the cut threshold. Otherwise a minute of footage would raise it until real cuts between photos stopped counting.
- Exporting a clip decodes the frames around each approximate boundary to find the exact cut, then trims, crops and re-encodes it with [Mediabunny](https://mediabunny.dev) in a worker.

**Pass 2: best frame per slide.**
- Encoders keep sharpening a still picture for about a second after a cut. Pass 1 therefore keeps the *latest* full-resolution frame of every still stretch: GPU bitmaps up to a memory budget, then PNGs.
- Most slides are captured without decoding anything again. This is about 5× faster than seeking, and the frame is at least as sharp.
- Moving slides, and anything over the budget, are decoded again from the nearest keyframe and the sharpest candidate is kept.
- The winner is cropped at full resolution: the content box found at 256 px is snapped to the real edges.
- Duplicates are matched with dHash + pHash perceptual hashes, then confirmed against the signatures, so similar-looking slides from the same template are *not* merged. Separately, the same content in different framings is matched by aligning the content thumbnails, even when one framing shows a little less of the picture.

Re-tuning sensitivity re-runs only Pass 1's segmentation on the cached signatures, which takes milliseconds. Images are captured only for new slides.

A deeper write-up is in [docs/PLAN.md](docs/PLAN.md).

---

## Development

Requirements: Node 20+ (CI uses Node 24).

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (Vitest)
npm run build      # typecheck + production build into dist/
npm run preview    # serve the production build
```

### Tests

- **Unit tests** (`npm test`): the detection engine against synthetic frame sequences. Covers scoring, adaptive thresholds, perceptual hashing, letterbox detection, and segmentation of hard cuts, crossfades, fades to black, Ken Burns motion and duplicates.
- **Real-video checks.** Needs [ffmpeg](https://ffmpeg.org/) on your PATH.

  ```bash
  npm run videos   # renders 10 test videos into test-videos/ (with ground truth)
  npm run verify   # decodes each one and checks the detected slides at all 3 presets
  ```

  The videos cover:
  - hard cuts
  - crossfades
  - mixed transitions with a repeated slide
  - Ken Burns
  - letterboxing
  - same-template slides
  - WebM/VP8
  - a long 720p file with the index at the end
  - a screen recording of a photo viewer: photos in an app window, then fullscreen with on-screen controls; one photo in both framings
  - a photo slideshow with home-video clips (handheld, tripod, short) and a fast Ken Burns pan that must stay a photo

  The last report is in [docs/verification.txt](docs/verification.txt). You can also drop any of these files into the running app.

- **Any video, from the command line** (needs ffmpeg). This prints every detected slide with its time range, content box and duplicates, and helps explain why a video splits or merges the way it does:

  ```bash
  npm run analyze -- path/to/video.mp4 [sensitivity 0..1]
  ```

### Project layout

```
src/
  engine/      signatures, diff scores, thresholds, segmentation, clips, hashing, crop (pure TS, unit-tested)
  ai/          Claude and Gemini photo descriptions (prompt, schema, providers)
  decode/      mp4box demuxing, WebCodecs decoding, <video> fallback
  worker/      the engine worker and its typed message protocol
  store/       app state (zustand), session history (IndexedDB), export settings
  export/      image encoding, EXIF, clip export worker, ZIP (fflate), PDF writer, filename templates
  components/  landing, processing, results (timeline, gallery, viewer), dialogs, UI kit
scripts/       test-video generator, verifier, icon generator
```

Stack: Vite, React, TypeScript (strict), Tailwind CSS, Framer Motion, mp4box.js, WebCodecs, Mediabunny, fflate, idb-keyval, dnd-kit, vite-plugin-pwa, and (loaded only when used) the Anthropic and Google Gen AI SDKs.

---

## Deploying

It's a static site: deploy the `dist/` folder anywhere.

**GitHub Pages** (already set up): [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) runs the tests, builds with `BASE_PATH=/<repo>/`, and publishes on every push to `main`. In a fork, enable it once under *Settings → Pages → Source: GitHub Actions*.

**Cloudflare Pages / Netlify / Vercel:** build command `npm run build`, output directory `dist`. Serving from a domain root needs no `BASE_PATH`.

**Any sub-path:** `BASE_PATH=/some/path/ npm run build`.

---

## Privacy

- No server and no analytics.
- Nothing is uploaded: the video is read straight from your disk by your browser.
- History lives in your browser's IndexedDB. Clear it from **Recent sessions → Clear all**.
- **AI descriptions are opt-in.** Only the photos you choose to describe are sent, directly from your browser to Anthropic (Claude) or Google (Gemini), resized to at most 1568 px, plus an enlarged strip of their bottom edge for date stamps. Gemini requests are sent with `store: false`. Your API key stays in your browser: in memory for the tab, or in local storage if you tick *Remember on this device*. Usage is billed to your own account.

## License

[MIT](LICENSE)
