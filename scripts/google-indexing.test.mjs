// ---------------------------------------------------------------------------
// google-indexing.test.mjs — automated evidence for the Google
// Indexing API consumer, against the PURE decision core the cron
// sweep, the batch client, and the admin surface are built from:
//
//   node --test scripts/google-indexing.test.mjs
//
//   Credentials: the service-account shape parses from the downloaded
//     key-file JSON and from the field pair the platform's creds file
//     carries (PEM with literal \n escapes normalizes to real
//     newlines); absent/garbage credentials parse to null, which is
//     exactly what makes the gate report armed=false and every
//     consumer no-op.
//   JWT: the token-exchange JWT carries iss/scope/aud/iat/exp as the
//     API requires, and its RS256 signature verifies against the
//     account public key.
//   Batching: 250 URLs chunk into API-sized batches of 100/100/50 and
//     the multipart body carries every URL as URL_UPDATED; a mixed
//     batch response parses back into per-URL results with errors.
//   Dedupe: a URL notified inside the 24h freshness window is never
//     reselected; an unchanged product is not re-notified after the
//     window either (the recorded content version decides), while a
//     changed product is; failed URLs wait out their backoff.
//   Quota: selection caps at the run's remaining daily budget, and a
//     429 / quota-403 classifies as a run STOP — the miniature sweep
//     below proves a rate-limited run records what succeeded and
//     never fires the next batch.
// ---------------------------------------------------------------------------

import { test } from "node:test"
import assert from "node:assert/strict"
import { generateKeyPairSync, createVerify } from "node:crypto"

import {
  GOOGLE_INDEXING_SCOPE,
  GOOGLE_TOKEN_URL,
  INDEXING_BATCH_SIZE,
  INDEXING_DAILY_QUOTA,
  INDEXING_FRESHNESS_WINDOW_MS,
  buildBatchBody,
  buildServiceAccountJwt,
  buildServiceAccountJwtParts,
  chunkBatches,
  failureBackoffMs,
  isEligible,
  isSuccessStatus,
  normalizePrivateKey,
  parseBatchResponse,
  parseServiceAccount,
  runDecisionFor,
  selectCandidates,
} from "../src/lib/google-indexing/core.ts"

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
const privatePem = privateKey.export({ type: "pkcs8", format: "pem" })
const publicPem = publicKey.export({ type: "pkcs1", format: "pem" })

const EMAIL = "indexer@example-project.iam.gserviceaccount.com"
const NOW = Date.parse("2026-10-25T12:00:00Z")
const HOUR = 3600_000

// ---------------------------------------------------------------------------
// Service-account parsing — the gate's armed decision
// ---------------------------------------------------------------------------

test("service account parses from the downloaded key-file JSON", () => {
  const sa = parseServiceAccount(
    JSON.stringify({
      type: "service_account",
      project_id: "example-project",
      private_key: privatePem,
      client_email: EMAIL,
    }),
  )
  assert.ok(sa)
  assert.equal(sa.clientEmail, EMAIL)
  assert.equal(sa.projectId, "example-project")
  assert.equal(sa.privateKey, privatePem.trim())
})

test("service account parses from the creds-file field pair, escapes normalized", () => {
  const escaped = privatePem.replace(/\n/g, "\\n")
  const sa = parseServiceAccount({ client_email: EMAIL, private_key: escaped })
  assert.ok(sa)
  assert.equal(sa.privateKey, privatePem.trim())
  assert.ok(!sa.privateKey.includes("\\n"))
})

test("absent or malformed credentials parse to null — the no-op gate", () => {
  assert.equal(parseServiceAccount(undefined), null)
  assert.equal(parseServiceAccount(null), null)
  assert.equal(parseServiceAccount(""), null)
  assert.equal(parseServiceAccount("not json"), null)
  assert.equal(parseServiceAccount(JSON.stringify({ client_email: EMAIL })), null)
  assert.equal(parseServiceAccount(JSON.stringify({ private_key: privatePem })), null)
  assert.equal(
    parseServiceAccount(JSON.stringify({ client_email: EMAIL, private_key: "bogus" })),
    null,
  )
  assert.equal(normalizePrivateKey(""), "")
})

// ---------------------------------------------------------------------------
// JWT shape + signature
// ---------------------------------------------------------------------------

