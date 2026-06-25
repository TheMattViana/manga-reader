import { useMemo } from "react";
import type { Page } from "../types";

// Imported pages use blob:/data: URLs; sample pages use paths under /content,
// resolved against the app base (root in dev, /manga-reader/ on Pages).
function resolveSrc(image: string): string {
  return /^(blob:|data:|https?:|\/)/.test(image)
    ? image
    : import.meta.env.BASE_URL + image;
}

interface PageViewProps {
  page: Page;
  fit: "height" | "width";
  /** Index (in reading order) of the block currently being read; -1 = none. */
  activeBlockOrder?: number;
  /** Called with the reading-order index when a block is clicked. */
  onBlockClick?: (orderIndex: number) => void;
  label?: string;
}

export function PageView({
  page,
  fit,
  activeBlockOrder = -1,
  onBlockClick,
  label,
}: PageViewProps) {
  // Sort once so overlay indices match the reading order used by the TTS engine.
  const ordered = useMemo(
    () => [...page.blocks].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [page.blocks],
  );

  const aspect = page.width / page.height;

  return (
    <figure className={`page page--fit-${fit}`} style={{ aspectRatio: aspect }}>
      {label && <figcaption className="page__label">{label}</figcaption>}
      <img
        className="page__img"
        src={resolveSrc(page.image)}
        alt=""
        draggable={false}
      />
      <div className="page__overlay">
        {ordered.map((block, i) => {
          const [x, y, w, h] = block.bbox;
          const isActive = i === activeBlockOrder;
          return (
            <button
              key={block.id}
              className={`bubble${isActive ? " bubble--active" : ""}${
                onBlockClick ? " bubble--clickable" : ""
              }`}
              style={{
                left: `${x * 100}%`,
                top: `${y * 100}%`,
                width: `${w * 100}%`,
                height: `${h * 100}%`,
              }}
              title={block.text}
              onClick={onBlockClick ? () => onBlockClick(i) : undefined}
              tabIndex={onBlockClick ? 0 : -1}
            >
              {isActive && <span className="bubble__caption">{block.text}</span>}
            </button>
          );
        })}
      </div>
    </figure>
  );
}
