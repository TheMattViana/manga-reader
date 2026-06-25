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
): Promise<{ name: string; blob: Blob }[]> {
  const out: { name: string; blob: Blob }[] = [];
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i].trim();
    if (!url) continue;
    onProgress?.({ phase: "downloading", page: i + 1, totalPages: urls.length });
    let res: Response;
    try {
      res = await fetch(url);
    } catch {
      throw new Error(
        `Couldn't fetch ${url}. The host may block cross-site downloads (CORS).`,
      );
    }
    if (!res.ok) throw new Error(`Download failed (${res.status}) for ${url}`);
    const name = new URL(url).pathname.split("/").pop() || `page-${i + 1}`;
    out.push(...(await blobToImages(name, await res.blob())));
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
}

export async function importManga(opts: ImportOptions): Promise<Series> {
  const { title, files = [], urls = [], onProgress, ocr = true } = opts;

  const images = urls.length
    ? await urlsToImageBlobs(urls, onProgress)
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
