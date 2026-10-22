import { pgQuery } from "@/lib/pg"
import { buildSnapshotActive, snapshotImageDims } from "@/lib/shop/build-snapshot"

// Image-size cache. A photo is only used as a hero/tile when it is big enough
// to render sharp; sizes are probed once (first ~64KB of the file) and kept in
// shop_image_dims so page renders never fetch images.

export type Dims = { width: number; height: number }

export async function readDims(urls: string[]): Promise<Map<string, Dims>> {
  // BUILD SNAPSHOT (bounded build pass, 2026-10-22): during static
  // generation dimensions resolve from the prebuild snapshot.
  if (buildSnapshotActive()) return snapshotImageDims(urls)
  const out = new Map<string, Dims>()
  if (!urls.length) return out
  const rows = await pgQuery<{ url: string; width: number | null; height: number | null }>(
    `SELECT url, width, height FROM shop_image_dims WHERE url = ANY($1::text[]) AND width IS NOT NULL`,
    [urls],
  )
  for (const r of rows) if (r.width && r.height) out.set(r.url, { width: r.width, height: r.height })
  return out
}

/** Sharp enough for a hero or tile: long side at least `min` px and not a sliver. */
export const isSharp = (d: Dims | undefined, min = 600) =>
  !!d && Math.min(d.width, d.height) >= min * 0.85 && Math.max(d.width, d.height) / Math.min(d.width, d.height) <= 1.8
