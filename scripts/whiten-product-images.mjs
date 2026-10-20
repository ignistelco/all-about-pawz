// ---------------------------------------------------------------------------
// whiten-product-images.mjs — the white-background product image pipeline.
//
// Owner directive 2026-10-20: "I had a script that transferred every image
// to a white background." Rebuilt here. For every product image the live
// pages render:
//   1. download the remote photo
//   2. sample the border to find the background color
//   3. flood-fill the background (edge-connected, tolerance-based) to pure
//      white, with a dilation pass to eat anti-alias halos
//   4. trim to the product's bounding box
//   5. pad onto a WHITE 800x940 (4/4.7 — the card's exact aspect) canvas,
//      contain + centered, so every card image is proportional and even
//   6. save public/products-white/<hash>.jpg and update
//      src/lib/shop/white-images.json { remoteUrl: localPath }
//
// The manifest is built by scraping the RUNNING dev server's home + shop
// pages (the server-side rendered pools), so it always covers exactly what
// visitors see. Resumable: existing outputs are skipped (use --force to
// redo). Re-run whenever the merchandising pool rotates.
//
// Usage: node scripts/whiten-product-images.mjs [--force]
// ---------------------------------------------------------------------------

import sharp from "sharp"
import fs from "fs/promises"
import path from "path"
import crypto from "crypto"

const BASE = "http://localhost:3000"
const OUT_DIR = path.resolve("public/products-white")
const MAP_FILE = path.resolve("src/lib/shop/white-images.json")
const PAGES = ["/", "/shop"]

// Card photo aspect 4/4.7 (marketplace comp) — images become proportional
// to the card, so object-fit never crops the product.
const CANVAS_W = 800
const CANVAS_H = 940
const MARGIN = 0.06 // 6% breathing room around the product

const BG_TOL = 34 // per-channel-ish Euclidean tolerance for flood fill
const DILATE_TOL = 64 // second pass for anti-alias halos
const NEAR_WHITE = 244 // corners brighter than this → already white

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function fetchPage(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(BASE + url, { headers: { "user-agent": "whiten-pipeline" } })
      if (res.ok) return await res.text()
    } catch {}
    await sleep(1500)
  }
  return ""
}

function extractImageUrls(html) {
  const urls = new Set()
  // Product-card photos: <div class="productphoto"><img src="https://..." />
  const re = /class="productphoto"[^>]*>\s*<img[^>]+src="(https?:\/\/[^"]+)"/g
  let m
  while ((m = re.exec(html))) urls.add(decodeEntities(m[1]))
  return [...urls]
}

function decodeEntities(s) {
  return s.replace(/&amp;/g, "&")
}

function hashUrl(url) {
  return crypto.createHash("sha1").update(url).digest("hex").slice(0, 12)
}

// --- Background whitening on the raw RGBA buffer -----------------------------
function whitenBuffer(data, w, h) {
  const idx = (x, y) => (y * w + x) * 4

  // Sample the four corners (5px in) for the dominant background color.
  const samples = []
  const pts = [
    [5, 5], [w - 6, 5], [5, h - 6], [w - 6, h - 6],
    [Math.floor(w / 2), 2], [Math.floor(w / 2), h - 3],
    [2, Math.floor(h / 2)], [w - 3, Math.floor(h / 2)],
  ]
  for (const [x, y] of pts) {
    const i = idx(x, y)
    if (i + 2 < data.length) samples.push([data[i], data[i + 1], data[i + 2]])
  }
  if (samples.length === 0) return { changed: false }
  const bg = samples.reduce(
    (acc, s) => [acc[0] + s[0], acc[1] + s[1], acc[2] + s[2]],
    [0, 0, 0]
  ).map((v) => Math.round(v / samples.length))

  const near = (r, g, b, tol) => {
    const d = Math.sqrt((r - bg[0]) ** 2 + (g - bg[1]) ** 2 + (b - bg[2]) ** 2)
    return d <= tol
  }

  // Already effectively white? (bg brighter than NEAR_WHITE in all channels)
  const alreadyWhite = bg[0] >= NEAR_WHITE && bg[1] >= NEAR_WHITE && bg[2] >= NEAR_WHITE

  // Flood fill from every border pixel within tolerance of bg.
  const mask = new Uint8Array(w * h)
  const queue = []
  const pushIf = (x, y, tol) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return
    const p = y * w + x
    if (mask[p]) return
    const i = p * 4
    if (near(data[i], data[i + 1], data[i + 2], tol)) {
      mask[p] = 1
      queue.push(p)
    }
  }
  for (let x = 0; x < w; x++) {
    pushIf(x, 0, BG_TOL)
    pushIf(x, h - 1, BG_TOL)
  }
  for (let y = 0; y < h; y++) {
    pushIf(0, y, BG_TOL)
    pushIf(w - 1, y, BG_TOL)
  }
  while (queue.length) {
    const p = queue.pop()
    const x = p % w
    const y = (p / w) | 0
    pushIf(x + 1, y, BG_TOL)
    pushIf(x - 1, y, BG_TOL)
    pushIf(x, y + 1, BG_TOL)
    pushIf(x, y - 1, BG_TOL)
  }

  // Dilation pass: pixels ADJACENT to the mask within DILATE_TOL → white
  // (eats the anti-alias halo ring around the product).
  const dilated = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x
      if (mask[p]) { dilated[p] = 1; continue }
      const adj =
        (x > 0 && mask[p - 1]) || (x < w - 1 && mask[p + 1]) ||
        (y > 0 && mask[p - w]) || (y < h - 1 && mask[p + w])
      if (adj) {
        const i = p * 4
        if (near(data[i], data[i + 1], data[i + 2], DILATE_TOL)) dilated[p] = 1
      }
    }
  }

  // Paint masked pixels pure white.
  let painted = 0
  for (let p = 0; p < w * h; p++) {
    if (mask[p] || dilated[p]) {
      const i = p * 4
      data[i] = 255
      data[i + 1] = 255
      data[i + 2] = 255
      data[i + 3] = 255
      painted++
    }
  }

  const ratio = painted / (w * h)
  // Failure guard: if the flood ate nearly everything, the "background" was
  // the whole image (busy photo / no clear bg) → report unchanged so the
  // caller falls back to contain-on-white (no destructive erase).
  const changed = !alreadyWhite && ratio > 0.02 && ratio < 0.985
  return { changed, alreadyWhite, ratio }
}

