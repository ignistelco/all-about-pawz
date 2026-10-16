import "server-only"
import { pgQueryStrict } from "@/lib/pg"
import { ADMIN_TENANT_ID } from "@/lib/admin-api"

// ---------------------------------------------------------------------------
// The ONE newsletter subscribe writer.
//
// Two public subscribe paths exist (the site forms →
// /api/newsletter/subscribe, and the legacy /api/cms/newsletter POST)
// and both call this — a subscription is a newsletter_subscribers row
// under the master tenant, deduped on (tenant_id, email) by the unique
// index migration 20261079 added. (The repo path previously wrote a
// separate legacy table, public.newsletter, that nothing else reads —
// that store is retired as a write target by this consolidation.)
//
// Confirmation email is NOT this module's job: callers pass the result
// through the alerts pattern (src/lib/notify.ts), which awaits the
// send and records it in email_messages.
// ---------------------------------------------------------------------------

export interface SubscribeResult {
  id: string
  /** True when this call created the row; false when the email was
   *  already subscribed (the upsert refreshed its source). */
  created: boolean
}

export async function subscribeToNewsletter(
  email: string,
  source: string,
): Promise<SubscribeResult> {
  const tenantId = ADMIN_TENANT_ID()
  const rows = await pgQueryStrict<{ id: string; created: boolean }>(
    `insert into newsletter_subscribers (tenant_id, email, source)
     values ($1, $2, $3)
     on conflict (tenant_id, email) do update set source = excluded.source
     returning id, (xmax = 0) as created`,
    [tenantId, email.trim().toLowerCase(), source],
  )
  return { id: rows[0].id, created: rows[0].created }
}
