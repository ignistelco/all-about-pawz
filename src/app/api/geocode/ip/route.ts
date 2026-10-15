import { NextRequest, NextResponse } from "next/server"

// GET /api/geocode/ip — best-effort US zip from the edge's IP geolocation
// headers. The IP itself is never read, logged or stored.
export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
  const zip = req.headers.get("x-vercel-ip-postal-code") || ""
  const country = req.headers.get("x-vercel-ip-country") || ""
  let city = ""
  try {
    city = decodeURIComponent(req.headers.get("x-vercel-ip-city") || "")
  } catch {}
  const ok = country === "US" && /^\d{5}$/.test(zip)
  return NextResponse.json(
    { zip: ok ? zip : null, city: ok && city ? city : null },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}
