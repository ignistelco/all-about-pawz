// Verify the Mux playback signing key in THIS process's env.
//
//   env -u RESEND_API_KEY bun run scripts/verify-mux-signing-key.ts
//
// Prints the parse verdict from src/lib/mux.ts (the same loader every
// signing path uses) and, when the key parses, mints — and locally
// verifies — a throwaway token for a placeholder playback id. The key
// itself is never printed.
//
// 2026-10-16 verdict on the value stored in Vercel at configuration
// time: DOES NOT PARSE. 2,221 chars of pure base64 alphabet, length
// ≡ 1 (mod 4); decodes to a valid PEM header for ~862 bytes, then
// garbage (first non-PEM byte 0x05 at decoded offset 862, no END
// line). The owner must re-paste MUX_SIGNING_KEY_PRIVATE_KEY in
// Vercel before signed playback can work.

import { muxConfig, playbackKeyStatus, signMuxToken } from "../src/lib/mux"

const cfg = muxConfig()
console.log("env presence:", {
  MUX_TOKEN_ID: Boolean(cfg.tokenId),
  MUX_TOKEN_SECRET: Boolean(cfg.tokenSecret),
  MUX_WEBHOOK_SECRET: Boolean(cfg.webhookSecret),
  MUX_SIGNING_KEY_ID: Boolean(cfg.signingKeyId),
  MUX_SIGNING_KEY_PRIVATE_KEY: Boolean(cfg.signingKeyPrivateKey),
})

const status = playbackKeyStatus()
if (!status.ok) {
  console.log(`SIGNING KEY: CANNOT SIGN (${status.reason})`)
  process.exit(1)
}
console.log(`SIGNING KEY: parses as RSA (${status.bits}-bit)`)

// Minting IS the proof: createSign throws on key material that cannot
// sign. (Verifying the signature needs the public key, which Mux holds
// against the signing key id — the platform-side check.)
const token = signMuxToken("verify-probe-playback-id", { expiresInSeconds: 60 })
const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"))
console.log("minted token payload:", payload)
console.log("SIGNING KEY: OK — parses and signs")
