// In-browser manga import. Takes image files (or a .cbz/.zip) the user picks on
// their device, OCRs the English text client-side with Tesseract.js, and builds
// a Series persisted locally via IndexedDB. No server, no network upload of the
// images themselves — everything stays in the browser.
import JSZip from "jszip";
import { createWorker, type Worker } from "tesseract.js";
import type { Series, TextBlock } from "./types";
import {
  saveStoredSeries,
  loadImportedSeries,
  type StoredPage,
  type StoredSeries,
} from "./db";

const IMG_RE = /\.(jpe?g|png|webp|gif|avif|bmp)$/i;

// Public CORS proxies, tried in order, only when the user opts in. They let the
// app fetch images from hosts that don't send CORS headers — at the cost of
// routing the request URL through a third party. Used for direct image/.cbz/.zip
// links, never for credentials or the OCR'd content (that stays local).
const CORS_PROXIES: ((url: string) => string)[] = [
  (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}`,
  (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
];

// Heuristic: did we get an HTML web page instead of an image/archive? This is the
// common mistake of pasting a reader-page URL rather than a direct image link.
// Narrow on purpose so we don't misclassify XML/SVG-ish payloads as HTML.
async function looksLikeHtml(blob: Blob): Promise<boolean> {
  if (/^text\/html/i.test(blob.type)) return true;
  const head = (await blob.slice(0, 256).text()).trim().toLowerCase();
  return head.startsWith("<!doctype html") || head.startsWith("<html");
}

// Fetch one URL as a Blob. Tries a direct fetch first; if that fails (or is asked
// to) and the user opted into a proxy, falls back through the CORS proxies.
async function fetchAsBlob(url: string, useProxy: boolean): Promise<Blob> {
  let direct: Response | null = null;
  try {
    direct = await fetch(url);
  } catch {
    direct = null; // network or CORS failure — fall through
  }
  if (direct && direct.ok) return direct.blob();

  if (!useProxy) {
    if (direct && !direct.ok) {
      throw new Error(`Download failed (${direct.status}) for ${url}`);
    }
    throw new Error(
      `Couldn't fetch ${url}. The host may block cross-site downloads (CORS). ` +
        `Tick "Use a CORS proxy if blocked" and try again.`,
    );
  }

  for (const proxy of CORS_PROXIES) {
    try {
      const res = await fetch(proxy(url));
      if (res.ok) return res.blob();
    } catch {
      // try the next proxy
    }
  }
  throw new Error(
    `Couldn't fetch ${url}, even through a CORS proxy. The host may be blocking ` +
      `downloads, or the link isn't a direct image/.cbz/.zip URL.`,
  );
}

export interface ImportProgress {
  phase: "downloading" | "extracting" | "ocr" | "saving" | "done";
  page?: number;
  totalPages?: number;
  /** 0..1 OCR progress for the current page. */
  pageProgress?: number;
}

function naturalSort(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

async function blobToImages(
  name: string,
  blob: Blob,
): Promise<{ name: string; blob: Blob }[]> {
  // Treat as an archive if the filename OR the bytes look like a ZIP ("PK").
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  const isZip = /\.(zip|cbz)$/i.test(name) || (head[0] === 0x50 && head[1] === 0x4b);
  if (isZip) {
    const zip = await JSZip.loadAsync(blob);
    const entries = Object.values(zip.files).filter(
      (e) => !e.dir && IMG_RE.test(e.name),
    );
    return Promise.all(
      entries.map(async (e) => ({ name: e.name, blob: await e.async("blob") })),
    );
  }
  if (IMG_RE.test(name) || blob.type.startsWith("image/")) {
    return [{ name, blob }];
  }
  return [];
}

async function filesToImageBlobs(
  files: File[],
): Promise<{ name: string; blob: Blob }[]> {
  const out: { name: string; blob: Blob }[] = [];
  for (const file of files) out.push(...(await blobToImages(file.name, file)));
  return out.sort((a, b) => naturalSort(a.name, b.name));
}

async function urlsToImageBlobs(
  urls: string[],
  onProgress?: (p: ImportProgress) => void,
  useProxy = false,
): Promise<{ name: string; blob: Blob }[]> {
  const out: { name: string; blob: Blob }[] = [];
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i].trim();
    if (!url) continue;
    onProgress?.({ phase: "downloading", page: i + 1, totalPages: urls.length });
    const blob = await fetchAsBlob(url, useProxy);
    if (await looksLikeHtml(blob)) {
      throw new Error(
        `${url} is a web page, not a direct image or .cbz/.zip file. Open the ` +
          `page, then copy the direct image URLs (right-click an image → "Copy ` +
          `image address") or a .cbz/.zip download link and paste those instead.`,
      );
    }
    const name = new URL(url).pathname.split("/").pop() || `page-${i + 1}`;
    const imgs = await blobToImages(name, blob);
    if (imgs.length === 0) {
      throw new Error(
        `${url} didn't contain any images (need JPG/PNG/WebP or a .cbz/.zip).`,
      );
    }
    out.push(...imgs);
  }
  return out.sort((a, b) => naturalSort(a.name, b.name));
}

