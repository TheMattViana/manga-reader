import type { Manifest, Series } from "./types";

// content/ is served under the app's base path (root in dev, /manga-reader/ on
// GitHub Pages). BASE_URL always ends in a slash.
const BASE = import.meta.env.BASE_URL;

async function fetchJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(BASE + path, { cache: "no-cache" });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** Recursively resolve a manifest and any included manifests into series paths. */
async function collectSeriesPaths(
  manifestPath: string,
  seen: Set<string>,
): Promise<string[]> {
  if (seen.has(manifestPath)) return [];
  seen.add(manifestPath);

  const manifest = await fetchJson<Manifest>(manifestPath);
  if (!manifest) return [];

  const paths = [...(manifest.series ?? [])];
  for (const inc of manifest.include ?? []) {
    paths.push(...(await collectSeriesPaths(inc, seen)));
  }
  return paths;
}

/**
 * Load every series referenced by content/manifest.json (committed sample) and
 * content/manifest.local.json (gitignored local library, if present).
 */
export async function loadLibrary(): Promise<Series[]> {
  const seen = new Set<string>();
  const paths = [
    ...(await collectSeriesPaths("manifest.json", seen)),
    ...(await collectSeriesPaths("manifest.local.json", seen)),
  ];

  const uniquePaths = Array.from(new Set(paths));
  const series = await Promise.all(uniquePaths.map((p) => fetchJson<Series>(p)));

  // Drop any that failed to load, dedupe by id (sample first wins ties).
  const byId = new Map<string, Series>();
  for (const s of series) {
    if (s && !byId.has(s.id)) byId.set(s.id, s);
  }
  return Array.from(byId.values());
}
