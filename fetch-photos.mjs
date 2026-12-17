// Downloads placeholder product photos from Open Food Facts (free, CC BY-SA) for the sample catalog.
// Run once from this folder:   node fetch-photos.mjs          (add --force to re-download everything)
// Needs Node 18 or newer. Open Food Facts allows about 10 searches a minute, so this takes ~11 minutes for 100 items.
// Output: images/products/*.jpg, js/photos.js (name -> image path) and images/products/CREDITS.md.

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(ROOT, "images", "products");
const FORCE = process.argv.includes("--force");
const UA = "LindenSuperetteSite/0.1 (static prototype)";
const SEARCH_GAP_MS = 6500; // stay under ~10 searches per minute

const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "js", "data.js"), "utf8"), ctx);
const rows = ctx.window.LINDEN_SAMPLE;

fs.mkdirSync(OUT, { recursive: true });
const photosFile = path.join(ROOT, "js", "photos.js");
let photos = {};
try { photos = vm.runInNewContext(fs.readFileSync(photosFile, "utf8") + ";window.LINDEN_PHOTOS", { window: {} }) || {}; } catch {}
const creditsFile = path.join(OUT, "CREDITS.md");
const creditsJson = path.join(OUT, "credits.json");
let credits = {};
try { credits = JSON.parse(fs.readFileSync(creditsJson, "utf8")); } catch {}

const slug = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const query = name => name.replace(/\b\d+\s*(pack|pk)\b/gi, "").replace(/\bnip\b/gi, "").replace(/\s+/g, " ").trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function search(q) {
  const url = "https://world.openfoodfacts.org/cgi/search.pl?" + new URLSearchParams({
    search_terms: q, search_simple: "1", action: "process", json: "1", page_size: "10",
    fields: "code,product_name,brands,image_front_url,countries_tags"
  });
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error("search " + res.status);
  const data = await res.json();
  const withImg = (data.products || []).filter(p => p.image_front_url);
  // prefer products sold in the US
  return withImg.find(p => (p.countries_tags || []).includes("en:united-states")) || withImg[0] || null;
}

async function download(url, file) {
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error("image " + res.status);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

let found = 0, missed = [];
for (const [i, r] of rows.entries()) {
  const name = r[0];
  const rel = `images/products/${slug(name)}.jpg`;
  const file = path.join(ROOT, rel);
  const tag = `[${String(i + 1).padStart(3)}/${rows.length}] ${name}`;
  if (!FORCE && ["jpg", "png", "webp"].some(x => fs.existsSync(file.replace(/\.jpg$/, "." + x)))) { console.log(tag, "– already have it"); found++; continue; }
  try {
    const p = await search(query(name));
    if (!p) { console.log(tag, "– no photo found"); missed.push(name); }
    else {
      await download(p.image_front_url, file);
      photos[name] = rel;
      credits[name] = `https://world.openfoodfacts.org/product/${p.code}`;
      console.log(tag, "– saved", `(${p.product_name || "?"}${p.brands ? ", " + p.brands : ""})`);
      found++;
    }
  } catch (e) {
    console.log(tag, "– error:", e.message);
    missed.push(name);
  }
  fs.writeFileSync(photosFile, "/* Product name -> image file. Missing files fall back to the drawing. Updated by fetch-photos.mjs. */\nwindow.LINDEN_PHOTOS = " + JSON.stringify(photos, null, 2) + ";\nwindow.LINDEN_PHOTO_CREDIT = true;\n");
  await sleep(SEARCH_GAP_MS);
}

const lines = ["# Product photo credits", "", "Product photos from Open Food Facts (https://world.openfoodfacts.org), licensed CC BY-SA 3.0.", "Placeholders for the demo: replace with the store's own photos before launch.", ""];
for (const [n, u] of Object.entries(credits)) lines.push(`- ${n}: ${u}`);
fs.writeFileSync(creditsFile, lines.join("\n") + "\n");
fs.writeFileSync(creditsJson, JSON.stringify(credits, null, 2));

console.log(`\nDone. ${found} of ${rows.length} items have photos.`);
if (missed.length) console.log("No photo for:", missed.join(", "), "\nThose keep their drawing. You can add photos for them in the owner portal.");
console.log("Refresh the site to see them.");
