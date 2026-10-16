// ---------------------------------------------------------------------------
// streaming/mux-settings.ts — the platform's Mux credentials, plugged in
// by an admin (Sunny's ruling pattern, the Shippo/Zoom plug idiom):
// Mux is the PLATFORM's streaming account for live selling; the admin
// enters the Token ID + Token Secret + webhook signing secret on the
// settings face and the platform reads them server-side. No credential
// exists in code — a value comes from the admin plug, or from the
// MUX_TOKEN_ID / MUX_TOKEN_SECRET / MUX_WEBHOOK_SECRET environment
// as fallback (see readRaw). With neither in place, the live layer
// reads "not configured" honestly.
//
// Source of truth: the app_settings key/value table (mux.* keys — the
// shipping.* precedent in lib/shipping/settings.ts), environment as
// fallback. WRITE-ONLY discipline (the hard gate): read paths return
// configured flags + last-4 masks ONLY; the value-returning resolver
// is server-internal and must never be serialized to a client.
// ---------------------------------------------------------------------------

import { pgQuery } from "@/lib/pg"
import { cached, invalidate } from "@/lib/cache"

export const MUX_SETTING_KEYS = [
  "mux.token_id",
  "mux.token_secret",
  "mux.signing_secret",
] as const

export type MuxSettingKey = (typeof MUX_SETTING_KEYS)[number]

export interface MuxCredentials {
  tokenId: string
  tokenSecret: string
  signingSecret: string
}

export interface MuxSettingsState {
  configured: boolean
  tokenId: { configured: boolean; masked: string | null }
  tokenSecret: { configured: boolean; masked: string | null }
  signingSecret: { configured: boolean; masked: string | null }
  updatedAt: string | null
}

const TTL_MS = 5 * 60 * 1000

function str(v: unknown): string | null {
  if (v == null) return null
  const s = typeof v === "string" ? v : String(v)
  const t = s.trim()
  return t ? t : null
}

const mask = (v: string | null): string | null => (v ? `••••${v.slice(-4)}` : null)

async function readRaw(): Promise<{ values: Map<string, string | null>; updatedAt: string | null }> {
  const values = new Map<string, string | null>()
  let updatedAt: string | null = null
  try {
    const rows = await pgQuery<{ key: string; value: unknown; updated_at: string | null }>(
      `SELECT key, value, updated_at FROM app_settings WHERE key = ANY($1::text[])`,
      [MUX_SETTING_KEYS as unknown as string[]],
    )
    for (const r of rows) {
      values.set(r.key, str(r.value))
      if (r.updated_at && (!updatedAt || r.updated_at > updatedAt)) updatedAt = r.updated_at
    }
  } catch {
    // DB unreachable — env fallbacks below still apply.
  }
  if (!values.get("mux.token_id")) values.set("mux.token_id", str(process.env.MUX_TOKEN_ID))
  if (!values.get("mux.token_secret")) values.set("mux.token_secret", str(process.env.MUX_TOKEN_SECRET))
  if (!values.get("mux.signing_secret")) values.set("mux.signing_secret", str(process.env.MUX_WEBHOOK_SECRET))
  return { values, updatedAt }
}

/** The admin-safe settings state — booleans + masks ONLY. */
export async function getMuxSettingsState(): Promise<MuxSettingsState> {
  return cached("mux:settings-state", TTL_MS, async () => {
    const { values, updatedAt } = await readRaw()
    const tokenId = values.get("mux.token_id") ?? null
    const tokenSecret = values.get("mux.token_secret") ?? null
    const signingSecret = values.get("mux.signing_secret") ?? null
    return {
      configured: Boolean(tokenId && tokenSecret && signingSecret),
      tokenId: { configured: Boolean(tokenId), masked: mask(tokenId) },
      tokenSecret: { configured: Boolean(tokenSecret), masked: mask(tokenSecret) },
      signingSecret: { configured: Boolean(signingSecret), masked: mask(signingSecret) },
      updatedAt,
    }
  })
}

/**
 * The tenant-independent platform Mux config, or null when any leg of
 * the set is missing. Server-internal: carries credential VALUES for
 * the descriptor builders + webhook verifier only.
 */
export async function resolveMuxCredentials(): Promise<MuxCredentials | null> {
  const { values } = await readRaw()
  const tokenId = values.get("mux.token_id")
  const tokenSecret = values.get("mux.token_secret")
  const signingSecret = values.get("mux.signing_secret")
  if (!tokenId || !tokenSecret || !signingSecret) return null
  return { tokenId, tokenSecret, signingSecret }
}

/**
 * The API credential pair ONLY (token id + secret) — creating and
 * disabling streams never need the webhook signing secret, so a
 * missing signing secret must not block provisioning (it blocks
 * only the webhook door, which resolves its secret separately).
 * Server-internal, same discipline as resolveMuxCredentials.
 */
export async function resolveMuxApiCredentials(): Promise<{
  tokenId: string
  tokenSecret: string
} | null> {
  const { values } = await readRaw()
  const tokenId = values.get("mux.token_id")
  const tokenSecret = values.get("mux.token_secret")
  if (!tokenId || !tokenSecret) return null
  return { tokenId, tokenSecret }
}

/** Whether the streaming API pair is plugged in (values never leave). */
export async function isMuxApiConfigured(): Promise<boolean> {
  return (await resolveMuxApiCredentials()) !== null
}

/** Signing secret only (the webhook endpoint's resolver). */
export async function resolveMuxSigningSecret(): Promise<string | null> {
  const { values } = await readRaw()
  return values.get("mux.signing_secret") ?? null
}

export function invalidateMuxSettings(): void {
  invalidate("mux:settings-state")
}
