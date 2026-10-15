import { NextRequest, NextResponse } from "next/server"
import { requireModuleApi } from "@/lib/admin/modules"
import { pgExec } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"
import {
  MUX_SETTING_KEYS,
  getMuxSettingsState,
  invalidateMuxSettings,
  type MuxSettingKey,
} from "@/lib/streaming/mux-settings"

export const dynamic = "force-dynamic"

// GET /api/admin/settings/mux — the live-selling plug's state.
// Secret VALUES are never returned; only configured flags + last-4 masks.
export async function GET(_req: NextRequest) {
  const gate = await requireModuleApi("administration", "read")
  if (gate) return gate
  try {
    const state = await getMuxSettingsState()
    return NextResponse.json({ ok: true, ...state })
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Failed to load Mux settings" },
      { status: 500 },
    )
  }
}

const LABELS: Record<MuxSettingKey, string> = {
  "mux.token_id": "Mux Token ID (live selling)",
  "mux.token_secret": "Mux Token Secret (live selling)",
  "mux.signing_secret": "Mux webhook signing secret (live selling)",
}

// PUT /api/admin/settings/mux — upsert mux.* keys in app_settings.
// Body: { "mux.token_id": "…", "mux.token_secret": "…", "mux.signing_secret": "…" }
// Only whitelisted keys are accepted. Empty string clears a key.
// The audit row names the FIELDS that changed — never a value.
export async function PUT(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write")
  if (gate) return gate
  try {
    const body = (await req.json()) as Record<string, unknown>
    const saved: string[] = []
    for (const key of MUX_SETTING_KEYS) {
      if (!(key in body)) continue
      const raw = body[key]
      const v = (typeof raw === "string" ? raw : raw == null ? "" : String(raw)).trim()
      const jsonVal = JSON.stringify(v)
      const updated = await pgExec(
        `UPDATE app_settings SET value = $2::jsonb, description = $3, updated_at = now(), updated_by = 'admin-settings' WHERE key = $1`,
        [key, jsonVal, LABELS[key]],
      )
      if (updated === 0) {
        await pgExec(
          `INSERT INTO app_settings (key, value, description, updated_at, updated_by) VALUES ($1, $2::jsonb, $3, now(), 'admin-settings')`,
          [key, jsonVal, LABELS[key]],
        )
      }
      saved.push(key)
    }
    if (saved.length === 0) {
      return NextResponse.json(
        { ok: false, error: "No recognized Mux settings keys in request body" },
        { status: 400 },
      )
    }
    invalidateMuxSettings()
    // Audit — field NAMES only; a credential value never enters the trail.
    try {
      await pgExec(
        `INSERT INTO public.activity_log (id, entity, "entityId", action, summary, actor, "createdAt", tenant_id)
         VALUES ($1, 'app_settings', NULL, 'mux_settings.updated', $2, 'admin', now(), $3)`,
        [
          `mux-settings-${Date.now()}`,
          `Mux live-selling settings updated: ${saved.join(", ")}`,
          TENANT_ID(),
        ],
      )
    } catch {
      // The audit gap is visible in logs; it never fails the settings write.
      console.error("[mux-settings] audit write failed (non-fatal)")
    }
    return NextResponse.json({ ok: true, saved })
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Failed to save Mux settings" },
      { status: 500 },
    )
  }
}
