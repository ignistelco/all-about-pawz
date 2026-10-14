import { NextRequest, NextResponse } from "next/server"
import { getCurrentUser } from "@/lib/auth/server"
import { supabaseConfig, supabaseReady } from "@/lib/repo"
import { resolveTenantId } from "@/lib/admin-api"
import { isPortalTheme } from "@/lib/portal-theme"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/account/theme — the signed-in user's OWN portal theme: the color of
// the shared (portals) shell's top band + sidebar (white / black / blue /
// orange / turquoise; Sunny's directive 2026-10-14). Stored on
// public.portal_user_preferences (migration 20261048), keyed by AUTH USER
// id so the choice follows the person across the customer, employee,
// seller, and admin shells.
//
// Scope proof: the row key comes ONLY from getCurrentUser() — the
// server-side session. The request body carries no identity field and any
// it did carry would be ignored: a user can only ever read or write the
// single row keyed by their own session id. theme = null clears the
// preference (back to the shell's default gray).
// ============================================================================

async function sb<T = any>(path: string, init?: RequestInit): Promise<T> {
  const { url, key } = supabaseConfig
  if (!url || !key) throw new Error("Supabase is not configured.")
  const res = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    cache: "no-store",
  })
  if (!res.ok) {
    const t = await res.text().catch(() => res.statusText)
    throw new Error(`Supabase ${res.status}: ${t}`)
  }
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

export async function GET() {
  try {
    if (!supabaseReady) {
      return NextResponse.json({ error: "Accounts are not configured." }, { status: 503 })
    }
    const user = await getCurrentUser().catch(() => null)
    if (!user) {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 })
    }
    const rows = await sb<any[]>(
      `portal_user_preferences?user_id=eq.${encodeURIComponent(user.id)}&select=portal_theme&limit=1`,
    )
    const theme = rows?.[0]?.portal_theme ?? null
    return NextResponse.json({ theme: isPortalTheme(theme) ? theme : null })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not load your theme." },
      { status: 500 },
    )
  }
}

export async function PUT(req: NextRequest) {
  try {
    if (!supabaseReady) {
      return NextResponse.json({ error: "Accounts are not configured." }, { status: 503 })
    }
    const user = await getCurrentUser().catch(() => null)
    if (!user) {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 })
    }
    const body = await req.json().catch(() => ({}))
    const theme = body?.theme ?? null
    if (theme !== null && !isPortalTheme(theme)) {
      return NextResponse.json(
        { error: "Theme must be one of: white, black, blue, orange, turquoise — or null for the default." },
        { status: 400 },
      )
    }
    const rows = await sb<any[]>(
      `portal_user_preferences?on_conflict=user_id`,
      {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify({
          user_id: user.id,
          tenant_id: resolveTenantId(req),
          portal_theme: theme,
          updated_at: new Date().toISOString(),
        }),
      },
    )
    const saved = rows?.[0]?.portal_theme ?? theme
    return NextResponse.json({ theme: isPortalTheme(saved) ? saved : null })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not save your theme." },
      { status: 500 },
    )
  }
}
