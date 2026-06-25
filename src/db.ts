// Persistence for imported manga. Imported series (images + OCR text) are stored
// locally in the browser via IndexedDB so they survive reloads and never leave
// the device. Nothing here touches the network or the repo.
import type { Series } from "./types";

const DB_NAME = "manga-reader";
const STORE = "imported";
const VERSION = 1;

// On-disk shape: image is stored as a Blob (object URLs don't survive reloads).
export interface StoredPage {
  blob: Blob;
  width: number;
  height: number;
  blocks: import("./types").TextBlock[];
}
export interface StoredChapter {
  number: number;
  title?: string;
  en: StoredPage[];
  jp?: StoredPage[];
}
export interface StoredSeries {
  id: string;
  title: string;
  coverBlob?: Blob;
  createdAt: number;
  chapters: StoredChapter[];
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        t.oncomplete = () => db.close();
      }),
  );
}

export async function saveStoredSeries(series: StoredSeries): Promise<void> {
  await tx("readwrite", (s) => s.put(series));
}

export async function deleteImportedSeries(id: string): Promise<void> {
  await tx("readwrite", (s) => s.delete(id));
}

async function getAllStored(): Promise<StoredSeries[]> {
  try {
    return (await tx<StoredSeries[]>("readonly", (s) => s.getAll())) ?? [];
  } catch {
    return [];
  }
}

/** Map a stored page's Blob to a fresh object URL for rendering. */
function hydratePage(p: StoredPage) {
  return {
    image: URL.createObjectURL(p.blob),
    width: p.width,
    height: p.height,
    blocks: p.blocks,
  };
}

/** Load imported series and turn stored Blobs into renderable object URLs. */
export async function loadImportedSeries(): Promise<Series[]> {
  const stored = await getAllStored();
  return stored
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((s) => ({
      id: s.id,
      title: s.title,
      cover: s.coverBlob ? URL.createObjectURL(s.coverBlob) : undefined,
      imported: true,
      chapters: s.chapters.map((c) => ({
        number: c.number,
        title: c.title,
        en: c.en.map(hydratePage),
        jp: c.jp?.map(hydratePage),
      })),
    }));
}
