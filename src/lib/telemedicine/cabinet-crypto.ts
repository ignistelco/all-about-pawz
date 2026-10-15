import "server-only"
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto"

// ============================================================================
// cabinet-crypto.ts — the telemedicine FILE CABINET's cryptographic
// primitives, built on node:crypto only (census, 2026-10-14: the codebase
// carries NO otplib / speakeasy / bcrypt dependency — its established
// tools are node:crypto's createHmac + timingSafeEqual, see pawz-auth.ts
// and telemedicine/video-events.ts; the cabinet PIN hash itself reuses
// enterprise/register-pin.ts's scrypt helpers verbatim).
//
//   · TOTP per RFC 6238 (HMAC-SHA1, 30-second step, 6 digits) with
//     base32 secrets per RFC 4648 — the authenticator Sunny ruled in
//     (2026-10-14 ~19:14 CDT) for the cabinet's high-risk acts.
//   · Unlock tokens: 32 random bytes, base64url; only their SHA-256
//     hash is ever stored (a database read never yields a live token).
//
// NOTHING in this module logs, and no caller may place a secret, a code,
// a PIN, or a hash into an audit payload or a response (the cabinet
// lib's hard gate).
// ============================================================================

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

export function base32Encode(buf: Buffer): string {
  let bits = 0
  let value = 0
  let out = ""
  for (const byte of buf) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31]
  return out
}

export function base32Decode(input: string): Buffer | null {
  const clean = input.replace(/[\s=-]+/g, "").toUpperCase()
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch)
    if (idx < 0) return null
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

/** A fresh TOTP secret: 20 random bytes, base32 (32 chars). */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20))
}

const TOTP_STEP_SECONDS = 30
const TOTP_DIGITS = 6

function hotp(secret: Buffer, counter: number): string {
  const msg = Buffer.alloc(8)
  msg.writeBigUInt64BE(BigInt(counter))
  const digest = createHmac("sha1", secret).update(msg).digest()
  const offset = digest[digest.length - 1] & 0x0f
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff)
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0")
}

/** The TOTP code for a base32 secret at a moment (exported for proofs). */
export function totpCodeAt(secretBase32: string, atMs: number): string | null {
  const secret = base32Decode(secretBase32)
  if (!secret || secret.length === 0) return null
  return hotp(secret, Math.floor(atMs / 1000 / TOTP_STEP_SECONDS))
}

export interface TotpVerdict {
  ok: boolean
  /** The matched counter (step) when ok — the caller persists it as the
   *  replay guard (a step at or below the last accepted step refuses). */
  step: number | null
}

/**
 * Verify a presented code against a base32 secret: the current step ±1
 * (clock drift), constant-time per candidate, and never a step at or
 * below `lastAcceptedStep` (replay of an already-accepted code refuses).
 */
export function verifyTotp(
  secretBase32: string,
  code: string,
  opts: { atMs?: number; lastAcceptedStep?: number | null } = {},
): TotpVerdict {
  const presented = String(code || "").replace(/\s+/g, "")
  if (!/^[0-9]{6}$/.test(presented)) return { ok: false, step: null }
  const secret = base32Decode(secretBase32)
  if (!secret || secret.length === 0) return { ok: false, step: null }
  const atMs = opts.atMs ?? Date.now()
  const current = Math.floor(atMs / 1000 / TOTP_STEP_SECONDS)
  const presentedBuf = Buffer.from(presented)
  for (const step of [current - 1, current, current + 1]) {
    if (step < 0) continue
    if (opts.lastAcceptedStep != null && step <= opts.lastAcceptedStep) continue
    const expected = Buffer.from(hotp(secret, step))
    if (
      expected.length === presentedBuf.length &&
      timingSafeEqual(expected, presentedBuf)
    ) {
      return { ok: true, step }
    }
  }
  return { ok: false, step: null }
}

/** The enrollment URI an authenticator app scans (shown exactly once). */
export function otpauthUri(secretBase32: string, accountLabel: string): string {
  const issuer = "All About Pawz Telemedicine"
  const label = encodeURIComponent(`${issuer}:${accountLabel}`)
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  })
  return `otpauth://totp/${label}?${params.toString()}`
}

// ---------------------------------------------------------------------------
// Unlock tokens.
// ---------------------------------------------------------------------------

export function newUnlockToken(): string {
  return randomBytes(32).toString("base64url")
}

export function hashUnlockToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}
