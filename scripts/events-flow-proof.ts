// ---------------------------------------------------------------------------
// events-flow-proof.ts — the executable proof for the event rails.
// Run (AFTER migrations 20261078 + 20261081 are applied, DB healthy):
//
//   env -u RESEND_API_KEY bun scripts/events-flow-proof.ts [--clean]
//
// What it does, against the REAL database:
//   1. Preconditions: the two producer functions + four 20261081 triggers
//      exist; exits 2 with a clear message when they don't (never a
//      silent pass).
//   2. Creates synthetic subjects and drives REAL writes through them:
//        · INSERT seller_listings            → m2.listing.created
//        · INSERT commerce_orders (placed)   → m2.order.placed (I-1)
//          then UPDATE status → 'shipped'   → m2.order.shipped
//        · UPDATE an appointment it inserts minimally (columns read from
//          information_schema) status → 'confirmed'
//                                             → m1.appointment.confirmed
//   3. Drains the outbox with drainOutbox — the production code path —
//      with the production EVENT_CONSUMERS. The Realtime broadcast is
//      the ONE stubbed leg (the drain's DrainDeps seam exists for this);
//      consumption rows are the proof consumers ran.
//   4. Asserts + prints: outbox rows by type with status 'published',
//      consumption rows for m7.audit-metrics. Exit 1 on any shortfall —
//      the counts printed are the evidence, not prose.
//   5. Deletes the synthetic DOMAIN rows. Outbox + consumption rows stay
//      (they are the audit record); --clean also deletes those, by the
//      exact event ids this run produced.
//
// Synthetic rows are tagged: order id prefix 'proof-', listing sku
// 'PROOF-SKU', appointment source_channel 'proof'.
// ---------------------------------------------------------------------------

import { withPg, TENANT_ID } from "../src/lib/crm/enterprise"
import { drainOutbox } from "../src/lib/events/drain"
import { EVENT_CONSUMERS } from "../src/lib/events/consumers"

if (process.env.RESEND_API_KEY) {
  console.error("Refusing to run with RESEND_API_KEY set (platform rule).")
  process.exit(2)
}

const clean = process.argv.includes("--clean")
const tenant = TENANT_ID()
const stamp = Date.now().toString(36)
const orderId = `proof-${stamp}`
const producedEventIds: string[] = []

