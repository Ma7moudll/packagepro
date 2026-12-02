// Batch T20 Part 3 — driver for the unwired render
// prototype. Renders every catalogue product through
// the shared function in lib/dieline-gen/
// render-prototype.ts and writes, per product, an SVG
// file and (when a chromium binary is available) a PNG
// page showing the drawing with its caption, plus one
// contact-sheet PNG with all products and captions.
//
// Usage:
//   node --experimental-strip-types scripts/dieline-render-prototype.ts [OUT_DIR]
// Environment:
//   CHROMIUM_BIN  path to a chromium headless shell;
//                 without it, SVGs and HTML pages are
//                 written and PNG conversion is
//                 reported as skipped.
// Nothing here is imported by the app.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { resolve } from "node:path"
import { execFileSync } from "node:child_process"
import { renderProduct } from "../lib/dieline-gen/render-prototype.ts"

const OUT = resolve(process.argv[2] ?? "dieline-renders")
mkdirSync(OUT, { recursive: true })

const src = readFileSync(new URL("../lib/editor/data/products-data.ts", import.meta.url), "utf8")
const body = src.slice(src.indexOf("export const PRODUCTS"), src.indexOf("\n]\n", src.indexOf("export const PRODUCTS")))
const products: { id: string; dims: { length: number; width: number; height: number } }[] = []
for (const block of body.split(/\n  \{\n/)) {
  const id = block.match(/^ {4}id: "([^"]+)"/m)?.[1]
  const d = block.match(/defaultDimensions: \{ length: (\d+), width: (\d+), height: (\d+) \}/)
  if (id && d) products.push({ id, dims: { length: +d[1], width: +d[2], height: +d[3] } })
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;")
const cells: string[] = []
let rendered = 0
for (const { id, dims } of products) {
  const r = renderProduct(id, dims)
  if (r.failures.length > 0) throw new Error(`${id}: checkDieline failures: ${r.failures.join(" | ")}`)
  writeFileSync(`${OUT}/${id}.svg`, r.svg)
  const page = `<!doctype html><html><head><style>html,body{margin:0;background:#fff;font-family:sans-serif}svg{max-width:960px;max-height:660px;display:block;margin:8px}.cap{font-size:15px;margin:10px;color:#111;max-width:960px}</style></head><body><div class="cap">${esc(r.caption)}</div>${r.svg}</body></html>`
  writeFileSync(`${OUT}/${id}.html`, page)
  cells.push(`<div class="cell">${r.svg}<div class="cap">${esc(r.caption)}</div></div>`)
  rendered++
}
const sheet = `<!doctype html><html><head><style>html,body{margin:0;background:#fff;font-family:sans-serif}.grid{display:grid;grid-template-columns:repeat(5,1fr);gap:10px;padding:10px}.cell{border:1px solid #ccc;padding:6px;height:300px;overflow:hidden}svg{max-width:100%;max-height:225px;display:block}.cap{font-size:11px;color:#111;margin-top:4px}</style></head><body><div class="grid">${cells.join("")}</div></body></html>`
writeFileSync(`${OUT}/contact-sheet.html`, sheet)
console.log(`rendered ${rendered} of ${products.length} products (svg + html) into ${OUT}`)

const chromium = process.env.CHROMIUM_BIN
if (!chromium) {
  console.log("PNG conversion skipped: CHROMIUM_BIN is not set")
  process.exit(0)
}
for (const { id } of products) {
  execFileSync(chromium, ["--headless", "--disable-gpu", "--no-sandbox", `--screenshot=${OUT}/${id}.png`, "--window-size=1000,760", "--hide-scrollbars", `file://${OUT}/${id}.html`], { stdio: "ignore" })
}
execFileSync(chromium, ["--headless", "--disable-gpu", "--no-sandbox", `--screenshot=${OUT}/contact-sheet.png`, "--window-size=1800,3450", "--hide-scrollbars", `file://${OUT}/contact-sheet.html`], { stdio: "ignore" })
console.log(`png written for ${rendered} products plus contact-sheet.png`)
