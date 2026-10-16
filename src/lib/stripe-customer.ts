import "server-only"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { getStripe } from "@/lib/stripe"

// ============================================================================
// stripe-customer.ts — attach-or-create the Stripe customer for a shop
// customer (public.customers), customer-facing edition.
//
// Cards live in Stripe, never in our database. The only pointer we keep is
// public.customers."stripeCustomerId". Before 2026-10-15 the customer-facing
// checkouts (shop, booking, subscription) sent `customer_email` only, so
// Stripe minted a fresh, unlinked customer on every checkout and no card
// ever accumulated on file. This helper is the fix:
//
//   • a row that already carries a Stripe customer id → return it;
//   • a row without one → create the Stripe customer ONCE, persist the id
//     on the row (conditional UPDATE, so a race can't clobber a winner),
//     and return it — every later checkout, portal card add, and saved-card
//     read then resolves to the SAME Stripe customer;
//   • no row / Stripe unconfigured / any failure → null, and the caller
//     falls back to its previous behavior (customer_email). Attach-or-create
//     must never break a checkout.
//
// The identity is always the caller's own: either the session-derived
// email (email variant) or a customer record the caller already resolved
// server-side (record variant). A Stripe customer id from a request body
// is never accepted here — there is no parameter for one.
// ============================================================================

type CustomerRow = {
  id: string
  email: string | null
  first_name: string | null
  last_name: string | null
  stripe_id: string | null
}

async function findRowByEmail(email: string): Promise<CustomerRow | null> {
  const out = await withPg(async (client) => {
    const r = await client.query(
      `SELECT id, email, "firstName" AS first_name, "lastName" AS last_name,
              "stripeCustomerId" AS stripe_id
         FROM public.customers
        WHERE lower(email) = lower($1)
        ORDER BY ("stripeCustomerId" IS NULL) ASC, "createdAt" ASC NULLS LAST
        LIMIT 1`,
      [email],
    )
    return (r.rows[0] as CustomerRow) || null
  }).catch(() => null)
  return out ?? null
}

function rowName(row: { first_name?: string | null; last_name?: string | null }): string | null {
  const name = `${row.first_name || ""} ${row.last_name || ""}`.trim()
  return name || null
}

// Create the Stripe customer for a row that has none and persist the link.
// Returns the Stripe customer id, or null when Stripe is unconfigured or
// the write could not be verified.
async function createAndLink(row: CustomerRow, fallbackName?: string | null): Promise<string | null> {
  const stripe = getStripe()
  if (!stripe) return null
  const email = row.email ? String(row.email) : null
  const name = rowName(row) || fallbackName || null
  const created = await stripe.customers.create({
    ...(email ? { email } : {}),
    ...(name ? { name } : {}),
    metadata: { shop_customer_id: String(row.id) },
  })
  const linked = await withPg(async (client) => {
    const r = await client.query(
      `UPDATE public.customers SET "stripeCustomerId" = $1
        WHERE id = $2 AND "stripeCustomerId" IS NULL`,
      [created.id, row.id],
    )
    return r.rowCount === 1
  }).catch(() => false)
  if (linked) return created.id
  // Lost a race (or the row changed under us): the row's stored id wins —
  // re-read and return whatever is actually persisted.
  const fresh = await withPg(async (client) => {
    const r = await client.query(
      `SELECT "stripeCustomerId" AS stripe_id FROM public.customers WHERE id = $1 LIMIT 1`,
      [row.id],
    )
    return r.rows[0]?.stripe_id ? String(r.rows[0].stripe_id) : null
  }).catch(() => null)
  return fresh ?? null
}

/**
 * Record variant — the caller already resolved the customer record
 * server-side (shop / booking / subscription checkouts). `record` is the
 * public.customers row (camelCase fields as the repo layer returns them).
 */
export async function ensureStripeCustomerForRecord(record: {
  id?: string | null
  email?: string | null
  firstName?: string | null
  lastName?: string | null
  stripeCustomerId?: string | null
}): Promise<string | null> {
  try {
    if (record.stripeCustomerId) return String(record.stripeCustomerId)
    if (!record.id) return null
    return await createAndLink(
      {
        id: String(record.id),
        email: record.email ? String(record.email) : null,
        first_name: record.firstName || null,
        last_name: record.lastName || null,
        stripe_id: null,
      },
      null,
    )
  } catch {
    return null
  }
}

/**
 * Email variant — the identity is a session-derived email. With
 * `createCustomerRow`, a signed-in customer who has no shop record yet
 * gets one (the same minimal row the booking flow creates) so the Stripe
 * pointer has a durable home; without it, a missing row returns null.
 */
export async function ensureStripeCustomerForEmail(
  email: string,
  opts: { name?: string | null; createCustomerRow?: boolean } = {},
): Promise<string | null> {
  try {
    const clean = String(email || "").trim().toLowerCase()
    if (!clean) return null
    const row = await findRowByEmail(clean)
    if (row?.stripe_id) return String(row.stripe_id)
    if (row) return await createAndLink(row, opts.name)
    if (!opts.createCustomerRow) return null

    const stripe = getStripe()
    if (!stripe) return null
    const name = (opts.name || "").trim()
    const created = await stripe.customers.create({
      email: clean,
      ...(name ? { name } : {}),
      metadata: { source: "customer_portal" },
    })
    const parts = name.split(/\s+/).filter(Boolean)
    const inserted = await withPg(async (client) => {
      const r = await client.query(
        `INSERT INTO public.customers (id, "firstName", "lastName", email, "stripeCustomerId", tenant_id, "createdAt")
         VALUES (gen_random_uuid()::text, $1, $2, $3, $4, $5, now())
         RETURNING id`,
        [parts[0] || "", parts.slice(1).join(" ") || "", clean, created.id, TENANT_ID()],
      )
      return r.rows[0]?.id ? String(r.rows[0].id) : null
    }).catch(() => null)
    return inserted ? created.id : null
  } catch {
    return null
  }
}
