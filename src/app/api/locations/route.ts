import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"

// GET /api/locations — public, active salon locations only.
// Powers the customer portal's location switcher (booking context) and any
// "find a location" UI. Returns real tenant_locations rows — never mock data.
// If no locations are provisioned yet, returns an empty list (the UI hides
// the switcher rather than inventing locations).

export const dynamic = "force-dynamic"

const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "")
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || ""

export async function GET() {
  try {
    if (!SUPABASE_URL || !SERVICE_KEY) {
      return NextResponse.json({ locations: [] })
    }
    const sb = createClient(SUPABASE_URL, SERVICE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const { data, error } = await sb
      .from("tenant_locations")
      .select("id, name, address, timezone, is_primary")
      .eq("is_active", true)
      .order("is_primary", { ascending: false })
      .order("name", { ascending: true })
    if (error) throw error
    return NextResponse.json({
      locations: (data || []).map((l: any) => ({
        id: l.id,
        name: l.name,
        address: l.address || "",
        timezone: l.timezone || "",
        is_primary: Boolean(l.is_primary),
      })),
    })
  } catch (e) {
    console.error("[GET /api/locations]", e instanceof Error ? e.message : String(e))
    return NextResponse.json({ locations: [] })
  }
}
