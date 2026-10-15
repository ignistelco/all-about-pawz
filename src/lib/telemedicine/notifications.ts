import type pg from "pg"

// ============================================================================
// Telemedicine §20.1 NOTIFICATIONS CENTER — the telemed parties' read
// face over the notification stores that EXIST, and the named gap where
// no store exists.
//
// The tree (§20, verbatim): "20.1 Notifications center (email / SMS /
// push) ⚡ M14 P1". The data graph's K3 contract names a `notifications`
// store — "All portals · Each sees own" (admin-data-graph.md, K3 row).
//
// CENSUS (firsthand, 2026-10-14 — foreground catalog reads + code reads
// on this lineage; every claim below was read, not delivered):
//
// * NO table named `notifications` exists in any schema (all-schema
//   information_schema sweep). The K3 contract is carried by
//   per-audience stores: customer_notifications (pet owners),
//   employee_notifications, seller_notifications, support_notifications.
//   NONE of them is a telemedicine store.
// * customer_notifications (the pet owner's inbox): its ONLY constraint
//   is the primary key (pg_constraint, read firsthand) — no CHECK, no
//   FK. Columns: id (text), tenant_id, "customerId", type, title, body,
//   link, "relatedId", "readAt", "createdAt" (camelCase legacy shape).
//   "customerId" is the SHOP customers.id — proven against the store's
//   one live row, whose customerId resolves in public.customers and
//   NOT in public.crm_customers. Writer: recordCustomerNotification in
//   src/lib/customer-notifications.ts, hooked centrally inside
//   sendEmail() for the templates in its TEMPLATE_META map. Reader: the
//   customer portal bell, GET /api/customer/notifications.
//   TEMPLATE_META holds NO telemed template — its families serve the
//   salon + shop (appointment / invoice / order / subscription /
//   account / learning / message) — so NO telemed event (booking, Rx
//   transmitted/fulfilled, referral update, claim decision,
//   credentialing decision) writes an owner notification today. The
//   store's one live row is a grooming appointment notice (2026-10-09).
// * Vets and the partner pharmacy have NO notification store, reader,
//   or writer anywhere: no table (the all-schema notification sweep
//   returns only the stores above plus the LMS's own stack), and no
//   code references one. employee_notifications exists with ZERO code
//   references and is a staff store, not a telemed one. That gap is
//   SUNNY'S SCHEMA CALL — this module does not invent a store; the
//   route answers vet/pharmacy callers with storeExists: false.
// * Channels beyond the in-app inbox: email runs through sendEmail
//   (Resend) — the one telemed email today is the §19 record-packet
//   share (src/app/api/customer/telemedicine/records/share). SMS is
//   the support desk's Twilio leg (code-complete, never provisioned).
//   Push has NO infrastructure anywhere (no web-push dependency, no
//   subscription store, no code references). A telemed "center"
//   spanning email / SMS / push does not exist to wire.
//
// WHAT THIS MODULE IS: the owner's telemed-scoped READ face over
// customer_notifications — the rows tied to the owner's own
// consultation sessions ("relatedId" = a consultation_sessions.id,
// the store's own deep-link convention), newest first, tenant +
// identity predicates in SQL. It returns [] today, honestly: no
// telemed writer exists yet. The day a writer lands (seams below),
// its rows surface here and in the customer's bell alike.
//
// THE WRITER SEAMS (named, deliberately NOT retrofitted into the
// producing modules by this census build — each lands as its own
// module's follow-on, writing through the store's own writer idiom
// with "relatedId" = the consultation session id):
//   consult booked / confirmed (§19 + §2 faces)      → owner
//   prescription transmitted / fulfilled (§16)       → owner
//   referral sent / accepted / completed (§5)        → owner
//   insurance claim decided (§7.1)                   → owner
//   credentialing decided (§1)                       → vet (BLOCKED: no store)
//   payout issued (§17, money)                       → vet/pharmacy (no store)
//
// AUDIT: none. This is the owner's own lightweight self-index — the
// class audit.ts's THE LINE expressly does not log.
// ============================================================================

export interface TelemedNotification {
  id: string
  type: string
  title: string
  body: string | null
  link: string | null
  relatedId: string | null
  readAt: string | null
  createdAt: string | null
}

/**
 * The owner's telemedicine notifications: their customer_notifications
 * rows whose "relatedId" is one of THEIR OWN consultation sessions.
 * shopCustomerId keys the store (its "customerId" is the shop
 * customers.id); crmCustomerId keys the sessions
 * (consultation_sessions.client_id). Either id missing → no rows can
 * be the caller's → [].
 */
export async function listOwnerTelemedNotifications(
  client: pg.Client,
  tenantId: string,
  shopCustomerId: string | null,
  crmCustomerId: string | null,
): Promise<TelemedNotification[]> {
  if (!shopCustomerId || !crmCustomerId) return []
  const res = await client.query(
    `SELECT id, type, title, body, link, "relatedId", "readAt", "createdAt"
       FROM public.customer_notifications
      WHERE tenant_id = $1 AND "customerId" = $2
        AND "relatedId" IN (
          SELECT id::text FROM clinical.consultation_sessions
           WHERE tenant_id = $1 AND client_id = $3::uuid
        )
      ORDER BY "createdAt" DESC
      LIMIT 50`,
    [tenantId, shopCustomerId, crmCustomerId],
  )
  return res.rows.map((r: any) => ({
    id: String(r.id),
    type: String(r.type || ""),
    title: String(r.title || ""),
    body: r.body ? String(r.body) : null,
    link: r.link ? String(r.link) : null,
    relatedId: r.relatedId ? String(r.relatedId) : null,
    readAt: r.readAt ? new Date(r.readAt).toISOString() : null,
    createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : null,
  }))
}
