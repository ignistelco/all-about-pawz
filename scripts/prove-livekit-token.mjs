// Proof (no LiveKit server needed): mint tokens through the REAL
// src/lib/livekit.ts module with a test key/secret, then decode and
// HMAC-verify the JWT server-side and assert the claims: issuer =
// api key, subject = identity, video grant room = the live stream id,
// publisher can publish + subscribe, viewer subscribes only.
// Run: node scripts/prove-livekit-token.mjs  (uses jiti, already in
// node_modules, to load the TS module as-is).
import { createJiti } from "jiti"
import { createHmac, timingSafeEqual } from "crypto"

process.env.LIVEKIT_URL = "https://test-livekit.example.com"
process.env.LIVEKIT_API_KEY = "APtestkey123"
process.env.LIVEKIT_API_SECRET = "test-secret-that-is-long-enough-for-hs256"

const jiti = createJiti(import.meta.url)
const { mintLiveKitToken, liveKitRoomName } = await jiti.import("../src/lib/livekit.ts")

const b64url = (s) =>
  Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")

function verify(token, { apiKey, apiSecret, identity, room, canPublish }) {
  const [h, p, sig] = token.split(".")
  if (!h || !p || !sig) throw new Error("token is not 3-part JWT")
  const header = JSON.parse(b64url(h))
  const claims = JSON.parse(b64url(p))
  if (header.alg !== "HS256") throw new Error(`unexpected alg ${header.alg}`)
  const expected = createHmac("sha256", apiSecret)
    .update(`${h}.${p}`)
    .digest("base64url")
  if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    throw new Error("HMAC signature verification FAILED")
  }
  if (claims.iss !== apiKey) throw new Error(`iss mismatch: ${claims.iss}`)
  if (claims.sub !== identity) throw new Error(`sub mismatch: ${claims.sub}`)
  const video = claims.video ?? {}
  if (video.room !== room) throw new Error(`video.room mismatch: ${video.room}`)
  if (video.roomJoin !== true) throw new Error("roomJoin not granted")
  if (video.canPublish !== canPublish) throw new Error(`canPublish mismatch: ${video.canPublish}`)
  if (video.canSubscribe !== true) throw new Error("canSubscribe not granted")
  if (typeof claims.exp !== "number" || claims.exp * 1000 <= Date.now()) {
    throw new Error("exp missing or already expired")
  }
  return claims
}

const liveId = "123e4567-e89b-12d3-a456-426614174000"
if (liveKitRoomName(liveId) !== liveId) throw new Error("room name is not the live stream id")

const pub = await mintLiveKitToken(liveId, "seller-abc", "publisher")
if (pub.room !== liveId || pub.url !== "https://test-livekit.example.com") {
  throw new Error("publisher mint returned wrong room/url")
}
verify(pub.token, {
  apiKey: "APtestkey123",
  apiSecret: "test-secret-that-is-long-enough-for-hs256",
  identity: "seller-abc",
  room: liveId,
  canPublish: true,
})

const view = await mintLiveKitToken(liveId, "viewer-xyz", "viewer")
verify(view.token, {
  apiKey: "APtestkey123",
  apiSecret: "test-secret-that-is-long-enough-for-hs256",
  identity: "viewer-xyz",
  room: liveId,
  canPublish: false,
})

console.log("LIVEKIT TOKEN PROOF: PASS")
console.log(`  room = live stream id: ${liveId}`)
console.log("  publisher: signature valid, roomJoin, canPublish=true, canSubscribe=true")
console.log("  viewer:    signature valid, roomJoin, canPublish=false, canSubscribe=true")
console.log("  (No LiveKit server was contacted; a reachable server URL is still the one env config left.)")