// --- Trim to the product's bounding box (non-white pixels) --------------------
function contentBBox(data, w, h) {
  let minX = w, minY = h, maxX = -1, maxY = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const isWhite = data[i] >= 250 && data[i + 1] >= 250 && data[i + 2] >= 250
      if (!isWhite) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < 0) return null
  return { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

async function processImage(url, outPath, force) {
  try {
    if (!force) {
      try {
        await fs.access(outPath)
        return { ok: true, skipped: true }
      } catch {}
    }

    const res = await fetch(url, {
      headers: { "user-agent": "Mozilla/5.0 (whiten-pipeline)" },
      signal: AbortSignal.timeout(20000),
    })
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` }
    const buf = Buffer.from(await res.arrayBuffer())

    // Normalize to RGBA via sharp, cap the working size (speed).
    let img = sharp(buf, { failOn: "none" }).rotate()
    const meta = await img.metadata()
    const maxSide = 1400
    if (meta.width > maxSide || meta.height > maxSide) {
      img = img.resize({ width: meta.width >= meta.height ? maxSide : undefined, height: meta.height > meta.width ? maxSide : undefined })
    }
    const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true })

    const { changed } = whitenBuffer(data, info.width, info.height)

    let product
    if (changed) {
      const bbox = contentBBox(data, info.width, info.height)
      if (bbox && bbox.width > 8 && bbox.height > 8) {
        // Trim with a tiny 2px bleed so we don't shave the product edge.
        const left = Math.max(0, bbox.left - 2)
        const top = Math.max(0, bbox.top - 2)
        const width = Math.min(info.width - left, bbox.width + 4)
        const height = Math.min(info.height - top, bbox.height + 4)
        product = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
          .extract({ left, top, width, height })
          .png()
          .toBuffer()
      }
    }

    // Contain the (whitened or original) product onto the white 4/4.7 canvas.
    const canvasW = CANVAS_W - Math.round(CANVAS_W * MARGIN * 2)
    const canvasH = CANVAS_H - Math.round(CANVAS_H * MARGIN * 2)
    const base = product ?? buf
    const baseMeta = await sharp(base, { failOn: "none" }).metadata()
    if (!baseMeta.width || !baseMeta.height) return { ok: false, error: "unreadable" }
    const scale = Math.min(canvasW / baseMeta.width, canvasH / baseMeta.height, 1)
    const scaled = await sharp(base, { failOn: "none" })
      .resize({
        width: Math.max(1, Math.round(baseMeta.width * scale)),
        height: Math.max(1, Math.round(baseMeta.height * scale)),
        fit: "inside",
        withoutEnlargement: scale >= 1 ? true : false,
      })
      .png()
      .toBuffer()

    const padX = Math.round((CANVAS_W - Math.round(baseMeta.width * scale)) / 2)
    const padY = Math.round((CANVAS_H - Math.round(baseMeta.height * scale)) / 2)
    const out = await sharp({
      create: { width: CANVAS_W, height: CANVAS_H, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
    })
      .composite([{ input: scaled, left: Math.max(0, padX), top: Math.max(0, padY) }])
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 86, mozjpeg: true })
      .toFile(outPath)

    return { ok: true, changed, bytes: out.size }
  } catch (e) {
    return { ok: false, error: e.message }
  }
}

async function main() {
  const force = process.argv.includes("--force")
  await fs.mkdir(OUT_DIR, { recursive: true })

  // 1. Manifest from the running pages (what visitors actually see).
  const urls = new Set()
  for (const p of PAGES) {
    const html = await fetchPage(p)
    for (const u of extractImageUrls(html)) urls.add(u)
  }
  const list = [...urls]
  console.log(`manifest: ${list.length} product images from ${PAGES.join(", ")}`)

  // 2. Existing map (preserve entries; resumable).
  let map = {}
  try {
    map = JSON.parse(await fs.readFile(MAP_FILE, "utf8"))
  } catch {}

  const report = { processed: 0, skipped: 0, failed: 0, failures: [] }
  for (const url of list) {
    const file = `${hashUrl(url)}.jpg`
    const outPath = path.join(OUT_DIR, file)
    const r = await processImage(url, outPath, force)
    if (r.ok) {
      map[url] = `/products-white/${file}`
      if (r.skipped) report.skipped++
      else report.processed++
    } else {
      report.failed++
      report.failures.push({ url, error: r.error })
      // keep any previous mapping on failure
    }
  }

  // 3. Drop mappings whose files vanished, then write the map atomically.
  const cleaned = {}
  for (const [u, local] of Object.entries(map)) {
    try {
      await fs.access(path.join(process.cwd(), "public", local.replace(/^\//, "")))
      cleaned[u] = local
    } catch {}
  }
  await fs.writeFile(MAP_FILE, JSON.stringify(cleaned, null, 2) + "\n")

  console.log(`done: ${report.processed} processed, ${report.skipped} skipped (cached), ${report.failed} failed → map has ${Object.keys(cleaned).length} entries`)
  for (const f of report.failures.slice(0, 8)) console.log(`  FAIL ${f.url.slice(0, 90)} — ${f.error}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
