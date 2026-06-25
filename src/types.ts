// Core data model for the bilingual "out loud" manga reader.
//
// Design notes:
// - A page's spoken text comes from OCR "text blocks". Each block carries a
//   bounding box (normalized 0..1) so the reader can highlight the bubble
//   currently being read aloud.
// - EN and JP are independent page tracks (as in bilingualmanga.org): they can
//   have different page counts and are synced by index/anchor, not 1:1.
// - "Out loud" reads the EN track (accessibility). The JP track is optional and
//   shown for reference.

export type Lang = "en" | "jp";

export interface TextBlock {
  /** Stable id within a page, used for highlight tracking. */
  id: string;
  /** The text to display / speak. */
  text: string;
  /** Normalized bounding box [x, y, width, height] in 0..1 of the page image. */
  bbox: [number, number, number, number];
  /** Reading order within the page (ascending). Falls back to array order. */
  order?: number;
}

export interface Page {
  /** Image URL relative to /content (e.g. "samples/sinbad-sample/en/001.svg"). */
  image: string;
  /** Intrinsic pixel size, used to preserve aspect ratio before the image loads. */
  width: number;
  height: number;
  /** OCR / transcription blocks for this page. Empty if none. */
  blocks: TextBlock[];
}

export interface Chapter {
  number: number;
  title?: string;
  /** English page track (the one read aloud). */
  en: Page[];
  /** Japanese page track (optional reference). */
  jp?: Page[];
}

export interface Series {
  id: string;
  title: string;
  /** Cover image URL relative to /content. */
  cover?: string;
  /** True for the bundled original sample; helps the UI label demo content. */
  sample?: boolean;
  /** True for series imported in-browser (stored locally, not from /content). */
  imported?: boolean;
  chapters: Chapter[];
}

/** Top-level index file (content/manifest.json). Points at per-series files. */
export interface Manifest {
  /** Relative paths (under /content) to additional index files to merge in. */
  include?: string[];
  /** Relative paths (under /content) to per-series JSON files. */
  series: string[];
}