async function main() {
  const result = await withPg(async (c) => {
    // ---- 1. Preconditions -------------------------------------------------
    const { rows: fns } = await c.query(
      `SELECT proname FROM pg_proc WHERE proname IN ('outbox_emit', 'outbox_emit_lifecycle')`,
    )
    const { rows: trgs } = await c.query(
      `SELECT tgname FROM pg_trigger WHERE tgname IN (
         'trg_outbox_appointment_status', 'trg_outbox_order_lifecycle',
         'trg_outbox_listing_created', 'trg_outbox_seller_lifecycle')`,
    )
    if (fns.length < 2 || trgs.length < 4) {
      console.error(
        `PRECONDITION FAILED: producer functions found=${fns.map((r: any) => r.proname).join(",") || "none"}; ` +
        `20261081 triggers found=${trgs.length}/4. Apply migrations 20261078 + 20261081 first.`,
      )
      process.exit(2)
    }
    console.log("preconditions ok: outbox_emit + outbox_emit_lifecycle + 4/4 lifecycle triggers")

    // ---- 2. Synthetic subjects + real writes ------------------------------
    const { rows: sellerRows } = await c.query(`SELECT id FROM public.sellers WHERE tenant_id = $1 LIMIT 1`, [tenant])
    const { rows: itemRows } = await c.query(`SELECT id FROM public.commerce_catalog_items WHERE tenant_id = $1 LIMIT 1`, [tenant])
    const { rows: custRows } = await c.query(`SELECT id FROM public.customers WHERE tenant_id = $1 LIMIT 1`, [tenant])
    if (!sellerRows.length || !itemRows.length || !custRows.length) {
      console.error("PRECONDITION FAILED: need one seller, one catalog item, one customer in the tenant to anchor synthetic rows.")
      process.exit(2)
    }

    const { rows: listing } = await c.query(
      `INSERT INTO public.seller_listings (tenant_id, seller_id, product_id, sku, title, description, brand, price, stock, status)
       VALUES ($1, $2, $3, 'PROOF-SKU', 'Proof listing', 'events flow proof', '', 100, 0, 'pending_review')
       RETURNING id`,
      [tenant, sellerRows[0].id, itemRows[0].id],
    )
    console.log(`listing inserted: ${listing[0].id} (expect m2.listing.created)`)

    await c.query(
      `INSERT INTO public.commerce_orders (id, tenant_id, customer_id, status, payment_status, total_amount)
       VALUES ($1, $2, $3, 'pending', 'pending', 1.00)`,
      [orderId, tenant, custRows[0].id],
    )
    await c.query(`UPDATE public.commerce_orders SET status = 'shipped' WHERE id = $1`, [orderId])
    console.log(`order ${orderId}: placed → shipped (expect m2.order.placed + m2.order.shipped)`)

    // Appointment: build a minimal insert from the live schema so the
    // harness never guesses a column.
    const { rows: cols } = await c.query(
      `SELECT column_name, data_type, udt_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'crm_appointments'
          AND is_nullable = 'NO' AND column_default IS NULL`,
    )
    const filler = (udt: string) =>
      udt === "uuid" ? custRows[0].id
      : udt.includes("timestamp") || udt === "date" ? new Date().toISOString()
      : udt === "int2" || udt === "int4" || udt === "int8" || udt === "numeric" ? 0
      : udt === "bool" ? false
      : udt === "jsonb" || udt === "json" ? "{}"
      : "proof"
    const names = cols.map((r: any) => r.column_name)
    const values = cols.map((r: any) => {
      if (r.column_name === "tenant_id") return tenant
      if (r.column_name === "customer_id") return custRows[0].id
      if (r.column_name === "status") return "scheduled"
      if (r.column_name === "source_channel") return "proof"
      return filler(r.udt_name)
    })
    const { rows: appt } = await c.query(
      `INSERT INTO public.crm_appointments (${names.join(", ")}) VALUES (${names.map((_: string, i: number) => `$${i + 1}`).join(", ")}) RETURNING id`,
      values,
    )
    await c.query(`UPDATE public.crm_appointments SET status = 'confirmed' WHERE id = $1`, [appt[0].id])
    console.log(`appointment ${appt[0].id}: created(scheduled) → confirmed (expect m1.appointment.created + m1.appointment.confirmed)`)

    // ---- 3. Drain ----------------------------------------------------------
    const summary = await drainOutbox(c as any, {
      broadcast: async () => {}, // the one stubbed leg — see header
      consumers: EVENT_CONSUMERS,
      limit: 100,
    })
    console.log(`drain: ${JSON.stringify(summary)}`)

    // ---- 4. Assert + print counts ------------------------------------------
    const subjects = [String(listing[0].id), orderId, String(appt[0].id)]
    const { rows: outbox } = await c.query(
      `SELECT id, event_type, status FROM public.commerce_outbox_events
        WHERE payload->>'subject_id' = ANY($1) ORDER BY created_at`,
      [subjects],
    )
    for (const r of outbox) producedEventIds.push(r.id)
    const { rows: cons } = await c.query(
      `SELECT consumer, status, count(*)::int AS n FROM public.commerce_event_consumptions
        WHERE event_id = ANY($1) GROUP BY 1, 2 ORDER BY 1, 2`,
      [producedEventIds.length ? producedEventIds : [""]],
    )
    console.log("outbox rows for proof subjects:")
    for (const r of outbox) console.log(`  ${r.event_type}  ${r.status}  ${r.id}`)
    console.log("consumption rows:")
    for (const r of cons) console.log(`  ${r.consumer}  ${r.status}  ×${r.n}`)

    const expected = ["m2.listing.created", "m2.order.placed", "m2.order.shipped", "m1.appointment.created", "m1.appointment.confirmed"]
    const published = new Set(outbox.filter((r: any) => r.status === "published").map((r: any) => r.event_type))
    const missing = expected.filter((t) => !published.has(t))
    const consumedOk = cons.some((r: any) => r.consumer === "m7.audit-metrics" && r.status === "consumed")

    // ---- 5. Cleanup of synthetic domain rows --------------------------------
    await c.query(`DELETE FROM public.crm_appointments WHERE id = $1`, [appt[0].id])
    await c.query(`DELETE FROM public.commerce_orders WHERE id = $1`, [orderId])
    await c.query(`DELETE FROM public.seller_listings WHERE id = $1`, [listing[0].id])
    if (clean && producedEventIds.length) {
      await c.query(`DELETE FROM public.commerce_event_consumptions WHERE event_id = ANY($1)`, [producedEventIds])
      await c.query(`DELETE FROM public.commerce_outbox_events WHERE id = ANY($1)`, [producedEventIds])
      console.log("--clean: proof outbox + consumption rows deleted")
    }

    if (missing.length || !consumedOk) {
      console.error(`PROOF FAILED: unpublished/missing types: ${missing.join(", ") || "none"}; audit consumption ok: ${consumedOk}`)
      process.exit(1)
    }
    console.log(`PROOF OK: ${expected.length}/${expected.length} event types published and consumed (m7.audit-metrics)`)
    return true
  })
  if (result === null) {
    console.error("Database unavailable (withPg returned null).")
    process.exit(2)
  }
}

main().catch((e) => {
  console.error("events-flow-proof error:", e?.message || e)
  process.exit(1)
})
