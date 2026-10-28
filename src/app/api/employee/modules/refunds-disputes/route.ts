import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import {
  levelAtLeast,
  resolveEmployeeModule,
} from "@/lib/employee/module-gate";
import { postEmployeeGl } from "@/lib/employee/gl";
import { isUuid } from "@/lib/catalog/category-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/employee/modules/refunds-disputes — §7.6 Refunds & Disputes,
// the EMPLOYEE scoped surface (Sunny, 2026-10-14: scoped surfaces in the
// employee portal — never the admin doors; gate semantics applied on the
// employee side via src/lib/employee/module-gate.ts).
//
// WHO IT IS FOR: staff holding the 'refunds_disputes' assignment who
// answer customers about money already in motion — was my refund
// processed, what is the state of that chargeback. The stores are
// commerce_refunds and commerce_disputes, the same rows the admin
// refunds face reads.
//
// GATE: a crm_staff row in the resolved tenant + a 'refunds_disputes'
// grant at read or above ('owner' staff = full). No grant → 403.
//
// WRITE LEGS (BL-12): the tree's Refunds flow — Issue → Approve →
// Reject — now runs on this surface too, under the module gate:
//   ISSUE (POST, write): mirrors the manual path of /api/admin/refunds
//   statement for statement, including the approval policy
//   (policy_settings refunds.approval_required_above_cents): below the
//   threshold the refund completes at issue (ledger row + GL, or a
//   real store credit for the store_credit method); at/above it, the
//   refund lands 'requires_approval' and NO money moves until an
//   approver acts. The processor (Stripe) path is not replicated —
//   processor references are not carried on this surface; a card
//   refund to the original payment stays with the register/admin
//   Stripe path, as before.
//   APPROVE / REJECT (POST /refunds-disputes/[id], full): mirror the
//   finance approve_refund / reject_refund actions — approval moves
//   the held money (ledger row or store credit created at approval,
//   GL Dr 4000 / Cr 1000 cash or Cr 2310 store credit); rejection
//   requires a reason and moves nothing.
// Disputes stay read-only here: they are processor cases and no
// employee act on them exists in the tree (respond/accept run on the
// admin finance actions).
//
// FIELD SET: refund/dispute numbers, amounts, reasons, statuses,
// method, created/processed/opened/responded/resolved dates, the
// customer email the sale carries, whether a refund awaits approval.
// Deliberately NOT carried: processor references, created_by /
// approver identities, RMA internals, and every audit internal.
// Vocabularies are the live CHECKs (refunds: pending / requires_approval
// / approved / rejected / processing / completed / failed / cancelled /
// void; disputes: open / under_review / won / lost / accepted).
// Tenant is a WHERE predicate in every statement.
// ============================================================================

const MODULE_CODE = "refunds_disputes";

const ilikeLiteral = (s: string) => `%${s.replace(/[%_\\]/g, "\\$&")}%`;

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Refunds & Disputes area is not assigned to you. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const q = (searchParams.get("q") || "").trim();

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const params: unknown[] = [tenant];
      let refundWhere = "r.tenant_id = $1";
      let disputeWhere = "d.tenant_id = $1";
      if (q) {
        params.push(ilikeLiteral(q));
        const p = `$${params.length}`;
        refundWhere += ` AND (r.refund_number ILIKE ${p} OR r.reason ILIKE ${p}
                          OR s.metadata->>'customer_email' ILIKE ${p})`;
        disputeWhere += ` AND (d.dispute_number ILIKE ${p} OR d.reason ILIKE ${p})`;
      }

      const refunds = await client.query(
        `SELECT r.id::text AS id, r.refund_number, r.amount::float8 AS amount,
                r.reason, r.reason_code, r.status, r.refund_method,
                r.requires_approval, r.created_at, r.processed_at,
                (r.store_credit_id IS NOT NULL) AS as_store_credit,
                s.metadata->>'customer_email' AS customer_email
           FROM public.commerce_refunds r
           LEFT JOIN public.commerce_sales s ON s.id = r.sale_id AND s.tenant_id = r.tenant_id
          WHERE ${refundWhere}
          ORDER BY r.created_at DESC
          LIMIT 200`,
        params,
      );

      const disputes = await client.query(
        `SELECT d.id::text AS id, d.dispute_number, d.reason, d.status,
                d.amount::float8 AS amount, d.opened_at, d.responded_at, d.resolved_at,
                (SELECT p.payment_number FROM public.commerce_payments p
                  WHERE p.id = d.payment_id AND p.tenant_id = d.tenant_id) AS payment_number
           FROM public.commerce_disputes d
          WHERE ${disputeWhere}
          ORDER BY d.opened_at DESC NULLS LAST
          LIMIT 200`,
        params,
      );

      const summary = await client.query(
        `SELECT (SELECT COUNT(*)::int FROM public.commerce_refunds
                  WHERE tenant_id = $1 AND status IN ('pending','requires_approval','processing')) AS refunds_open,
                (SELECT COALESCE(SUM(amount), 0)::float8 FROM public.commerce_refunds
                  WHERE tenant_id = $1 AND status = 'completed') AS refunds_completed_total,
                (SELECT COUNT(*)::int FROM public.commerce_disputes
                  WHERE tenant_id = $1 AND status IN ('open','under_review')) AS disputes_open`,
        [tenant],
      );

      // Customer picker for the issue form (store-credit refunds name
      // their customer; manual refunds may), write level and above.
      let customers: unknown[] = [];
      if (levelAtLeast(gate.level, "write")) {
        const cu = await client.query(
          `SELECT c.id::text AS id,
                  NULLIF(trim(COALESCE(c.first_name,'') || ' ' || COALESCE(c.last_name,'')), '') AS name,
                  c.email
             FROM public.crm_customers c
            WHERE c.tenant_id = $1
            ORDER BY c.first_name, c.last_name
            LIMIT 200`,
          [tenant],
        );
        customers = cu.rows;
      }

      return NextResponse.json({
        refunds: refunds.rows,
        disputes: disputes.rows,
        summary: summary.rows[0],
        accessLevel: gate.level,
        customers,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/refunds-disputes GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load refunds & disputes" }, { status: 500 });
  }
}

