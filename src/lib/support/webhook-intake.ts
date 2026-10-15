// System/webhook intake into the Support Desk — the shared path any
// platform event uses to file a ticket (Sunny, 2026-10-13: "Whether it's
// a webhook saying it's a chargeback, a user initiating from the support
// page, or a seller initiating — it's captured there"). Everything here
// is best-effort and idempotent: a webhook must never fail because the
// desk did, and a retried webhook must never file a duplicate ticket.

import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { appendTicketMessage, createTicket, getTicketById } from "./tickets"
import { stampChargebackOutcome, upsertChargebackDetails } from "./regulated"

async function findWebhookTicket(client: any, tenant: string, disputeId: string) {
  const r = await client.query(
    `SELECT id::text AS id FROM public.support_tickets
      WHERE tenant_id = $1 AND metadata->>'stripe_dispute_id' = $2 LIMIT 1`,
    [tenant, disputeId],
  )
  return r.rows[0]?.id as string | undefined
}

/**
 * A Stripe chargeback/dispute opened → a 'payments' ticket in the desk,
 * urgent (disputes are deadline-bound), linked to the customer where the
 * charge resolves to one. Resolution chain: dispute → charge (Stripe
 * API) → charge.customer → shop customers."stripeCustomerId" → CRM
 * customer via source_customer_id. Anything unresolved files as an
 * external requester carrying the Stripe ids in metadata — the ticket
 * exists either way.
 */
export async function fileDisputeTicket(dispute: any, stripe: any): Promise<void> {
  try {
    await withPg(async (c) => {
      const tenant = TENANT_ID()
      const disputeId = String(dispute?.id || "")
      if (!disputeId) return
      if (await findWebhookTicket(c, tenant, disputeId)) return // retry — already filed

      let crmCustomerId: string | null = null
      let customerName: string | null = null
      let customerEmail: string | null = null
      try {
        const chargeId = typeof dispute.charge === "string" ? dispute.charge : dispute.charge?.id
        if (stripe && chargeId) {
          const charge = await stripe.charges.retrieve(chargeId)
          const stripeCustomerId = typeof charge?.customer === "string" ? charge.customer : null
          if (stripeCustomerId) {
            const shop = await c.query(
              `SELECT id::text AS id FROM public.customers WHERE "stripeCustomerId" = $1 LIMIT 1`,
              [stripeCustomerId],
            ).catch(() => ({ rows: [] as any[] }))
            const shopId = shop.rows[0]?.id
            if (shopId) {
              const crm = await c.query(
                `SELECT id::text AS id, first_name, last_name, email FROM public.crm_customers
                  WHERE tenant_id = $1 AND source_customer_id = $2::uuid LIMIT 1`,
                [tenant, shopId],
              ).catch(() => ({ rows: [] as any[] }))
              if (crm.rows[0]) {
                crmCustomerId = crm.rows[0].id
                customerName = [crm.rows[0].first_name, crm.rows[0].last_name].filter(Boolean).join(" ") || null
                customerEmail = crm.rows[0].email ?? null
              }
            }
          }
        }
      } catch { /* resolution is best-effort; the ticket files regardless */ }

      const amount = typeof dispute.amount === "number" ? (dispute.amount / 100).toFixed(2) : null
      const currency = String(dispute.currency || "usd").toUpperCase()
      const dueBy = dispute.evidence_details?.due_by
        ? new Date(dispute.evidence_details.due_by * 1000).toISOString().slice(0, 10)
        : null

      const ticket = await createTicket(c, tenant, {
        requesterType: crmCustomerId ? "customer" : "external",
        requesterCustomerId: crmCustomerId,
        requesterName: customerName,
        requesterEmail: customerEmail,
        subject: `Chargeback / dispute ${disputeId}`,
        category: "payments",
        priority: "urgent",
        channel: "other",
        metadata: {
          source: "webhook",
          event: "charge.dispute.created",
          stripe_dispute_id: disputeId,
          stripe_charge_id: typeof dispute.charge === "string" ? dispute.charge : dispute.charge?.id ?? null,
          stripe_payment_intent_id: typeof dispute.payment_intent === "string" ? dispute.payment_intent : dispute.payment_intent?.id ?? null,
        },
      })
      await appendTicketMessage(c, tenant, ticket, {
        customerId: crmCustomerId,
        channel: "other",
        direction: "inbound",
        status: "received",
        body: [
          `Stripe opened a dispute (chargeback) — filed automatically by the payment webhook.`,
          `Dispute: ${disputeId}`,
          amount ? `Amount: ${currency} ${amount}` : null,
          dispute.reason ? `Reason: ${dispute.reason}` : null,
          dispute.status ? `Status: ${dispute.status}` : null,
          dueBy ? `Evidence due by: ${dueBy}` : null,
          crmCustomerId ? `Customer resolved from the charge: ${customerName || customerEmail || crmCustomerId}` : "Customer could not be resolved from the charge — Stripe ids are in the ticket metadata.",
        ].filter(Boolean).join("\n"),
        metadata: { source: "webhook", event: "charge.dispute.created" },
      })
      // §6: the ticket carries a 1:1 chargeback_details record from
      // the moment it is filed (tree §6 lines 124–125) — dispute id,
      // processor, amount, and the processor's evidence deadline.
      // Until B2 the webhook filed the ticket and never this row.
      // Idempotent with the ticket itself: a retried webhook returns
      // above before reaching here, and the upsert keys on ticket_id.
      await upsertChargebackDetails(c, tenant, ticket.id, {
        disputeId,
        processor: "stripe",
        amount: typeof dispute.amount === "number" ? dispute.amount / 100 : null,
        processorDeadlineAt: dispute.evidence_details?.due_by
          ? new Date(dispute.evidence_details.due_by * 1000).toISOString()
          : null,
      }, null).catch((e) => console.error("[support] chargeback details write failed:", (e as any)?.message))
    })
  } catch (e) {
    console.error("[support] dispute ticket filing failed:", (e as any)?.message)
  }
}

/** A dispute closing appends the outcome to its ticket — no new ticket. */
export async function noteDisputeClosed(dispute: any): Promise<void> {
  try {
    await withPg(async (c) => {
      const tenant = TENANT_ID()
      const id = await findWebhookTicket(c, tenant, String(dispute?.id || ""))
      if (!id) return
      const ticket = await getTicketById(c, tenant, id)
      if (!ticket) return
      await appendTicketMessage(c, tenant, ticket, {
        customerId: ticket.requesterCustomerId,
        channel: "other",
        direction: "inbound",
        status: "received",
        body: `Stripe closed dispute ${dispute.id} with status: ${dispute.status || "unknown"}. (Recorded automatically by the payment webhook.)`,
        metadata: { source: "webhook", event: "charge.dispute.closed" },
      })
      // §6: the closing stamps the chargeback record's outcome
      // (update-only — a ticket filed before this writer existed
      // keeps its outcome on the message alone, no fabricated row).
      if (dispute.status) {
        await stampChargebackOutcome(c, tenant, ticket.id, String(dispute.status))
          .catch((e) => console.error("[support] chargeback outcome stamp failed:", (e as any)?.message))
      }
    })
  } catch (e) {
    console.error("[support] dispute close note failed:", (e as any)?.message)
  }
}
