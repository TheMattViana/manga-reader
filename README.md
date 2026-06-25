# Manga Reader — Out Loud

A bilingual manga reader that **reads the English translation aloud**, bubble by
bubble, highlighting each speech bubble as it's spoken. Accessibility-focused,
with an optional side-by-side Japanese track and OCR text overlays.

Inspired by [bilingualmanga.org](https://bilingualmanga.org) (which is shutting
down due to DMCA) — we reuse its *data shape* (independent EN/JP page tracks +
per-page OCR blocks) but **not** its content. Built fresh; no copyrighted manga
is bundled in this repo.

## Features

- 🔊 **Read aloud** — speaks the English text per page using the browser's
  built-in `SpeechSynthesis` (no API keys, works offline). Adjustable speed and
  voice; auto-advances through the chapter.
- 🟨 **Bubble highlight** — the bubble being read is highlighted with a caption.
- 🖱️ **Click to read** — click any bubble to start reading from there.
- 🇯🇵 **Dual language** — optional side-by-side Japanese page track for reference.
- ↔️ **Fit modes**, keyboard nav (`←`/`→` pages, `space` play/pause, `Esc` back).

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
```

The bundled sample ("The Lamp Merchant" — original, copyright-free) appears in
the library so the app works out of the box.

```bash
npm run build      # typecheck + production build into dist/
```

## Reading on your phone (no terminal) — in-browser import + offline

The app is a PWA: open it on your phone, import your own files, and it works
offline afterward (e.g. on the road). Everything stays on the device.

1. Open the deployed app in mobile Safari/Chrome and **Add to Home Screen**.
2. On the home screen, tap **+ Add manga** and either:
   - pick image files or a `.cbz`/`.zip` from your phone, or
   - paste a `.cbz`/`.zip` URL (or image URLs, one per line) and **Load from link**.
3. With *Read text aloud (OCR)* on, the app extracts the English text in the
   browser (first run downloads the English model) and reads it aloud with bubble
   highlights. Imported manga is saved in the browser (IndexedDB) and the app
   shell is cached by a service worker, so it opens and reads **offline**.

Notes:
- **Link loading needs CORS.** A URL only works if its host allows cross-site
  downloads. Files you host yourself, or a direct link with permissive CORS, work;
  many sites block it — in that case download the file first and use the file
  picker instead.
- Bring content you have the rights to. The app never uploads your images
  anywhere; OCR and storage are entirely local.

## Adding your own manga (developer / local testing)

> **Content policy.** This repo intentionally ships only the original sample.
> Real volumes (e.g. the Magi series used for testing) are **never committed** —
> they live under `content/library/`, which is gitignored. Don't push copyrighted
> manga to GitHub; that's exactly what got bilingualmanga DMCA'd.

### Option A — fetch from URLs you have rights to (local-only)

`scripts/fetch.mjs` is a generic downloader: give it a job file listing page
image URLs and it writes them into the ingest layout. It has **no scraper for
any specific site** — you supply the URLs, and you're responsible for only
fetching content you're licensed to use. Job files (`*.job.json`) and the output
(`_staging/`) are gitignored.

```bash
cp scripts/fetch.example.json magi-sinbad.job.json   # edit: add your URLs
node scripts/fetch.mjs --job magi-sinbad.job.json     # -> _staging/magi-sinbad
```

### Option B — ingest a folder you already have

Use the ingest script to load a folder of page images into your local library:

```bash
node scripts/ingest.mjs \
  --id magi-sinbad \
  --title "Magi: The Adventures of Sinbad" \
  --src /path/to/folder            # add --link to symlink instead of copy
```

Expected `--src` layout (`jp/` and `ocr/` are optional):

```
cover.(jpg|png|webp)
en/<chapter>/<page>.(jpg|png|webp|gif)      e.g. en/01/001.jpg
jp/<chapter>/<page>.(...)                    parallel Japanese track
ocr/en/<chapter>/<pageBasename>.json         [{ text, bbox:[x,y,w,h], order }]
```

`bbox` is normalized to `0..1` of the page image. Pages without OCR JSON still
display — they just have no text to read aloud. The script writes
`content/library/<id>/series.json` and registers it in the gitignored
`content/manifest.local.json`, so it shows up in the library automatically.

## Data format

Content is plain JSON + images served from `content/` (web root). See
[`src/types.ts`](src/types.ts) for the schema. The committed sample is generated
by [`scripts/make-sample.mjs`](scripts/make-sample.mjs), which doubles as a
worked example of the format.

```
content/
  manifest.json            # committed index → sample series (+ includes local)
  manifest.local.json      # gitignored — written by ingest, lists your library
  samples/lamp-merchant/   # committed original sample
  library/                 # gitignored — your ingested manga
```

A series is `Series → Chapter → { en: Page[], jp?: Page[] }`, and a `Page` has an
`image`, intrinsic `width`/`height`, and OCR `blocks` (`text`, normalized `bbox`,
reading `order`). The English track is what's read aloud.

## Architecture

- **Vite + React + TypeScript**, fully client-side.
- `src/content.ts` — loads/merges the manifest(s) into a library.
- `src/tts.ts` — `SpeechSynthesis` wrapper: sequential per-bubble playback with
  highlight callbacks, play/pause/stop, rate and voice control.
- `src/components/Reader.tsx` — the reading experience (TTS state, navigation,
  dual-language, fit modes).
- `src/components/PageView.tsx` — page image + positioned, clickable OCR overlays.

## Roadmap ideas

- Pluggable cloud TTS (Google/Azure/ElevenLabs) for more natural voices.
- On-import OCR (e.g. `manga-ocr`) so raw image dumps get text automatically.
- Per-bubble word-level highlight via `SpeechSynthesis` boundary events.
- Reading progress / bookmarks.