async function imageDimensions(blob: Blob): Promise<{ w: number; h: number }> {
  try {
    const bmp = await createImageBitmap(blob);
    const dims = { w: bmp.width, h: bmp.height };
    bmp.close();
    return dims;
  } catch {
    return { w: 1000, h: 1500 };
  }
}

// Turn Tesseract line output into reading-order text blocks with normalized
// bounding boxes. Lines are read top-to-bottom, then left-to-right.
function linesToBlocks(data: any, w: number, h: number): TextBlock[] {
  const lines: { x0: number; y0: number; x1: number; y1: number; text: string }[] =
    (data.lines ?? [])
      .map((l: any) => ({
        x0: l.bbox.x0,
        y0: l.bbox.y0,
        x1: l.bbox.x1,
        y1: l.bbox.y1,
        text: (l.text ?? "").replace(/\s+/g, " ").trim(),
      }))
      .filter((l: any) => l.text.length > 0);

  lines.sort((a, b) =>
    Math.abs(a.y0 - b.y0) > h * 0.03 ? a.y0 - b.y0 : a.x0 - b.x0,
  );

  return lines.map((l, i) => ({
    id: `l${i + 1}`,
    text: l.text,
    order: i + 1,
    bbox: [l.x0 / w, l.y0 / h, (l.x1 - l.x0) / w, (l.y1 - l.y0) / h] as [
      number,
      number,
      number,
      number,
    ],
  }));
}

export interface ImportOptions {
  title: string;
  /** Provide either picked files or a list of URLs to fetch. */
  files?: File[];
  urls?: string[];
  onProgress?: (p: ImportProgress) => void;
  /** Skip OCR (faster; pages display but have no text to read). */
  ocr?: boolean;
  /** For URL imports: fall back to a public CORS proxy when a host blocks fetch. */
  proxy?: boolean;
}

export async function importManga(opts: ImportOptions): Promise<Series> {
  const { title, files = [], urls = [], onProgress, ocr = true, proxy = false } =
    opts;

  const images = urls.length
    ? await urlsToImageBlobs(urls, onProgress, proxy)
    : (onProgress?.({ phase: "extracting" }), await filesToImageBlobs(files));
  if (images.length === 0) {
    throw new Error("No image files found (need JPG/PNG/WebP or a .cbz/.zip).");
  }

  let worker: Worker | null = null;
  if (ocr) {
    worker = await createWorker("eng", undefined, {
      logger: (m: { status: string; progress: number }) => {
        if (m.status === "recognizing text") {
          onProgress?.({ phase: "ocr", pageProgress: m.progress });
        }
      },
    });
  }

  const pages: StoredPage[] = [];
  for (let i = 0; i < images.length; i++) {
    const { blob } = images[i];
    onProgress?.({ phase: "ocr", page: i + 1, totalPages: images.length });
    const { w, h } = await imageDimensions(blob);
    let blocks: TextBlock[] = [];
    if (worker) {
      const { data } = await worker.recognize(blob);
      blocks = linesToBlocks(data, w, h);
    }
    pages.push({ blob, width: w, height: h, blocks });
  }

  if (worker) await worker.terminate();

  onProgress?.({ phase: "saving" });
  const id = `imported-${slug(title)}-${Date.now().toString(36)}`;
  const stored: StoredSeries = {
    id,
    title,
    coverBlob: pages[0]?.blob,
    createdAt: Date.now(),
    chapters: [{ number: 1, en: pages }],
  };
  await saveStoredSeries(stored);
  onProgress?.({ phase: "done" });

  const [series] = (await loadImportedSeries()).filter((s) => s.id === id);
  return series;
}

function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 40);
}