test("JWT carries the token-exchange claims and verifies as RS256", () => {
  const sa = { clientEmail: EMAIL, privateKey: privatePem, projectId: "example-project" }
  const parts = buildServiceAccountJwtParts(sa, NOW)
  assert.equal(parts.header.alg, "RS256")
  assert.equal(parts.header.typ, "JWT")
  assert.equal(parts.claims.iss, EMAIL)
  assert.equal(parts.claims.scope, GOOGLE_INDEXING_SCOPE)
  assert.equal(parts.claims.aud, GOOGLE_TOKEN_URL)
  assert.equal(parts.claims.iat, Math.floor(NOW / 1000))
  assert.equal(parts.claims.exp - parts.claims.iat, 3600)

  const jwt = buildServiceAccountJwt(sa, NOW)
  const [h, c, sig] = jwt.split(".")
  assert.ok(h && c && sig)
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url").toString()), parts.header)
  const verifier = createVerify("RSA-SHA256")
  verifier.update(`${h}.${c}`)
  verifier.end()
  assert.equal(verifier.verify(publicPem, Buffer.from(sig, "base64url")), true)
})

// ---------------------------------------------------------------------------
// Batching + multipart body / response
// ---------------------------------------------------------------------------

test("batches chunk at the API's 100-per-call size", () => {
  const urls = Array.from({ length: 250 }, (_, i) => `https://www.aapawz.com/products/p-${i}`)
  const batches = chunkBatches(urls)
  assert.deepEqual(batches.map((b) => b.length), [100, 100, 50])
  assert.equal(INDEXING_BATCH_SIZE, 100)
  assert.equal(batches.flat().length, 250)
})

test("batch body carries every URL as a URL_UPDATED publish part", () => {
  const urls = ["https://www.aapawz.com/products/a", "https://www.aapawz.com/shop/dog"]
  const body = buildBatchBody(urls, "URL_UPDATED", "BOUNDARY")
  for (const url of urls) {
    assert.ok(body.includes(JSON.stringify({ url, type: "URL_UPDATED" })))
  }
  assert.equal(body.match(/POST \/v3\/urlNotifications:publish/g).length, 2)
  assert.ok(body.endsWith("--BOUNDARY--\r\n"))
})

test("batch response parses into per-URL results with errors extracted", () => {
  const body =
    "--resp\r\n" +
    "Content-Type: application/http\r\nContent-ID: <response-item-0>\r\n\r\n" +
    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n" +
    '{"urlNotificationMetadata":{"url":"https://www.aapawz.com/products/a"}}\r\n' +
    "--resp\r\n" +
    "Content-Type: application/http\r\nContent-ID: <response-item-1>\r\n\r\n" +
    "HTTP/1.1 403 Forbidden\r\nContent-Type: application/json\r\n\r\n" +
    '{"error":{"code":403,"message":"Quota exceeded","status":"RESOURCE_EXHAUSTED"}}\r\n' +
    "--resp--\r\n"
  const parts = parseBatchResponse(body, "resp")
  assert.equal(parts.length, 2)
  assert.deepEqual(parts[0], { index: 0, status: 200, error: null })
  assert.equal(parts[1].index, 1)
  assert.equal(parts[1].status, 403)
  assert.match(parts[1].error, /Quota exceeded/)
})

// ---------------------------------------------------------------------------
// Dedupe window, change detection, failure backoff
// ---------------------------------------------------------------------------

const product = (url, lastModifiedMs) => ({ url, pageType: "product", lastModifiedMs })
const category = (url) => ({ url, pageType: "category", lastModifiedMs: null })

test("freshness window suppresses resubmission; a changed product re-enters after it", () => {
  const url = "https://www.aapawz.com/products/chew-toy"
  const state = {
    url,
    lastSuccessAtMs: NOW - 1 * HOUR,
    contentModifiedAtMs: NOW - 2 * HOUR,
    attempts: 0,
    lastAttemptAtMs: NOW - 1 * HOUR,
    lastStatus: "submitted",
  }
  // Inside the window: even a changed product waits.
  assert.equal(isEligible(product(url, NOW), state, NOW), false)

  const stale = { ...state, lastSuccessAtMs: NOW - INDEXING_FRESHNESS_WINDOW_MS - HOUR }
  // After the window, unchanged version → still not eligible.
  assert.equal(isEligible(product(url, NOW - 2 * HOUR), stale, NOW), false)
  // After the window, newer version → eligible again.
  assert.equal(isEligible(product(url, NOW - 30 * 60_000), stale, NOW), true)
  // A category has no truthful lastmod: after the window it may refresh.
  assert.equal(isEligible(category(url), stale, NOW), true)
  // Never submitted → eligible.
  assert.equal(isEligible(product(url, NOW), undefined, NOW), true)
})

