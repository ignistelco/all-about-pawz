import sharp from "sharp"
import { pgQuery } from "@/lib/pg"
import { readDims, type Dims } from "@/lib/shop/image-quality"

// Script-only: fetches the first 64KB of each image and records its dimensions.
// Kept out of lib/ so sharp never enters the Next.js server bundle.

async function probe(url: string): Promise<Dims | null> {
  try {
    const r = await fetch(url, { headers: { Range: "bytes=0-65535" }, signal: AbortSignal.timeout(6000) })
    if (!r.ok && r.status !== 206) return null
    const buf = Buffer.from(await r.arrayBuffer())
    const m = await sharp(buf, { failOn: "none" }).metadata()
    return m.width && m.height ? { width: m.width, height: m.height } : null
  } catch {
    return null
  }
}

/** Dimensions for each url, probing and persisting the ones not seen before. */
export async function ensureDims(urls: string[], concurrency = 8): Promise<Map<string, Dims>> {
  const unique = [...new Set(urls)]
  const known = await readDims(unique)
  const missing = unique.filter((u) => !known.has(u))
  for (let i = 0; i < missing.length; i += concurrency) {
    await Promise.all(
      missing.slice(i, i + concurrency).map(async (u) => {
        const d = await probe(u)
        await pgQuery(
          `INSERT INTO shop_image_dims (url, width, height) VALUES ($1,$2,$3)
           ON CONFLICT (url) DO UPDATE SET width = EXCLUDED.width, height = EXCLUDED.height, checked_at = now()`,
          [u, d?.width ?? null, d?.height ?? null],
        )
        if (d) known.set(u, d)
      }),
    )
  }
  return known
}

