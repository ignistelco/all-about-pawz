import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { listLiveFeed } from "@/lib/sellers/live"

export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// GET /api/live — the discovery feed's data: exactly the sellers
// currently live (status 'active', seller approved) with their
// featured product first. Public, no auth. Viewer counts are NOT
// here — they come from Supabase Realtime presence on the watch
// path, never from polling this feed.
// ---------------------------------------------------------------------------

export async function GET() {
  try {
    const items = await withPg((c) => listLiveFeed(c, TENANT_ID()))
    if (!items) {
      return NextResponse.json({ ok: false, error: "Live feed is unavailable right now." }, { status: 503 })
    }
    return NextResponse.json({ ok: true, lives: items })
  } catch {
    return NextResponse.json({ ok: false, error: "Live feed is unavailable right now." }, { status: 503 })
  }
}
