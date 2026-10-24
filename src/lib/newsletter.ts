import "server-only"
import { randomUUID } from "crypto"
import { pgQueryStrict } from "@/lib/pg"
import { ADMIN_TENANT_ID } from "@/lib/admin-api"

// ---------------------------------------------------------------------------
// The ONE newsletter subscribe writer — double opt-in (owner directive
// 2026-10-24: every signup fires a "confirm your newsletter
// subscription" email).
//
// Two public subscribe paths exist (the site forms →
// /api/newsletter/subscribe, and the legacy /api/cms/newsletter POST)
// and both call this — a subscription is a newsletter_subscribers row
// under the master tenant, deduped on (tenant_id, email) by the unique
// index migration 20261079 added.
//
// The confirmation STATE lives here: a signup lands confirmed=false
// with a fresh confirm_token (migration 20261172); the callers email
// the token's link through the alerts pattern (src/lib/notify.ts),
// and GET /api/newsletter/confirm flips the row when the link is
// clicked. Re-signing up while unconfirmed ROTATES the token (the
// old link dies, the newest email is the live one); re-signing up
// once confirmed returns confirmed=true with no token — the caller
// sends nothing.
// ---------------------------------------------------------------------------

export interface SubscribeResult {
  id: string
  /** True when this call created the row; false when the email was
   *  already on file (the upsert refreshed its source). */
  created: boolean
  /** The row's confirmation state AFTER this call. */
  confirmed: boolean
  /** The live confirmation token when one is outstanding (the row is
   *  unconfirmed); null once confirmed. Callers build the emailed
   *  link from it and must never log or return it. */
  confirmToken: string | null
}

export async function subscribeToNewsletter(
  email: string,
  source: string,
): Promise<SubscribeResult> {
  const tenantId = ADMIN_TENANT_ID()
  const token = `${randomUUID()}${randomUUID()}`.replace(/-/g, "")
  const rows = await pgQueryStrict<{
    id: string
    created: boolean
    confirmed: boolean
    confirm_token: string | null
  }>(
    `insert into newsletter_subscribers (tenant_id, email, source, confirm_token)
     values ($1, $2, $3, $4)
     on conflict (tenant_id, email) do update set
       source = excluded.source,
       confirm_token = case
         when newsletter_subscribers.confirmed then null
         else excluded.confirm_token
       end
     returning id, (xmax = 0) as created, confirmed, confirm_token`,
    [tenantId, email.trim().toLowerCase(), source, token],
  )
  const r = rows[0]
  return {
    id: r.id,
    created: r.created,
    confirmed: r.confirmed,
    confirmToken: r.confirmed ? null : r.confirm_token,
  }
}
