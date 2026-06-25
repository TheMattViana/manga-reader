#!/usr/bin/env node
// Generic, LOCAL-ONLY page downloader. Given a job file that lists page image
// URLs you have the rights to fetch, it downloads them into the layout expected
// by scripts/ingest.mjs. Nothing here is committed: job files (*.job.json) and
// the output (_staging/) are gitignored.
//
// You are responsible for only fetching content you're licensed to use. This
// tool intentionally has no built-in scraper for any specific manga site.
//
// Usage:
//   node scripts/fetch.mjs --job magi-sinbad.job.json
//
// Job file format (magi-sinbad.job.json):
//   {
//     "out": "_staging/magi-sinbad",        // where pages are written
//     "concurrency": 6,                       // optional, default 6
//     "headers": { "Referer": "..." },        // optional request headers
//     "chapters": [
//       {
//         "name": "01",
//         "en": ["https://host/.../001.jpg", "https://host/.../002.jpg"],
//         "jp": ["https://host/.../001.jpg"]   // optional
//       }
//     ]
//   }
//
// Tip: instead of listing every URL, you can use a template + count:
//   { "name": "01", "enTemplate": "https://host/ch01/{n}.jpg",
//     "enPages": 18, "pad": 3 }   // -> .../001.jpg .. .../018.jpg
//
// After fetching:
//   node scripts/ingest.mjs --id magi-sinbad --title "..." --src _staging/magi-sinbad
import { mkdir, writeFile, readFile, access } from "node:fs/promises";
import { join, extname } from "node:path";

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) out[argv[i].replace(/^--/, "")] = argv[i + 1];
  return out;
}

function expand(chapter, lang) {
  const explicit = chapter[lang];
  if (Array.isArray(explicit)) return explicit;
  const tmpl = chapter[`${lang}Template`];
  const count = chapter[`${lang}Pages`];
  if (tmpl && count) {
    const pad = chapter.pad ?? 3;
    return Array.from({ length: count }, (_, i) =>
      tmpl.replace("{n}", String(i + 1).padStart(pad, "0")),
    );
  }
  return [];
}

async function exists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

function extFromUrl(url) {
  const e = extname(new URL(url).pathname).toLowerCase();
  return /\.(jpe?g|png|webp|gif|avif)$/.test(e) ? e : ".jpg";
}

async function download(url, dest, headers) {
  if (await exists(dest)) return "skip";
  let lastErr;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      await writeFile(dest, buf);
      return "ok";
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  }
  throw lastErr;
}

// Tiny concurrency-limited map.
async function pmap(items, limit, fn) {
  const results = [];
  let i = 0;
  const workers = Array.from({ length: limit }, async () => {
    while (i < items.length) {
      const idx = i++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.job) {
    console.error("Usage: node scripts/fetch.mjs --job <file.job.json>");
    process.exit(1);
  }
  const job = JSON.parse(await readFile(args.job, "utf8"));
  const out = job.out ?? "_staging/download";
  const headers = job.headers ?? {};
  const concurrency = job.concurrency ?? 6;

  let ok = 0;
  let skip = 0;
  let fail = 0;

  for (const chapter of job.chapters ?? []) {
    for (const lang of ["en", "jp"]) {
      const urls = expand(chapter, lang);
      if (!urls.length) continue;
      const dir = join(out, lang, chapter.name);
      await mkdir(dir, { recursive: true });
      await pmap(urls, concurrency, async (url, idx) => {
        const dest = join(dir, String(idx + 1).padStart(3, "0") + extFromUrl(url));
        try {
          const r = await download(url, dest, headers);
          if (r === "ok") ok++;
          else skip++;
        } catch (e) {
          fail++;
          console.error(`  FAIL ${lang}/${chapter.name} #${idx + 1}: ${e.message}`);
        }
      });
      console.log(`  ${lang}/${chapter.name}: ${urls.length} pages`);
    }
  }

  console.log(`\nDone. downloaded=${ok} skipped=${skip} failed=${fail} → ${out}`);
  console.log(
    `Next: node scripts/ingest.mjs --id <id> --title "<title>" --src ${out}`,
  );
}

main();
