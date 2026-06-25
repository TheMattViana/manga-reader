// Generates the bundled sample series: original, copyright-free "manga" pages
// (SVG) plus a series.json manifest in the reader's data format. The committed
// output under content/samples/ is what makes the app run out-of-the-box; this
// script just documents/reproduces it. Run: node scripts/make-sample.mjs
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "content", "samples", "lamp-merchant");
const W = 800;
const H = 1200;

// Source of truth: each page is a list of panels; each bubble has text in both
// languages, a reading order, and a position. bbox is derived from position.
const pages = [
  {
    panels: [
      { x: 40, y: 40, w: 720, h: 540 },
      { x: 40, y: 600, w: 720, h: 560 },
    ],
    bubbles: [
      { cx: 250, cy: 160, rx: 170, ry: 80, order: 1,
        en: "A lamp! Half price today!", jp: "ランプだよ！本日半額！" },
      { cx: 540, cy: 760, rx: 180, ry: 90, order: 2,
        en: "Does it really grant wishes?", jp: "本当に願いが叶うの？" },
    ],
  },
  {
    panels: [
      { x: 40, y: 40, w: 720, h: 700 },
      { x: 40, y: 760, w: 720, h: 400 },
    ],
    bubbles: [
      { cx: 250, cy: 180, rx: 190, ry: 95, order: 1,
        en: "Only one way to find out.", jp: "確かめるしかないね。" },
      { cx: 540, cy: 920, rx: 170, ry: 80, order: 2,
        en: "Here goes nothing...", jp: "いくぞ……" },
    ],
  },
  {
    panels: [{ x: 40, y: 40, w: 720, h: 1120 }],
    bubbles: [
      { cx: 400, cy: 250, rx: 240, ry: 120, order: 1,
        en: "WHO DARES WAKE ME?", jp: "我を起こすのは誰だ！" },
      { cx: 300, cy: 900, rx: 200, ry: 95, order: 2,
        en: "Um... a paying customer?", jp: "あの……お客さんです？" },
    ],
  },
  {
    panels: [
      { x: 40, y: 40, w: 720, h: 560 },
      { x: 40, y: 620, w: 720, h: 540 },
    ],
    bubbles: [
      { cx: 400, cy: 180, rx: 230, ry: 110, order: 1,
        en: "Fine. One wish. Choose wisely.", jp: "よかろう。願いは一つ。よく選べ。" },
      { cx: 400, cy: 880, rx: 240, ry: 110, order: 2,
        en: "I wish this story had a sequel!", jp: "続編が読みたい！" },
    ],
  },
];

const esc = (s) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Naive width-based word wrap for the SVG bubble text.
function wrap(text, maxChars) {
  const words = text.split(" ");
  const lines = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > maxChars) {
      if (line) lines.push(line);
      line = w;
    } else {
      line = (line + " " + w).trim();
    }
  }
  if (line) lines.push(line);
  return lines;
}

function bubbleSvg(b, lang) {
  const text = lang === "en" ? b.en : b.jp;
  const maxChars = lang === "en" ? 16 : 9;
  const lines = wrap(text, maxChars);
  const lh = 30;
  const startY = b.cy - ((lines.length - 1) * lh) / 2;
  const tspans = lines
    .map(
      (l, i) =>
        `<text x="${b.cx}" y="${startY + i * lh}" text-anchor="middle" ` +
        `font-family="'Comic Sans MS', system-ui, sans-serif" font-size="24" ` +
        `font-weight="700" fill="#111">${esc(l)}</text>`,
    )
    .join("");
  return (
    `<ellipse cx="${b.cx}" cy="${b.cy}" rx="${b.rx}" ry="${b.ry}" ` +
    `fill="#fff" stroke="#111" stroke-width="3"/>${tspans}`
  );
}

function pageSvg(page, lang) {
  const panels = page.panels
    .map(
      (p) =>
        `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" ` +
        `fill="#e9eef5" stroke="#111" stroke-width="4"/>` +
        `<line x1="${p.x}" y1="${p.y + p.h * 0.62}" x2="${p.x + p.w}" ` +
        `y2="${p.y + p.h * 0.62}" stroke="#c4ccd8" stroke-width="2"/>`,
    )
    .join("");
  const bubbles = page.bubbles.map((b) => bubbleSvg(b, lang)).join("");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" ` +
    `viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#fff"/>` +
    `${panels}${bubbles}</svg>`
  );
}

function coverSvg() {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" ` +
    `viewBox="0 0 600 800"><rect width="600" height="800" fill="#1b2330"/>` +
    `<circle cx="300" cy="320" r="150" fill="#ffb020"/>` +
    `<text x="300" y="335" text-anchor="middle" font-size="120">🪔</text>` +
    `<text x="300" y="600" text-anchor="middle" fill="#fff" font-size="48" ` +
    `font-family="system-ui" font-weight="800">The Lamp</text>` +
    `<text x="300" y="660" text-anchor="middle" fill="#fff" font-size="48" ` +
    `font-family="system-ui" font-weight="800">Merchant</text></svg>`
  );
}

function toPage(page, idx, lang) {
  return {
    image: `samples/lamp-merchant/${lang}/${String(idx + 1).padStart(3, "0")}.svg`,
    width: W,
    height: H,
    blocks: page.bubbles.map((b, i) => ({
      id: `p${idx + 1}b${i + 1}`,
      text: lang === "en" ? b.en : b.jp,
      order: b.order,
      bbox: [
        (b.cx - b.rx) / W,
        (b.cy - b.ry) / H,
        (2 * b.rx) / W,
        (2 * b.ry) / H,
      ],
    })),
  };
}

async function main() {
  await mkdir(join(OUT, "en"), { recursive: true });
  await mkdir(join(OUT, "jp"), { recursive: true });

  for (let i = 0; i < pages.length; i++) {
    const n = String(i + 1).padStart(3, "0");
    await writeFile(join(OUT, "en", `${n}.svg`), pageSvg(pages[i], "en"));
    await writeFile(join(OUT, "jp", `${n}.svg`), pageSvg(pages[i], "jp"));
  }
  await writeFile(join(OUT, "cover.svg"), coverSvg());

  const series = {
    id: "lamp-merchant",
    title: "The Lamp Merchant (sample)",
    cover: "samples/lamp-merchant/cover.svg",
    sample: true,
    chapters: [
      {
        number: 1,
        title: "The Bargain",
        en: pages.map((p, i) => toPage(p, i, "en")),
        jp: pages.map((p, i) => toPage(p, i, "jp")),
      },
    ],
  };
  await writeFile(
    join(OUT, "series.json"),
    JSON.stringify(series, null, 2) + "\n",
  );

  console.log(`Wrote sample to ${OUT}`);
}

main();
