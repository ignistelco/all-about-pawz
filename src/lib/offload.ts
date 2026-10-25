// ---------------------------------------------------------------------------
// offload — move non-critical request work OUT of the response path.
//
// THE PROBLEM THIS SOLVES (audit root cause ③, "everything awaits"):
// Vercel serverless functions freeze the moment the response is flushed.
// Any promise still in flight at that moment — a Resend API call, an AI
// completion, a notification write — is cancelled SILENTLY. That is why
// every email send in this codebase was historically `await`ed inside the
// request: awaiting kept the lambda alive, at the cost of adding the
// provider's full round trip (200-800ms, multi-second under provider
// degradation) to the customer's response time.
//
// THE FIX: `waitUntil` (from @vercel/functions) tells the platform "keep
// this invocation alive until this promise settles, but flush the response
// NOW". The customer's page/route answers immediately; the email/AI/write
// completes in the invocation's extended lifetime; failures are logged,
// never unhandled.
//
// CONTRACT:
//   offload(promise, label) — returns void immediately. The caller must
//   not need the promise's VALUE or its error. If the caller branches on
//   the result (e.g. reports success to the user), keep awaiting; only
//   offload genuinely fire-and-forget work.
//
// MIGRATION PATTERN for the remaining awaited sendEmail/AI call sites
// (convert when touching each file — result-unused sites only):
//     await sendEmail({...})            →  offload(sendEmail({...}), "label")
// ---------------------------------------------------------------------------
import { waitUntil } from "@vercel/functions"

export function offload<T>(work: Promise<T>, label: string): void {
  // Swallow everything: an offloaded task's failure is logged, never an
  // unhandled rejection, never a 500.
  const guarded = work.catch((e: unknown) => {
    console.error(
      `[offload] ${label} failed:`,
      e instanceof Error ? e.message : e,
    )
  })
  try {
    waitUntil(guarded)
  } catch {
    // waitUntil is unavailable outside Vercel (unit tests, scripts) —
    // fire-and-forget keeps the same semantics for a long-lived process.
    void guarded
  }
}
