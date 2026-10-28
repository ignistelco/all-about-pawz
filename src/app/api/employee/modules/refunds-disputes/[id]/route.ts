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
// /api/employee/modules/refunds-disputes/[id] — the Refunds approval
// flow (BL-12; the tree's Issue → Approve → Reject). [id] =
// commerce_refunds.id. Gate: 'refunds_disputes' at FULL — approval is
// the second pair of eyes the issue-side policy bought.
//
//   POST { action: 'approve' } — mirrors the finance approve_refund
//   action: a held refund completes here and the money moves NOW —
//   a store-credit refund creates its credit (its customer resolved
//   from the linked sale when the issue side didn't already create
//   one), a manual refund records its outbound ledger row — then the
//   GL leg posts (Dr 4000 / Cr 2310 store credit, Cr 1000 cash).
//   Refunds already completed / rejected / void are terminal: 400.
//   POST { action: 'reject', reason } — mirrors reject_refund: the
//   reason is REQUIRED (a rejection a customer can't be told about is
//   not a decision); rejected_at / rejection_reason land on the row
//   and no money moves (a held refund never moved any).
// TENANT: every statement is predicated on the resolved tenant.
// ============================================================================

const MODULE_CODE = "refunds_disputes";

const isUuid = (v: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v || "");

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Refunds area is not assigned to you at the approval level. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  if (!isUuid(id || "")) {
    return NextResponse.json({ error: "refund id required" }, { status: 400 });
  }
  const payload = await req.json().catch(() => null);
  const userId = await employeeUserId(payload?.user_id);
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const action = String(payload?.action || "").trim().toLowerCase();
  if (action !== "approve" && action !== "reject") {
    return NextResponse.json({ error: "action must be 'approve' or 'reject'" }, { status: 400 });
  }
  const reason = String(payload?.reason || "").trim();
  if (action === "reject" && !reason) {
    return NextResponse.json(
      { error: "A reason is required to reject a refund" },
      { status: 400 },
    );
  }

  try {
    const glEntries: Array<{ entryType: string; description: string; lines: Array<{ accountCode: string; debit: number; credit: number }>; referenceType: string; referenceId: string }> = [];
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "full")) return notAssigned();

      const cur = await client.query(
        `SELECT id::text AS id, status, refund_method, amount,
                payment_id::text AS payment_id,
                store_credit_id::text AS store_credit_id,
                sale_id::text AS sale_id
           FROM public.commerce_refunds
          WHERE tenant_id = $1 AND id = $2::uuid
          LIMIT 1`,
        [tenant, id],
      );
      const row = cur.rows[0] as any;
      if (!row) {
        return NextResponse.json({ error: "Refund not found" }, { status: 404 });
      }

      if (action === "reject") {
        if (["completed", "rejected", "void", "cancelled", "failed"].includes(String(row.status))) {
          return NextResponse.json(
            { error: `This refund is ${row.status} and can no longer be rejected.` },
            { status: 400 },
          );
        }
        await client.query(
          `UPDATE public.commerce_refunds
              SET status = 'rejected', rejected_at = now(),
                  rejection_reason = $3
            WHERE tenant_id = $1 AND id = $2::uuid`,
          [tenant, id, reason],
        );
        return NextResponse.json({ ok: true, status: "rejected" });
      }

      // approve
      if (["completed", "rejected", "void"].includes(String(row.status))) {
        return NextResponse.json(
          { error: `This refund is ${row.status} and can no longer be approved.` },
          { status: 400 },
        );
      }
      const amount = Number(row.amount) || 0;
      const isStoreCredit = String(row.refund_method || "").toLowerCase() === "store_credit";
      await client.query("BEGIN");
      try {
        let storeCreditId: string | null = row.store_credit_id ?? null;
        let ledgerPaymentId: string | null = row.payment_id ?? null;

        if (isStoreCredit && !storeCreditId) {
          // The credit is created at approval; its customer comes
          // from the linked sale, as on the finance door.
          let customerId: string | null = null;
          if (row.sale_id) {
            const sale = await client.query(
              `SELECT customer_id::text AS customer_id FROM public.commerce_sales
                WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
              [tenant, row.sale_id],
            ).catch(() => ({ rows: [] as any[] }));
            customerId = (sale.rows[0] as any)?.customer_id ?? null;
          }
          if (!customerId) {
            await client.query("ROLLBACK");
            return NextResponse.json(
              { error: "This store-credit refund has no customer to issue the credit to (no linked sale). It runs through the admin refund queue." },
              { status: 400 },
            );
          }
          const scIns = await client.query(
            `INSERT INTO public.commerce_store_credits
               (id, tenant_id, credit_number, customer_id, original_amount, balance, currency, status, issued_at)
             VALUES (gen_random_uuid(), $1::uuid, $2, $3, $4::numeric, $4::numeric, 'USD', 'active', now())
             RETURNING id::text`,
            [tenant, `SC-${Date.now().toString(36).toUpperCase()}`, customerId, amount.toFixed(2)],
          );
          storeCreditId = String((scIns.rows[0] as any).id);
        }
        if (!isStoreCredit && !ledgerPaymentId) {
          const methodRes = await client.query(
            `SELECT id::text AS id FROM public.commerce_payment_methods
              WHERE tenant_id = $1 AND active = true
              ORDER BY (code = 'manual_cash') DESC, (method_type = 'cash') DESC, id
              LIMIT 1`,
            [tenant],
          );
          const methodRow = methodRes.rows[0] as any;
          if (!methodRow?.id) {
            await client.query("ROLLBACK");
            return NextResponse.json(
              { error: "No payment method available — configure one in /admin/financial-settings" },
              { status: 400 },
            );
          }
          const payIns = await client.query(
            `INSERT INTO public.commerce_payments
               (tenant_id, payment_number, payment_method_id, amount, status, currency, external_reference, created_at)
             VALUES ($1::uuid, $2, $3::uuid, $4::numeric, 'refunded', 'USD', 'manual_refund_approved', now()) RETURNING id::text`,
            [tenant, `PAY-${Date.now().toString(36).toUpperCase()}`, methodRow.id, amount.toFixed(2)],
          );
          ledgerPaymentId = String((payIns.rows[0] as any).id);
        }

        await client.query(
          `UPDATE public.commerce_refunds
              SET status = 'completed', approved_at = now(),
                  requires_approval = false, processed_at = now(),
                  payment_id = COALESCE(payment_id, $3),
                  store_credit_id = COALESCE(store_credit_id, $4)
            WHERE tenant_id = $1 AND id = $2::uuid`,
          [tenant, id, ledgerPaymentId, storeCreditId],
        );
        await client.query("COMMIT");

        if (amount > 0) {
          glEntries.push({
            entryType: "refund",
            description: isStoreCredit ? "Refund approved (store credit)" : "Refund approved",
            lines: isStoreCredit
              ? [
                  { accountCode: "4000", debit: amount, credit: 0 },
                  { accountCode: "2310", debit: 0, credit: amount },
                ]
              : [
                  { accountCode: "4000", debit: amount, credit: 0 },
                  { accountCode: "1000", debit: 0, credit: amount },
                ],
            referenceType: "refund",
            referenceId: id,
          });
        }
        return NextResponse.json({ ok: true, status: "completed" });
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      }
    });
    if (out) {
      for (const entry of glEntries) {
        await postEmployeeGl(resolveTenantId(req), { source: entry.entryType, sourceId: entry.referenceId, reference: entry.referenceType, memo: entry.description, lines: entry.lines }).catch((e) =>
          console.error("[employee refunds approve GL]", e.message),
        );
      }
    }
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/refunds-disputes/[id] POST]", e.message);
    return NextResponse.json({ error: e.message || "Failed to update the refund" }, { status: 500 });
  }
}
