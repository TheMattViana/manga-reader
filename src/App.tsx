import { useEffect, useState } from "react";
import type { Chapter, Series } from "./types";
import { loadLibrary } from "./content";
import { Reader } from "./components/Reader";

interface Selection {
  series: Series;
  chapter: Chapter;
}

export function App() {
  const [library, setLibrary] = useState<Series[] | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);

  useEffect(() => {
    loadLibrary().then(setLibrary);
  }, []);

  if (selection) {
    return (
      <Reader
        series={selection.series}
        chapter={selection.chapter}
        onExit={() => setSelection(null)}
      />
    );
  }

  return (
    <div className="library">
      <header className="library__header">
        <h1>Manga Reader — Out Loud</h1>
        <p className="muted">
          Reads the English translation aloud, bubble by bubble. Pick a chapter.
        </p>
      </header>

      {library === null && <p className="muted">Loading library…</p>}
      {library !== null && library.length === 0 && (
        <p className="muted">
          No content found. Add some with <code>npm run ingest</code> or check{" "}
          <code>content/manifest.json</code>.
        </p>
      )}

      <div className="library__grid">
        {library?.map((series) => (
          <section key={series.id} className="series-card">
            <div className="series-card__cover">
              {series.cover ? (
                <img src={"/" + series.cover} alt={series.title} />
              ) : (
                <div className="series-card__cover--placeholder">
                  {series.title}
                </div>
              )}
              {series.sample && <span className="badge">sample</span>}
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
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