test("failed URLs wait out exponential backoff, capped at 24h", () => {
  assert.equal(failureBackoffMs(1), 1 * HOUR)
  assert.equal(failureBackoffMs(2), 2 * HOUR)
  assert.equal(failureBackoffMs(3), 4 * HOUR)
  assert.equal(failureBackoffMs(20), 24 * HOUR)
  const url = "https://www.aapawz.com/products/x"
  const failed = {
    url,
    lastSuccessAtMs: null,
    contentModifiedAtMs: null,
    attempts: 2,
    lastAttemptAtMs: NOW - 90 * 60_000, // 1.5h ago; backoff is 2h
    lastStatus: "failed",
  }
  assert.equal(isEligible(product(url, NOW), failed, NOW), false)
  assert.equal(
    isEligible(product(url, NOW), { ...failed, lastAttemptAtMs: NOW - 3 * HOUR }, NOW),
    true,
  )
})

test("selection orders new products first and caps at the remaining budget", () => {
  const entries = [
    category("https://www.aapawz.com/shop/dog/dog-food"),
    product("https://www.aapawz.com/products/old-new", NOW - 5 * HOUR),
    product("https://www.aapawz.com/products/newest", NOW - 1 * HOUR),
    { url: "https://www.aapawz.com/docs/legal/privacy", pageType: "policy", lastModifiedMs: NOW },
    product("https://www.aapawz.com/products/newest", NOW - 1 * HOUR), // duplicate input
  ]
  const picked = selectCandidates(entries, new Map(), NOW, 2)
  assert.deepEqual(
    picked.map((p) => p.url),
    ["https://www.aapawz.com/products/newest", "https://www.aapawz.com/products/old-new"],
  )
  // Non-indexable page types never enter, whatever the budget.
  const all = selectCandidates(entries, new Map(), NOW, 99)
  assert.ok(!all.some((p) => p.pageType === "policy"))
  // Zero remaining budget → no candidates (the run no-ops).
  assert.deepEqual(selectCandidates(entries, new Map(), NOW, 0), [])
  assert.equal(INDEXING_DAILY_QUOTA, 200)
})

// ---------------------------------------------------------------------------
// Run-level stop rules + a miniature sweep under a 429
// ---------------------------------------------------------------------------

test("429 and quota-403 stop the run; success continues", () => {
  assert.deepEqual(runDecisionFor(200), { action: "continue" })
  assert.deepEqual(runDecisionFor(429), { action: "stop", reason: "rate_limited" })
  assert.deepEqual(runDecisionFor(403, '{"error":{"status":"RESOURCE_EXHAUSTED"}}'), {
    action: "stop",
    reason: "quota_exhausted",
  })
  assert.deepEqual(runDecisionFor(401), { action: "stop", reason: "unauthorized" })
  assert.equal(isSuccessStatus(200), true)
  assert.equal(isSuccessStatus(429), false)
})

test("miniature sweep: a 429 on batch 2 records batch 1 and never fires batch 3", () => {
  const urls = Array.from({ length: 250 }, (_, i) => `https://www.aapawz.com/products/p-${i}`)
  const entries = urls.map((url) => product(url, NOW - HOUR))
  const candidates = selectCandidates(entries, new Map(), NOW, INDEXING_DAILY_QUOTA + 50)
  assert.equal(candidates.length, 250) // budget here exceeds the daily cap on purpose

  const recorded = []
  let calls = 0
  let stoppedReason = null
  for (const batch of chunkBatches(candidates.map((c) => c.url))) {
    calls += 1
    // Fake provider: batch 1 succeeds, batch 2 answers 429.
    const status = calls === 2 ? 429 : 200
    const decision = runDecisionFor(status)
    for (const url of batch) {
      recorded.push({ url, ok: isSuccessStatus(status), status })
    }
    if (decision.action === "stop") {
      stoppedReason = decision.reason
      break
    }
  }
  assert.equal(calls, 2) // batch 3 was never fired
  assert.equal(stoppedReason, "rate_limited")
  assert.equal(recorded.filter((r) => r.ok).length, 100) // batch 1's successes stand
  assert.equal(recorded.filter((r) => !r.ok).length, 100) // batch 2 recorded as failed, not dropped
})
