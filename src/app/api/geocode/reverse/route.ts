import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"

// GET /api/geocode/reverse?lat=&lng= — browser-geolocation → US zip.
// Coordinates are rounded to ~1 km cells before any lookup or caching and are
// never stored at full precision.
export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
  const lat = Number(req.nextUrl.searchParams.get("lat"))
  const lng = Number(req.nextUrl.searchParams.get("lng"))
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return NextResponse.json({ zip: null }, { status: 400 })
  }
  const rl = lat.toFixed(2)
  const rg = lng.toFixed(2)
  const key = `${rl},${rg}`

  const cached = await withPg((c) =>
    c.query(`SELECT zip FROM geo_zip_cache WHERE cell_key = $1 AND expires_at > now()`, [key]),
  ).catch(() => null)
  if (cached?.rows[0]) return NextResponse.json({ zip: cached.rows[0].zip })

  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${rl}&lon=${rg}`,
      { headers: { "User-Agent": "AllAboutPawz/1.0 (aapawz.com)" }, signal: AbortSignal.timeout(6000) },
    )
    if (!r.ok) return NextResponse.json({ zip: null })
    const j = await r.json()
    const zip = String(j?.address?.postcode || "").match(/^\d{5}/)?.[0] || null
    if (j?.address?.country_code === "us" && zip) {
      await withPg((c) =>
        c.query(
          `INSERT INTO geo_zip_cache (cell_key, zip, expires_at) VALUES ($1,$2, now() + interval '30 days')
           ON CONFLICT (cell_key) DO UPDATE SET zip = EXCLUDED.zip, expires_at = EXCLUDED.expires_at`,
          [key, zip],
        ),
      ).catch(() => null)
      return NextResponse.json({ zip })
    }
  } catch {
    /* fall through */
  }
  return NextResponse.json({ zip: null })
}