// ---------------------------------------------------------------------------
// POST — issue a refund (BL-12). Gate: 'refunds_disputes' write. Mirrors
// the manual path of POST /api/admin/refunds: the approval policy runs
// FIRST (policy_settings scope 'refunds', key
// 'approval_required_above_cents', default 10000); amounts at/above
// the threshold are recorded 'requires_approval' with NO ledger row,
// NO credit and NO GL until a full-level approver acts on [id].
// Manual refunds complete against the tenant's manual ledger method
// (the admin fallback chain: manual_cash first, then any cash-type
// method); store-credit refunds create the credit here via a direct
// insert on the RESOLVED tenant (commerce_store_credits.customer_id is
// NOT NULL, so a store-credit refund names its customer — and one that
// would be held for approval is refused here, because a held refund
// cannot yet name the credit's customer on this surface).
// ---------------------------------------------------------------------------
export async function POST(req: NextRequest) {
  const payload = await req.json().catch(() => null);
  const userId = await employeeUserId(payload?.user_id);
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const amount = Number(payload?.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ error: "amount (dollars) is required" }, { status: 400 });
  }
  const method = String(payload?.method || "manual").trim().toLowerCase();
  if (method !== "manual" && method !== "store_credit") {
    return NextResponse.json(
      { error: "method must be 'manual' or 'store_credit' (a refund to the original card runs on the register/admin Stripe path)" },
      { status: 400 },
    );
  }
  const reason = String(payload?.reason || "").trim() || null;
  const reference = String(payload?.reference || "").trim() || null;
  const customerId = isUuid(String(payload?.customer_id || ""))
    ? String(payload.customer_id)
    : null;
  const amountCents = Math.round(amount * 100);

  try {
    const glEntries: Array<{ entryType: string; description: string; lines: Array<{ accountCode: string; debit: number; credit: number }>; referenceType: string; referenceId: string }> = [];
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "write")) return notAssigned();
      const actor = gate.staffId;

      if (customerId) {
        const cu = await client.query(
          `SELECT id FROM public.crm_customers WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
          [tenant, customerId],
        );
        if (!cu.rows[0]) {
          return NextResponse.json({ error: "Customer not found" }, { status: 404 });
        }
      }

      // The approval policy, read exactly as the admin route reads it.
      const pol = await client.query(
        `SELECT value FROM public.policy_settings
          WHERE tenant_id = $1 AND scope = 'refunds' AND key = 'approval_required_above_cents'
          LIMIT 1`,
        [tenant],
      ).catch(() => ({ rows: [] as any[] }));
      // The key names its unit: the value IS cents (default 10000 =
      // $100), read exactly as the admin route reads it.
      const thresholdRaw = Number((pol.rows[0] as any)?.value ?? 10000);
      const thresholdCents = Number.isFinite(thresholdRaw) ? thresholdRaw : 10000;
      const requiresApproval = thresholdCents > 0 && amountCents >= thresholdCents;

      if (method === "store_credit") {
        if (!customerId) {
          return NextResponse.json(
            { error: "A store-credit refund needs its customer (the credit is issued to them)." },
            { status: 400 },
          );
        }
        if (requiresApproval) {
          return NextResponse.json(
            {
              error:
                `This refund is $${(amountCents / 100).toFixed(2)}, at or above the $${(thresholdCents / 100).toFixed(2)} approval threshold. A store-credit refund this size runs through the admin refund queue, where the approval names the credit's customer.`,
            },
            { status: 400 },
          );
        }
      }

      void actor;
      const refundNumber = `RFN-${Date.now().toString(36).toUpperCase()}`;
      await client.query("BEGIN");
      try {
        let ledgerPaymentId: string | null = null;
        let storeCreditId: string | null = null;

        if (!requiresApproval && method === "manual") {
          // The admin refundLedgerFields chain, verbatim: the tenant's
          // manual-cash method first, then any cash-type, then any
          // active method. payment_number + payment_method_id are NOT
          // NULL on the ledger.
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
               (tenant_id, payment_number, payment_method_id, customer_id, amount, status, currency, external_reference, created_at)
             VALUES ($1::uuid, $2, $3::uuid, $4, $5::numeric, 'refunded', 'USD', $6, now()) RETURNING id::text`,
            [
              tenant,
              `PAY-${Date.now().toString(36).toUpperCase()}`,
              methodRow.id,
              customerId,
              amount.toFixed(2),
              reference || `manual_refund_${reason || "refund"}`,
            ],
          );
          ledgerPaymentId = String((payIns.rows[0] as any).id);
        }

        if (!requiresApproval && method === "store_credit" && customerId) {
          const scIns = await client.query(
            `INSERT INTO public.commerce_store_credits
               (id, tenant_id, credit_number, customer_id, original_amount, balance, currency, status, issued_at)
             VALUES (gen_random_uuid(), $1::uuid, $2, $3, $4::numeric, $4::numeric, 'USD', 'active', now())
             RETURNING id::text`,
            [tenant, `SC-${Date.now().toString(36).toUpperCase()}`, customerId, amount.toFixed(2)],
          );
          storeCreditId = String((scIns.rows[0] as any).id);
        }

        const ins = await client.query(
          `INSERT INTO public.commerce_refunds
             (id, tenant_id, refund_number, payment_id, store_credit_id, amount, reason, status,
              refund_method, requires_approval, created_at, processed_at)
           VALUES (gen_random_uuid(), $1::uuid, $2, $3::uuid, $4::uuid, $5::numeric, $6,
                   $7, $8, $9, now(), $10)
           RETURNING id::text AS id`,
          [
            tenant, refundNumber, ledgerPaymentId, storeCreditId, amount.toFixed(2),
            reason,
            requiresApproval ? "requires_approval" : "completed",
            method === "store_credit" ? "store_credit" : "manual",
            requiresApproval,
            requiresApproval ? null : new Date().toISOString(),
          ],
        );
        const refundId = String((ins.rows[0] as any).id);
        await client.query("COMMIT");

        if (!requiresApproval) {
          glEntries.push({
            entryType: "refund",
            description: method === "store_credit" ? "Refund (store credit)" : "Refund (manual)",
            lines:
              method === "store_credit"
                ? [
                    { accountCode: "4000", debit: amount, credit: 0 },
                    { accountCode: "2310", debit: 0, credit: amount },
                  ]
                : [
                    { accountCode: "4000", debit: amount, credit: 0 },
                    { accountCode: "1000", debit: 0, credit: amount },
                  ],
            referenceType: "refund",
            referenceId: refundId,
          });
        }
        return NextResponse.json(
          {
            ok: true,
            refundId,
            refundNumber,
            status: requiresApproval ? "requires_approval" : "completed",
            requiresApproval,
          },
          { status: 201 },
        );
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      }
    });
    if (out) {
      for (const entry of glEntries) {
        await postEmployeeGl(resolveTenantId(req), { source: entry.entryType, sourceId: entry.referenceId, reference: entry.referenceType, memo: entry.description, lines: entry.lines }).catch((e) =>
          console.error("[employee refunds GL]", e.message),
        );
      }
    }
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/refunds-disputes POST]", e.message);
    return NextResponse.json({ error: e.message || "Failed to issue the refund" }, { status: 500 });
  }
}
