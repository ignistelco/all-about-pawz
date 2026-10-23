import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import {
  levelAtLeast,
  resolveEmployeeModule,
} from "@/lib/employee/module-gate";
import { postEmployeeGl } from "@/lib/employee/gl";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// POST /api/employee/modules/deposits/[id] — resolve a held deposit
// from the §7.5 scoped surface (BL-12 write legs):
//   { action: 'apply',   invoice_id }  — apply to an AR invoice
//   { action: 'release' }              — return the hold, no charge
//   { action: 'forfeit', reason? }     — keep per policy, as revenue
//   { action: 'refund' }               — money back to the customer
//
// Each act mirrors the admin finance action of the same name
// (apply_deposit_to_invoice / release_deposit / forfeit_deposit /
// refund_deposit in /api/admin/finance/actions) statement for
// statement, with the 'deposits' gate at write or above and the
// resolved tenant:
//   - only a HELD deposit can resolve, in any direction — the status
//     guard rides in the UPDATE itself, so a resolution can fire once;
//   - apply flips the deposit + posts GL Dr 2300 / Cr 1200 WITHOUT
//     moving the invoice's deposit_paid counter (the canonical
//     balance's input), exactly as the admin apply does — the two
//     doors cannot disagree about the same invoice;
//   - release posts Dr 2300 / Cr 1000; forfeit Dr 2300 / Cr 4000;
//     refund Dr 2300 / Cr 1000;
//   - refund runs the processor first when the deposit's payment
//     carries a Stripe PaymentIntent (idempotency key per deposit)
//     and the state flips only on success, as the admin action does.
// GL posts best-effort after commit (lib/employee/gl) — a GL failure
// never un-resolves a deposit the registry already resolved.
// ============================================================================

