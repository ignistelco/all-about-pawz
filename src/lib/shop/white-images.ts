// ---------------------------------------------------------------------------
// white-images — the white-background product image map.
//
// Owner directive 2026-10-20: every marketplace product image sits on a pure
// white background ("I had a script that transferred every image to a white
// background"). scripts/whiten-product-images.mjs rebuilds
// src/lib/shop/white-images.json { remoteUrl: "/products-white/<hash>.jpg" }
// from the pages' live pools (download → flood-fill background removal →
// trim → pad onto a white 4/4.7 canvas).
//
// This helper resolves a remote URL through that map at render time. The JSON
// is read with a short TTL so a re-run of the script lands within a minute
// without a server restart. No entry → null → the caller keeps the original
// URL (fail-open; the grid never breaks because the pipeline lags).
// ---------------------------------------------------------------------------

import "server-only"
import { readFileSync } from "fs"
import path from "path"

const MAP_PATH = path.join(process.cwd(), "src/lib/shop/white-images.json")
const TTL_MS = 60 * 1000

let cachedAt = 0
let cachedMap: Record<string, string> = {}

function loadMap(): Record<string, string> {
  const now = Date.now()
  if (now - cachedAt < TTL_MS && cachedAt > 0) return cachedMap
  try {
    cachedMap = JSON.parse(readFileSync(MAP_PATH, "utf8")) as Record<string, string>
  } catch {
    cachedMap = {}
  }
  cachedAt = now
  return cachedMap
}

/** Local white-background copy for a remote product image, or null. */
export function whiteImageFor(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    return loadMap()[url] ?? null
  } catch {
    return null
  }
}
