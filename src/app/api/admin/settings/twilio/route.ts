import { NextRequest, NextResponse } from "next/server"
import { requireModuleApi } from "@/lib/admin/modules"
import { pgExec, pgQuery } from "@/lib/pg"
import { resolveTenantId } from "@/lib/admin-api"
import { maskKey } from "@/lib/email/provider-settings"
import { getTwilioConfig } from "@/lib/support/twilio"

// ============================================================================
// /api/admin/settings/twilio — Twilio credentials for the support SMS
// channel, per tenant. The mirror of /admin/settings/email's discipline:
// secret VALUES are never returned (configured flags + last-4 masks
// only), a blank field on save keeps the stored value, and the keys
// live exactly where the runtime resolves them (twilio.ts):
//   per-tenant:  twilio.<tenantId>.account_sid / .auth_token /
//                .phone_number   in app_settings
//   platform:    twilio.account_sid / .auth_token / .phone_number
//   env fallback: TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN /
//                TWILIO_PHONE_NUMBER
// This face manages the ACTIVE tenant's override keys. Platform keys
// and env are shown as presence/source only — they are not editable
// from a tenant screen.
// ============================================================================

const FIELDS = ["account_sid", "auth_token", "phone_number"] as const
type TwilioField = (typeof FIELDS)[number]

const tenantKey = (tid: string, f: TwilioField) => `twilio.${tid}.${f}`
const platformKey = (f: TwilioField) => `twilio.${f}`

/** getTwilioConfig takes a pg-style client; adapt pgQuery to it. */
const pgClient = {
  query: async (sql: string, params?: unknown[]) => ({
    rows: await pgQuery<Record<string, unknown>>(sql, params as any),
  }),
}

async function readKeyValues(keys: string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>()
  const rows = await pgQuery<{ key: string; value: unknown }>(
    `SELECT key, value FROM app_settings WHERE key = ANY($1::text[])`,
    [keys],
  ).catch(() => [] as { key: string; value: unknown }[])
  for (const r of rows) {
    const v = r.value
    out.set(r.key, typeof v === "string" ? v : v == null ? null : String(v))
  }
  return out
}

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("administration", "read")
  if (gate) return gate

  try {
    const tid = resolveTenantId(req)
    const cfg = await getTwilioConfig(pgClient as any, tid)
    const keys = [
      ...FIELDS.map((f) => tenantKey(tid, f)),
      ...FIELDS.map((f) => platformKey(f)),
    ]
    const values = await readKeyValues(keys)
    const tenantHas = (f: TwilioField) => !!values.get(tenantKey(tid, f))
    const platformHas = (f: TwilioField) => !!values.get(platformKey(f))

    return NextResponse.json({
      ok: true,
      configured: cfg.configured,
      source: cfg.source,
      tenant: {
        hasOwn: FIELDS.some(tenantHas),
        accountSidMasked: maskKey(values.get(tenantKey(tid, "account_sid")) ?? null),
        authTokenMasked: maskKey(values.get(tenantKey(tid, "auth_token")) ?? null),
        // The support number is the tenant's published texting number,
        // not a secret — returned in full like the email face's from.
        phoneNumber: values.get(tenantKey(tid, "phone_number")) ?? null,
      },
      platform: {
        hasAny: FIELDS.some(platformHas),
        accountSidMasked: maskKey(values.get(platformKey("account_sid")) ?? null),
        authTokenMasked: maskKey(values.get(platformKey("auth_token")) ?? null),
        phoneNumber: values.get(platformKey("phone_number")) ?? null,
      },
      envFallback: {
        accountSid: !!process.env.TWILIO_ACCOUNT_SID,
        authToken: !!process.env.TWILIO_AUTH_TOKEN,
        phoneNumber: !!process.env.TWILIO_PHONE_NUMBER,
      },
      smsInboundPath: "/api/support/sms/inbound",
      note: "Resolution order: this tenant's keys, then the platform keys, then environment variables. Secrets are write-only — a saved value is never shown again; leave a field blank to keep it.",
    })
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Failed to load Twilio settings" },
      { status: 500 },
    )
  }
}

export async function PUT(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write")
  if (gate) return gate

  try {
    const tid = resolveTenantId(req)
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")
    const clear = new Set(
      Array.isArray(body.clear) ? body.clear.filter((x): x is string => typeof x === "string") : [],
    )

    const incoming: Record<TwilioField, string> = {
      account_sid: str(body.account_sid),
      auth_token: str(body.auth_token),
      phone_number: str(body.phone_number),
    }
    if (incoming.account_sid && !/^AC[0-9a-fA-F]{32}$/.test(incoming.account_sid)) {
      return NextResponse.json(
        { ok: false, error: "Twilio Account SIDs start with AC followed by 32 hex characters" },
        { status: 400 },
      )
    }
    if (incoming.auth_token && incoming.auth_token.length < 16) {
      return NextResponse.json(
        { ok: false, error: "That auth token looks too short to be a Twilio auth token" },
        { status: 400 },
      )
    }
    if (incoming.phone_number && incoming.phone_number.replace(/\D/g, "").length < 7) {
      return NextResponse.json(
        { ok: false, error: "Enter the Twilio phone number customers will text (digits, country code included)" },
        { status: 400 },
      )
    }

    for (const f of FIELDS) {
      const key = tenantKey(tid, f)
      if (clear.has(f)) {
        await pgExec(`DELETE FROM app_settings WHERE key = $1`, [key])
      } else if (incoming[f]) {
        await pgExec(
          `INSERT INTO app_settings (key, value, updated_at, updated_by)
           VALUES ($1, to_jsonb($2::text), now(), 'admin/settings/twilio')
           ON CONFLICT (key) DO UPDATE
             SET value = EXCLUDED.value, updated_at = now(), updated_by = 'admin/settings/twilio'`,
          [key, incoming[f]],
        )
      }
      // blank + not cleared → the stored value stands (write-only discipline)
    }

    const cfg = await getTwilioConfig(pgClient as any, tid)
    return NextResponse.json({ ok: true, saved: true, configured: cfg.configured, source: cfg.source })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "Save failed" }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write")
  if (gate) return gate

  try {
    const tid = resolveTenantId(req)
    let removed = 0
    for (const f of FIELDS) {
      removed += await pgExec(`DELETE FROM app_settings WHERE key = $1`, [tenantKey(tid, f)])
    }
    const cfg = await getTwilioConfig(pgClient as any, tid)
    return NextResponse.json({ ok: true, removed, configured: cfg.configured, source: cfg.source })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "Remove failed" }, { status: 500 })
  }
}
