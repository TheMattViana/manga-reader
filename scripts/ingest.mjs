#!/usr/bin/env node
// Ingest a local manga folder into the reader's content/library (GITIGNORED).
// Nothing this script produces is committed — it's for loading your own copies
// of manga (e.g. the Magi volumes) for local testing.
//
// Usage:
//   node scripts/ingest.mjs --id magi-sinbad \
//        --title "Magi: The Adventures of Sinbad" --src /path/to/folder
//
// Expected --src layout (jp/ and ocr/ are optional):
//   cover.(jpg|png|webp)
//   en/<chapter>/<page>.(jpg|png|webp|gif)      e.g. en/01/001.jpg
//   jp/<chapter>/<page>.(...)                    parallel JP track
//   ocr/en/<chapter>/<pageBasename>.json         [{ text, bbox:[x,y,w,h], order }]
//                                                 bbox normalized 0..1
//
// Pages are copied into content/library/<id>/ (use --link to symlink instead).
import {
  cp,
  mkdir,
  readdir,
  readFile,
  symlink,
  writeFile,
  stat,
} from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, extname, join } from "node:path";

const IMG_EXT = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i].replace(/^--/, "");
    out[k] = argv[i + 1];
  }
  return out;
}

async function listDirs(dir) {
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  return entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

async function listImages(dir) {
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && IMG_EXT.has(extname(e.name).toLowerCase()))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

// Minimal intrinsic-size reader for PNG and JPEG; falls back to a sane default.
async function imageSize(file) {
  try {
    const buf = await readFile(file);
    // PNG: width/height are big-endian uint32 at bytes 16 and 20.
    if (buf.length > 24 && buf.toString("ascii", 1, 4) === "PNG") {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    // JPEG: scan for a Start-Of-Frame marker (0xFFC0..0xFFCF, excl. C4/C8/CC).
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let o = 2;
      while (o < buf.length) {
        if (buf[o] !== 0xff) {
          o++;
          continue;
        }
        const marker = buf[o + 1];
        if (marker >= 0xc0 && marker <= 0xcf &&
            marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { height: buf.readUInt16BE(o + 5), width: buf.readUInt16BE(o + 7) };
        }
        o += 2 + buf.readUInt16BE(o + 2);
      }
    }
  } catch {
    /* ignore */
  }
  return { width: 1000, height: 1500 };
}

async function loadOcr(ocrDir, chapter, pageFile) {
  const p = join(ocrDir, chapter, basename(pageFile, extname(pageFile)) + ".json");
  if (!existsSync(p)) return [];
  try {
    const data = JSON.parse(await readFile(p, "utf8"));
    return (Array.isArray(data) ? data : data.blocks ?? []).map((b, i) => ({
      id: b.id ?? `b${i + 1}`,
      text: String(b.text ?? ""),
      bbox: b.bbox,
      order: b.order ?? i + 1,
    }));
  } catch {
    return [];
  }
}

async function buildTrack({ srcLang, outLang, id, chapter, link, ocrDir, ROOT }) {
  const files = await listImages(srcLang);
  const pages = [];
  for (const f of files) {
    const srcFile = join(srcLang, f);
    const relImage = `library/${id}/${outLang}/${chapter}/${f}`;
    const destFile = join(ROOT, "content", relImage);
    await mkdir(join(destFile, ".."), { recursive: true });
    if (!existsSync(destFile)) {
      if (link) await symlink(srcFile, destFile);
      else await cp(srcFile, destFile);
    }
    const { width, height } = await imageSize(srcFile);
    pages.push({
      image: relImage,
      width,
      height,
      blocks: outLang === "en" ? await loadOcr(ocrDir, chapter, f) : [],
    });
  }
  return pages;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { id, title, src } = args;
  const link = "link" in args;
  if (!id || !title || !src) {
    console.error(
      'Usage: node scripts/ingest.mjs --id <id> --title "<title>" --src <dir> [--link]',
    );
    process.exit(1);
  }
  if (!existsSync(src) || !(await stat(src)).isDirectory()) {
    console.error(`--src is not a directory: ${src}`);
    process.exit(1);
  }

  const ROOT = join(import.meta.dirname, "..");
  const enRoot = join(src, "en");
  const jpRoot = join(src, "jp");
  const ocrDir = join(src, "ocr", "en");

  const chapterNames = await listDirs(enRoot);
  if (chapterNames.length === 0) {
    console.error(`No chapter folders found under ${enRoot}`);
    process.exit(1);
  }

  const chapters = [];
  for (const ch of chapterNames) {
    const en = await buildTrack({
      srcLang: join(enRoot, ch), outLang: "en", id, chapter: ch, link, ocrDir, ROOT,
    });
    const jp = existsSync(join(jpRoot, ch))
      ? await buildTrack({
          srcLang: join(jpRoot, ch), outLang: "jp", id, chapter: ch, link, ocrDir, ROOT,
        })
      : undefined;
    chapters.push({
      number: Number.parseInt(ch, 10) || chapters.length + 1,
      en,
      ...(jp && jp.length ? { jp } : {}),
    });
    console.log(`  ch ${ch}: ${en.length} EN pages${jp ? `, ${jp.length} JP` : ""}`);
  }

  // Cover (optional).
  let cover;
  for (const ext of [".jpg", ".png", ".webp"]) {
    if (existsSync(join(src, "cover" + ext))) {
      cover = `library/${id}/cover${ext}`;
      const dest = join(ROOT, "content", cover);
      await mkdir(join(dest, ".."), { recursive: true });
      if (!existsSync(dest)) await cp(join(src, "cover" + ext), dest);
      break;
    }
  }

  const series = { id, title, ...(cover && { cover }), chapters };
  const seriesPath = `library/${id}/series.json`;
  await writeFile(
    join(ROOT, "content", seriesPath),
    JSON.stringify(series, null, 2) + "\n",
  );

  // Register in the gitignored local manifest.
  const localManifestPath = join(ROOT, "content", "manifest.local.json");
  let local = { series: [] };
  if (existsSync(localManifestPath)) {
    try {
      local = JSON.parse(await readFile(localManifestPath, "utf8"));
    } catch {
      /* start fresh */
    }
  }
  local.series = Array.from(new Set([...(local.series ?? []), seriesPath]));
  await writeFile(localManifestPath, JSON.stringify(local, null, 2) + "\n");

  console.log(`\nIngested "${title}" (${chapters.length} chapters) → ${seriesPath}`);
  console.log("Run `npm run dev` and open the library.");
}

main();