const MODULE_CODE = "deposits";

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Deposits area is not assigned to you. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "Deposit not found" }, { status: 404 });
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const userId = await employeeUserId(
    typeof body.user_id === "string" ? body.user_id : new URL(req.url).searchParams.get("user_id"),
  );
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const action = String(body.action || "");
  if (!["apply", "release", "forfeit", "refund"].includes(action)) {
    return NextResponse.json(
      { error: "Action must be one of: apply, release, forfeit, refund." },
      { status: 400 },
    );
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "write")) return notAssigned();

      await client.query("BEGIN");
      try {
        const depRes = await client.query(
          `SELECT d.id::text AS id, d.deposit_number, d.amount::float8 AS amount,
                  d.status, cp.processor_transaction_id
             FROM public.commerce_deposits d
             LEFT JOIN public.commerce_payments cp
               ON cp.id = d.payment_id AND cp.tenant_id = d.tenant_id
            WHERE d.tenant_id = $1 AND d.id = $2::uuid
            FOR UPDATE OF d
            LIMIT 1`,
          [tenant, id],
        );
        const dep = depRes.rows[0];
        if (!dep) {
          await client.query("ROLLBACK").catch(() => {});
          return NextResponse.json({ error: "Deposit not found" }, { status: 404 });
        }
        if (dep.status !== "held") {
          await client.query("ROLLBACK").catch(() => {});
          return NextResponse.json(
            { error: `Deposit is '${dep.status}' — only held deposits can be ${action === "apply" ? "applied" : `${action}ed`}` },
            { status: 400 },
          );
        }
        const amt = Number(dep.amount || 0);

        // Refund: the processor runs FIRST when a Stripe PaymentIntent
        // is linked; the state flips only on success (admin order).
        let processorRefundId: string | null = null;
        if (action === "refund") {
          const pi = dep.processor_transaction_id ? String(dep.processor_transaction_id) : "";
          const stripeKey = process.env.STRIPE_SECRET_KEY;
          if (pi.startsWith("pi_") && stripeKey) {
            try {
              const Stripe = (await import("stripe")).default;
              const stripe = new Stripe(stripeKey);
              const refund = await stripe.refunds.create(
                { payment_intent: pi, amount: Math.round(amt * 100), reason: "requested_by_customer" },
                { idempotencyKey: `deposit-refund-${dep.id}` },
              );
              processorRefundId = refund.id;
            } catch (e: any) {
              await client.query("ROLLBACK").catch(() => {});
              return NextResponse.json(
                { error: `Stripe deposit refund failed: ${e?.message || "processor error"} — deposit left held` },
                { status: 502 },
              );
            }
          }
        }

        // Apply: resolve the invoice (uuid verified against the AR
        // store in this tenant, or the invoice number) before flipping.
        let appliedInvoiceId: string | null = null;
        if (action === "apply") {
          const rawInvoice = String(body.invoice_id || "").trim();
          if (!rawInvoice) {
            await client.query("ROLLBACK").catch(() => {});
            return NextResponse.json({ error: "An invoice is required to apply a deposit" }, { status: 400 });
          }
          const invRes = UUID_RE.test(rawInvoice)
            ? await client.query(
                `SELECT id::text AS id FROM public.acct_ar_invoices
                  WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
                [tenant, rawInvoice],
              )
            : await client.query(
                `SELECT id::text AS id FROM public.acct_ar_invoices
                  WHERE tenant_id = $1 AND UPPER(invoice_number) = UPPER($2) LIMIT 1`,
                [tenant, rawInvoice],
              );
          appliedInvoiceId = invRes.rows[0]?.id || null;
          if (!appliedInvoiceId) {
            await client.query("ROLLBACK").catch(() => {});
            return NextResponse.json({ error: `Invoice ${rawInvoice} not found` }, { status: 400 });
          }
        }

        const nextStatus =
          action === "apply" ? "applied" : action === "release" ? "released" : action === "forfeit" ? "forfeited" : "refunded";
        const upd = await client.query(
          action === "apply"
            ? `UPDATE public.commerce_deposits
                  SET status = 'applied', applied_invoice_id = $3::uuid, updated_at = now()
                WHERE id = $1::uuid AND tenant_id = $2 AND status = 'held'`
            : `UPDATE public.commerce_deposits
                  SET status = $3, updated_at = now()
                WHERE id = $1::uuid AND tenant_id = $2 AND status = 'held'`,
          action === "apply" ? [id, tenant, appliedInvoiceId] : [id, tenant, nextStatus],
        );
        if (!upd.rowCount) {
          await client.query("ROLLBACK").catch(() => {});
          return NextResponse.json({ error: "Deposit resolution did not land" }, { status: 500 });
        }
        await client.query("COMMIT");

        // GL per act (best-effort after commit).
        const glByAction: Record<string, { source: string; lines: { accountCode: string; debit: number; credit: number }[]; memo: string }> = {
          apply: {
            source: "deposit_apply",
            memo: `Deposit ${dep.deposit_number} applied to invoice ${appliedInvoiceId} from the deposits desk`,
            lines: [
              { accountCode: "2300", debit: amt, credit: 0 },
              { accountCode: "1200", debit: 0, credit: amt },
            ],
          },
          release: {
            source: "deposit_release",
            memo: `Deposit ${dep.deposit_number} released to customer from the deposits desk: $${amt.toFixed(2)}`,
            lines: [
              { accountCode: "2300", debit: amt, credit: 0 },
              { accountCode: "1000", debit: 0, credit: amt },
            ],
          },
          forfeit: {
            source: "deposit_forfeit",
            memo: `Deposit ${dep.deposit_number} forfeited (${String(body.reason || "Forfeited per policy")}) at the deposits desk: $${amt.toFixed(2)}`,
            lines: [
              { accountCode: "2300", debit: amt, credit: 0 },
              { accountCode: "4000", debit: 0, credit: amt },
            ],
          },
          refund: {
            source: "deposit_refund",
            memo: `Deposit ${dep.deposit_number} refunded from the deposits desk: $${amt.toFixed(2)}${processorRefundId ? ` (Stripe ${processorRefundId})` : " (manual — no Stripe payment linked)"}`,
            lines: [
              { accountCode: "2300", debit: amt, credit: 0 },
              { accountCode: "1000", debit: 0, credit: amt },
            ],
          },
        };
        const gl = glByAction[action];
        const journalEntryId =
          amt > 0
            ? await postEmployeeGl(tenant, { source: gl.source, sourceId: dep.id, memo: gl.memo, lines: gl.lines })
            : null;

        return NextResponse.json({
          ok: true,
          depositId: dep.id,
          depositNumber: dep.deposit_number,
          status: nextStatus,
          appliedInvoiceId,
          processorRefundId,
          journalEntryId,
        });
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      }
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/deposits/[id] POST]", e.message);
    return NextResponse.json({ error: e.message || "Failed to resolve deposit" }, { status: 500 });
  }
}
