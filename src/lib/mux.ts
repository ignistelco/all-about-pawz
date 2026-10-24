// NOTE: no `import "server-only"` here on purpose — scripts/
// verify-mux-signing-key.ts imports this module standalone to audit
// the env's key material, and server-only would bar it. The module
// reads env + node:crypto only and is imported exclusively by server
// routes and server libs.
import {
  createPrivateKey,
  createSign,
  createHmac,
  timingSafeEqual,
  type KeyObject,
} from "node:crypto"

// ============================================================================
// lib/mux.ts — Mux video infrastructure (owner-configured 2026-10-16:
// MUX_* env in Vercel). Mux is the RECORDING / PLAYBACK layer beside the
// admin-configured live-room plug (Zoom / Google Meet in
// lib/telemedicine/video.ts):
//
//   · Telemedicine — when Zoom reports recording.completed, the event
//     handler ingests the recording into Mux AT EVENT TIME (the Zoom
//     download URL is a bearer credential: it transits memory into the
//     Mux create call and is never stored — see video-events.ts), and
//     clinical.consult_recordings carries the resulting asset.
//   · Learning — lesson videos upload straight to Mux (direct upload),
//     lms.mux_video_assets carries the asset, and learners play back
//     with signed URLs (playback policy "signed").
//
// No Mux SDK dependency: the REST surface used here is four calls, and
// the signed-token mint is a standard RS256 JWT. Credentials come from
// env ONLY (MUX_TOKEN_ID / MUX_TOKEN_SECRET / MUX_WEBHOOK_SECRET /
// MUX_SIGNING_KEY_ID / MUX_SIGNING_KEY_PRIVATE_KEY) — never from the DB,
// never logged, never returned by any function in this module.
//
// SIGNING KEY — VERIFY BEFORE YOU TRUST: the value stored in Vercel at
// configuration time (2026-10-16) does NOT decode to a complete RSA
// private key (base64 length ≡ 1 mod 4; a PEM header decodes for ~862
// bytes, then garbage; no END line; openssl rejects it).
// playbackKeyStatus() below re-derives that verdict from whatever env
// the process actually runs with, and every signing path refuses with
// MuxSigningKeyError rather than minting garbage. The owner must
// re-paste the key in Vercel; until then signed playback is honestly
// unavailable while uploads/ingest (API-token auth) work.
// ============================================================================

const MUX_API = "https://api.mux.com/video/v1"

export interface MuxConfig {
  tokenId: string | null
  tokenSecret: string | null
  webhookSecret: string | null
  signingKeyId: string | null
  signingKeyPrivateKey: string | null
  /** API-token legs (upload / ingest / status reads) can run. */
  apiConfigured: boolean
  /** Webhook deliveries can be verified. */
  webhookConfigured: boolean
}

export function muxConfig(): MuxConfig {
  const tokenId = process.env.MUX_TOKEN_ID || null
  const tokenSecret = process.env.MUX_TOKEN_SECRET || null
  const webhookSecret = process.env.MUX_WEBHOOK_SECRET || null
  const signingKeyId = process.env.MUX_SIGNING_KEY_ID || null
  const signingKeyPrivateKey = process.env.MUX_SIGNING_KEY_PRIVATE_KEY || null
  return {
    tokenId,
    tokenSecret,
    webhookSecret,
    signingKeyId,
    signingKeyPrivateKey,
    apiConfigured: Boolean(tokenId && tokenSecret),
    webhookConfigured: Boolean(webhookSecret),
  }
}

// ---------------------------------------------------------------------------
// Playback signing key — parse status + the signing path.
// ---------------------------------------------------------------------------

export type PlaybackKeyStatus =
  | { ok: true; bits: number }
  | { ok: false; reason: string }

let cachedKey: { raw: string; key: KeyObject } | null = null

function loadSigningKey(): { key: KeyObject } | { error: string } {
  const cfg = muxConfig()
  if (!cfg.signingKeyId || !cfg.signingKeyPrivateKey) {
    return { error: "not_configured" }
  }
  const raw = cfg.signingKeyPrivateKey
  if (cachedKey && cachedKey.raw === raw) return { key: cachedKey.key }
  // Mux delivers the key as base64 of the PEM. A PEM pasted raw (with
  // headers / newlines, possibly \n-escaped) is also accepted. Anything
  // else is attempted as base64-of-PEM, then rejected honestly.
  const trimmed = raw.trim()
  const candidates: string[] = []
  if (trimmed.includes("BEGIN")) {
    candidates.push(trimmed.replace(/\\n/g, "\n"))
  } else {
    try {
      candidates.push(Buffer.from(trimmed, "base64").toString("utf8"))
    } catch {
      /* fall through to the error */
    }
    candidates.push(trimmed)
  }
  for (const pem of candidates) {
    try {
      const key = createPrivateKey(pem)
      if (key.asymmetricKeyType === "rsa") {
        cachedKey = { raw, key }
        return { key }
      }
    } catch {
      /* try the next candidate */
    }
  }
  return { error: "unparseable" }
}

/** Whether the stored signing key can actually mint tokens — derived
 *  from the live env on every call (cheap: parse is cached per value). */
export function playbackKeyStatus(): PlaybackKeyStatus {
  const loaded = loadSigningKey()
  if ("error" in loaded) return { ok: false, reason: loaded.error }
  const details = loaded.key.asymmetricKeyDetails
  return { ok: true, bits: details?.modulusLength ?? 0 }
}

