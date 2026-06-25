import { useCallback, useEffect, useRef, useState } from "react";
import type { Chapter, Series } from "./types";
import { loadLibrary } from "./content";
import { loadImportedSeries, deleteImportedSeries } from "./db";
import { importManga, type ImportProgress } from "./import";
import { Reader } from "./components/Reader";
import { OfflineHint } from "./components/OfflineHint";

interface Selection {
  series: Series;
  chapter: Chapter;
}

// blob:/data:/http/absolute pass through; sample covers live under /content,
// resolved against the app base (root in dev, /manga-reader/ on Pages).
function coverSrc(cover: string): string {
  return /^(blob:|data:|https?:|\/)/.test(cover)
    ? cover
    : import.meta.env.BASE_URL + cover;
}

export function App() {
  const [library, setLibrary] = useState<Series[] | null>(null);
  const [imported, setImported] = useState<Series[]>([]);
  const [selection, setSelection] = useState<Selection | null>(null);

  const refresh = useCallback(() => {
    loadLibrary().then(setLibrary);
    loadImportedSeries().then(setImported);
  }, []);

  useEffect(() => refresh(), [refresh]);

  if (selection) {
    return (
      <Reader
        series={selection.series}
        chapter={selection.chapter}
        onExit={() => setSelection(null)}
      />
    );
  }

  const all = [...imported, ...(library ?? [])];

  return (
    <div className="library">
      <OfflineHint />
      <header className="library__header">
        <h1>Manga Reader — Out Loud</h1>
        <p className="muted">
          Reads the English translation aloud, bubble by bubble. Pick a chapter,
          or add your own manga below.
        </p>
      </header>

      <Importer onImported={refresh} />

      {library === null && <p className="muted">Loading library…</p>}
      {library !== null && all.length === 0 && (
        <p className="muted">No manga yet. Add some above to get started.</p>
      )}

      <div className="library__grid">
        {all.map((series) => (
          <section key={series.id} className="series-card">
            <div className="series-card__cover">
              {series.cover ? (
                <img src={coverSrc(series.cover)} alt={series.title} />
              ) : (
                <div className="series-card__cover--placeholder">
                  {series.title}
                </div>
              )}
              {series.sample && <span className="badge">sample</span>}
              {series.imported && <span className="badge badge--alt">yours</span>}
            </div>
            <h2>{series.title}</h2>
            <ul className="chapter-list">
              {series.chapters.map((chapter) => (
                <li key={chapter.number}>
                  <button
                    className="link-btn"
                    onClick={() => setSelection({ series, chapter })}
                  >
                    Chapter {chapter.number}
                    {chapter.title ? ` — ${chapter.title}` : ""}
                    <span className="muted"> · {chapter.en.length}p</span>
                  </button>
                </li>
              ))}
            </ul>
            {series.imported && (
              <button
                className="link-btn link-btn--danger"
                onClick={() => {
                  if (confirm(`Remove "${series.title}" from this device?`)) {
                    deleteImportedSeries(series.id).then(refresh);
                  }
                }}
              >
                Remove
              </button>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

function Importer({ onImported }: { onImported: () => void }) {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [ocr, setOcr] = useState(true);
  const [proxy, setProxy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const start = async (
    args: { files?: File[]; urls?: string[]; proxy?: boolean },
    fallbackName: string,
  ) => {
    setError(null);
    setBusy(true);
    setProgress({ phase: "extracting" });
    try {
      await importManga({
        title: title.trim() || fallbackName || "My Manga",
        ...args,
        ocr,
        onProgress: setProgress,
      });
      setTitle("");
      setUrl("");
      onImported();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setProgress(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const run = (files: File[]) => {
    if (files.length === 0) return;
    const fallback = files[0].name
      .replace(/\.[^.]+$/, "")
      .replace(/[_-]+/g, " ");
    start({ files }, fallback);
  };

  const runUrls = () => {
    const urls = url
      .split(/[\n,\s]+/)
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length === 0) return;
    const fallback = (() => {
      try {
        return new URL(urls[0]).pathname
          .split("/")
          .pop()!
          .replace(/\.[^.]+$/, "")
          .replace(/[_-]+/g, " ");
      } catch {
        return "My Manga";
      }
    })();
    start({ urls, proxy }, fallback);
  };

  return (
    <section className="importer">
      <div className="importer__row">
        <input
          className="importer__title"
          placeholder="Title (optional)"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          disabled={busy}
        />
        <label className="ctl ctl--check">
          <input
            type="checkbox"
            checked={ocr}
            onChange={(e) => setOcr(e.target.checked)}
            disabled={busy}
          />
          Read text aloud (OCR)
        </label>
        <button
          className="btn btn--primary"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          {busy ? "Importing…" : "+ Add manga (images or .cbz/.zip)"}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*,.zip,.cbz"
          multiple
          hidden
          onChange={(e) => run(Array.from(e.target.files ?? []))}
        />
      </div>

      <div className="importer__or">— or load from a link —</div>
      <div className="importer__row">
        <input
          className="importer__url"
          placeholder="Paste a .cbz/.zip URL, or image URLs (one per line)"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          disabled={busy}
        />
        <button className="btn" disabled={busy || !url.trim()} onClick={runUrls}>
          Load from link
        </button>
      </div>
      <label className="ctl ctl--check importer__proxy">
        <input
          type="checkbox"
          checked={proxy}
          onChange={(e) => setProxy(e.target.checked)}
          disabled={busy}
        />
        Use a CORS proxy if the host blocks downloads (routes the link through a
        third-party service)
      </label>

      {progress && (
        <div className="importer__progress">
          {progress.phase === "downloading" &&
            `Downloading ${progress.page ?? 0}/${progress.totalPages ?? "?"}…`}
          {progress.phase === "extracting" && "Reading files…"}
          {progress.phase === "ocr" && (
            <>
              Reading text {progress.page ?? 0}/{progress.totalPages ?? "?"}
              {progress.pageProgress !== undefined &&
                ` (${Math.round(progress.pageProgress * 100)}%)`}
            </>
          )}
          {progress.phase === "saving" && "Saving to this device…"}
        </div>
      )}
      {error && <div className="importer__error">{error}</div>}
      <p className="muted importer__hint">
        Everything stays on your device (saved in this browser) and works offline
        afterward. OCR runs locally — the first run downloads the English model.
        Link loading needs a <em>direct</em> image or .cbz/.zip URL — not a reader
        page. If the host blocks cross-site downloads (CORS), tick the proxy box
        above to route just that fetch through a public proxy.
      </p>
    </section>
  );
}
