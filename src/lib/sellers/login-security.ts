// ---------------------------------------------------------------------------
// sellers/login-security.ts — the seller new-login security notice.
//
// Standard platform communication that simply did not exist here: a
// seller whose account was signed in from a new place was told nothing,
// anywhere. The three session-issuing auth routes (password login,
// Google callback, email link) call recordSellerLogin AFTER the
// session cookie is issued, for seller-scope resolutions only:
//
//   - The seller is resolved the house way — the public.sellers row
//     whose email matches under the active tenant. (Team members sign
//     in under their own email, which names no sellers row; the store
//     owner's logins are the account's security surface.)
//   - Every login appends one seller_login_activity row (migration
//     20261141) carrying the IP + user-agent.
//   - First-ever recorded login: silent (there is no baseline to
//     differ from). Same context as the previous login: recorded, no
//     alert. Changed IP or user-agent: a `security` notification via
//     notifySeller — which ignores preference toggles by design, so
//     the alert always lands in-portal + email.
//
// Everything is failure-isolated: this module never throws and never
// touches session behavior — a recording or notification failure
// cannot break a sign-in that already succeeded.
// ---------------------------------------------------------------------------

import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { notifySeller } from "./notify"

export async function recordSellerLogin(args: {
  email: string
  ipAddress?: string | null
  userAgent?: string | null
}): Promise<void> {
  try {
    const tenant = TENANT_ID()
    const ip = args.ipAddress ?? null
    const ua = args.userAgent ?? null
    await withPg(async (c) => {
      const found = await c.query(
        `SELECT id::text AS id FROM public.sellers
          WHERE tenant_id = $1 AND LOWER(email) = LOWER($2)
          LIMIT 1`,
        [tenant, args.email],
      )
      const sellerId = found.rows[0]?.id as string | undefined
      if (!sellerId) return

      const prev = await c.query(
        `SELECT ip_address, user_agent FROM public.seller_login_activity
          WHERE tenant_id = $1 AND seller_id = $2::uuid
          ORDER BY created_at DESC
          LIMIT 1`,
        [tenant, sellerId],
      )
      await c.query(
        `INSERT INTO public.seller_login_activity
           (tenant_id, seller_id, ip_address, user_agent)
         VALUES ($1, $2::uuid, $3, $4)`,
        [tenant, sellerId, ip, ua],
      )

      const last = prev.rows[0] as
        | { ip_address: string | null; user_agent: string | null }
        | undefined
      if (!last) return // first-ever login: record silently, no alert
      const changed =
        (last.ip_address ?? null) !== ip || (last.user_agent ?? null) !== ua
      if (!changed) return

      await notifySeller(
        {
          tenantId: tenant,
          sellerId,
          event: "security",
          type: "security_new_login",
          title: "New sign-in to your seller account",
          body:
            `Your seller account was just signed in from a new location or device ` +
            `(${ip || "unknown IP"} · ${ua || "unknown device"}). ` +
            `If this wasn't you, change your password and contact support right away.`,
          link: "/seller/account/security",
        },
        c,
      )
    })
  } catch (e) {
    console.error(
      "[login-security] recording failed:",
      e instanceof Error ? e.message : e,
    )
  }
}