export class MuxSigningKeyError extends Error {
  constructor(reason: string) {
    super(`Mux signing key cannot mint playback tokens (${reason}).`)
    this.name = "MuxSigningKeyError"
  }
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "")
}

/**
 * Mint a signed playback JWT for one playback id (audience "v" —
 * video; "t" thumbnails, "s" storyboards). Refuses with
 * MuxSigningKeyError when the stored key cannot sign — callers surface
 * an honest unavailable state, never a dead URL.
 */
export function signMuxToken(
  playbackId: string,
  opts: { audience?: "v" | "t" | "s"; expiresInSeconds?: number } = {},
): string {
  const cfg = muxConfig()
  const loaded = loadSigningKey()
  if ("error" in loaded) throw new MuxSigningKeyError(loaded.error)
  const exp =
    Math.floor(Date.now() / 1000) + (opts.expiresInSeconds ?? 60 * 60)
  const header = { alg: "RS256", kid: cfg.signingKeyId, typ: "JWT" }
  const payload = {
    sub: playbackId,
    aud: opts.audience ?? "v",
    exp,
  }
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`
  const signer = createSign("RSA-SHA256")
  signer.update(signingInput)
  const signature = signer.sign(loaded.key)
  return `${signingInput}.${base64url(signature)}`
}

/** The stream URL for a signed-policy playback id (token attached). */
export function signedPlaybackUrl(
  playbackId: string,
  opts: { expiresInSeconds?: number } = {},
): string {
  const token = signMuxToken(playbackId, opts)
  return `https://stream.mux.com/${playbackId}.m3u8?token=${token}`
}

// ---------------------------------------------------------------------------
// Webhook verification — mux-signature: t=<unix>,v1=<hex hmac-sha256 of
// "{t}.{rawBody}" with the webhook secret>. 5-minute tolerance.
// ---------------------------------------------------------------------------

export function verifyMuxWebhook(
  rawBody: string,
  signatureHeader: string | null,
): boolean {
  const cfg = muxConfig()
  if (!cfg.webhookConfigured || !signatureHeader) return false
  let t: string | null = null
  let v1: string | null = null
  for (const part of signatureHeader.split(",")) {
    const [k, v] = part.split("=", 2)
    if (k?.trim() === "t") t = v?.trim() ?? null
    if (k?.trim() === "v1") v1 = v?.trim() ?? null
  }
  if (!t || !v1) return false
  const ts = Number(t)
  if (!Number.isFinite(ts)) return false
  if (Math.abs(Date.now() / 1000 - ts) > 60 * 5) return false
  const expected = createHmac("sha256", cfg.webhookSecret as string)
    .update(`${t}.${rawBody}`)
    .digest("hex")
  const a = Buffer.from(expected)
  const b = Buffer.from(v1)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

// ---------------------------------------------------------------------------
// REST legs (API-token auth). Every failure throws MuxApiError with the
// HTTP status — callers decide fail-soft vs surface.
// ---------------------------------------------------------------------------

export class MuxApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = "MuxApiError"
    this.status = status
  }
}

async function muxFetch<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const cfg = muxConfig()
  if (!cfg.apiConfigured) {
    throw new MuxApiError(0, "Mux API credentials are not configured.")
  }
  const auth = Buffer.from(`${cfg.tokenId}:${cfg.tokenSecret}`).toString("base64")
  const res = await fetch(`${MUX_API}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  })
  const data = (await res.json().catch(() => null)) as { data?: T } | null
  if (!res.ok) {
    throw new MuxApiError(res.status, `Mux API ${path} answered ${res.status}.`)
  }
  return (data?.data ?? data) as T
}

export interface MuxPlaybackId {
  id: string
  policy: string
}

export interface MuxAsset {
  id: string
  status: string
  duration?: number
  playback_ids?: MuxPlaybackId[]
  passthrough?: string
}

export interface MuxUpload {
  id: string
  url: string
  status: string
  asset_id?: string
}

/** Create an asset by ingesting a remote file URL (the consult
 *  recording path — the URL is used transiently, never stored). */
export async function createMuxAssetFromUrl(input: {
  url: string
  passthrough: string
}): Promise<MuxAsset> {
  return muxFetch<MuxAsset>("/assets", {
    method: "POST",
    body: {
      input: [{ url: input.url }],
      // Mux's field is playback_policies (plural); the singular form
      // is rejected with HTTP 400 (same bug as the live-stream
      // descriptor had).
      playback_policies: ["signed"],
      passthrough: input.passthrough,
      mp4_support: "standard",
    },
  })
}

/** Create a direct upload for a browser-side lesson-video upload. The
 *  passthrough carries the lms.mux_video_assets row id the webhook
 *  resolves against. */
export async function createMuxDirectUpload(input: {
  corsOrigin: string
  passthrough: string
  /** Defaults to "signed" (the LMS behaviour). Public shop videos
   *  pass "public" — they play on the public storefront. */
  playbackPolicy?: "signed" | "public"
}): Promise<MuxUpload> {
  return muxFetch<MuxUpload>("/uploads", {
    method: "POST",
    body: {
      cors_origin: input.corsOrigin,
      new_asset_settings: {
        playback_policies: [input.playbackPolicy ?? "signed"],
        passthrough: input.passthrough,
        mp4_support: "standard",
      },
    },
  })
}

export async function getMuxAsset(assetId: string): Promise<MuxAsset> {
  return muxFetch<MuxAsset>(`/assets/${encodeURIComponent(assetId)}`)
}
