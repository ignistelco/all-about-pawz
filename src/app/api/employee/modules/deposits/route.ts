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
// GET /api/employee/modules/deposits — §7.5 Deposits, the EMPLOYEE scoped
// surface's deposit registry (Sunny, 2026-10-14: scoped surfaces in the
// employee portal — never the admin doors; gate semantics applied on the
// employee side via src/lib/employee/module-gate.ts).
//
// WHO IT IS FOR: front-desk staff holding the 'deposits' assignment,
// answering the everyday deposit questions — whose deposit are we
// holding, how much, since when, and where did it land. The store is
// commerce_deposits, the escrow registry the admin Deposits face reads.
//
// GATE: a crm_staff row in the resolved tenant + a 'deposits' grant at
// read or above ('owner' staff = full). No grant → 403 and NO registry.
//
// WRITE LEGS (BL-12): POST collects a new deposit; POST on
// /deposits/[id] resolves one — apply to invoice, release, forfeit,
// refund. Each act mirrors the admin finance action of the same name
// (collect_deposit / apply_deposit_to_invoice / release_deposit /
// forfeit_deposit / refund_deposit in /api/admin/finance/actions)
// statement for statement, with the employee gate at write or above
// and the resolved tenant: crucially, the apply path flips the deposit
// + posts GL (Dr 2300 / Cr 1200) WITHOUT moving the invoice's
// deposit_paid counter — the canonical balance's input — exactly as
// the admin path does, so the two doors can never disagree about the
// same deposit or invoice. Past-due held deposits still resolve
// through the platform's own reconcile (the admin face runs it on
// read), never into limbo.
//
// FIELD SET: deposit number, customer name, pet name, amount, method,
// type, status, collected date, the invoice it applied to (number).
// Deliberately NOT carried: the raw notes payload (it carries booking
// internals), transfer internals, created_by, and every audit internal.
// Status vocabulary is the live CHECK (held / applied / released /
// forfeited / refunded); types booking / security / package_prepay /
// no_show_hold / other. Tenant is a WHERE predicate in every statement.
// ============================================================================

const MODULE_CODE = "deposits";

const ilikeLiteral = (s: string) => `%${s.replace(/[%_\\]/g, "\\$&")}%`;

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Deposits area is not assigned to you. Management sets the areas in each person's role.",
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
  const status = (searchParams.get("status") || "").trim();

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const params: unknown[] = [tenant];
      let where = "d.tenant_id = $1";
      if (status) {
        params.push(status);
        where += ` AND d.status = $${params.length}`;
      }
      if (q) {
        params.push(ilikeLiteral(q));
        const p = `$${params.length}`;
        where += ` AND (d.deposit_number ILIKE ${p}
                    OR EXISTS (SELECT 1 FROM public.crm_customers c
                                WHERE c.id = d.customer_id AND c.tenant_id = d.tenant_id
                                  AND (c.first_name ILIKE ${p} OR c.last_name ILIKE ${p} OR c.email ILIKE ${p})))`;
      }

      const summary = await client.query(
        `SELECT COUNT(*) FILTER (WHERE d.status = 'held')::int AS held_count,
                COALESCE(SUM(d.amount) FILTER (WHERE d.status = 'held'), 0)::float8 AS held_total,
                COUNT(*) FILTER (WHERE d.status = 'applied')::int AS applied_count,
                COUNT(*)::int AS total_count
           FROM public.commerce_deposits d
          WHERE d.tenant_id = $1`,
        [tenant],
      );

      const r = await client.query(
        `SELECT d.id::text AS id, d.deposit_number, d.amount::float8 AS amount,
                d.currency, d.method, d.status, d.deposit_type, d.collected_at,
                NULLIF(trim(COALESCE(c.first_name,'') || ' ' || COALESCE(c.last_name,'')), '') AS customer_name,
                c.email AS customer_email,
                p.name AS pet_name,
                (SELECT i.invoice_number FROM public.acct_ar_invoices i
                  WHERE i.id = d.applied_invoice_id AND i.tenant_id = d.tenant_id) AS applied_invoice_number
           FROM public.commerce_deposits d
           LEFT JOIN public.crm_customers c
             ON c.id = d.customer_id AND c.tenant_id = d.tenant_id
           LEFT JOIN public.crm_pets p
             ON p.id = d.pet_id AND p.tenant_id = d.tenant_id
          WHERE ${where}
          ORDER BY d.collected_at DESC NULLS LAST
          LIMIT 200`,
        params,
      );

      // Form pickers for callers at write or above: the customers a
      // deposit can be collected from, and the open invoices a held
      // deposit can be applied to (canonical balance still due).
      let customers: unknown[] = [];
      let openInvoices: unknown[] = [];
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
        const oi = await client.query(
          `SELECT i.id::text AS id, i.invoice_number,
                  (i.total - i.amount_paid - i.amount_credited - i.deposit_paid)::float8 AS balance_due
             FROM public.acct_ar_invoices i
            WHERE i.tenant_id = $1
              AND i.status IN ('posted','partially_paid','approved')
              AND (i.total - i.amount_paid - i.amount_credited - i.deposit_paid) > 0.005
            ORDER BY i.created_at DESC
            LIMIT 200`,
          [tenant],
        );
        openInvoices = oi.rows;
      }

      return NextResponse.json({
        deposits: r.rows,
        total: r.rows.length,
        summary: summary.rows[0],
        accessLevel: gate.level,
        customers,
        openInvoices,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/deposits GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load deposits" }, { status: 500 });
  }
}

// ============================================================================
// POST /api/employee/modules/deposits — COLLECT a deposit (§7.5 write
// leg, BL-12). { customer_id, amount, method?, deposit_type?,
// appointment_id? }
//
// Mirrors the finance collect_deposit action: the registry row lands
// 'held' with a DEP-<ts36> number, then GL Dr 1000 cash / Cr 2300
// customer deposits (best-effort after commit). The customer must be a
// real crm_customers row in the resolved tenant — a deposit is always
// collected FROM someone. deposit_type carries the registry's live
// vocabulary; anything else is a 400, never a silent default.
// ============================================================================

const DEPOSIT_TYPES = ["booking", "security", "package_prepay", "no_show_hold", "other"];

export async function POST(req: NextRequest) {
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
  const customerId = String(body.customer_id || "");
  if (!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(customerId)) {
    return NextResponse.json({ error: "A customer is required to collect a deposit" }, { status: 400 });
  }
  const amount = Math.round((parseFloat(String(body.amount ?? 0)) || 0) * 100) / 100;
  if (!(amount > 0)) {
    return NextResponse.json({ error: "A positive deposit amount is required" }, { status: 400 });
  }
  const method = String(body.method || "card").trim().slice(0, 40) || "card";
  const depositType = String(body.deposit_type || "booking").trim();
  if (!DEPOSIT_TYPES.includes(depositType)) {
    return NextResponse.json(
      { error: `Deposit type must be one of: ${DEPOSIT_TYPES.join(", ")}.` },
      { status: 400 },
    );
  }
  const appointmentId = String(body.appointment_id || "");
  const appointmentUuid = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(appointmentId)
    ? appointmentId
    : null;

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "write")) return notAssigned();

      const cust = await client.query(
        `SELECT id::text AS id FROM public.crm_customers
          WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
        [tenant, customerId],
      );
      if (!cust.rows[0]) {
        return NextResponse.json({ error: "Customer not found" }, { status: 400 });
      }

      const depNum = `DEP-${Date.now().toString(36).toUpperCase()}`;
      const ins = await client.query(
        `INSERT INTO public.commerce_deposits
           (id, tenant_id, deposit_number, customer_id, appointment_id, amount, currency,
            collected_at, method, status, deposit_type)
         VALUES (gen_random_uuid(), $1, $2, $3::uuid, $4::uuid, $5, 'USD', now(), $6, 'held', $7)
         RETURNING id::text AS id`,
        [tenant, depNum, customerId, appointmentUuid, amount, method, depositType],
      );
      const depositId = ins.rows[0]?.id;
      if (!depositId) {
        return NextResponse.json({ error: "Deposit could not be recorded — the deposit was not saved" }, { status: 500 });
      }

      const journalEntryId = await postEmployeeGl(tenant, {
        source: "deposit_collect",
        sourceId: depNum,
        memo: `Deposit ${depNum} collected at the desk: $${amount.toFixed(2)}`,
        lines: [
          { accountCode: "1000", debit: amount, credit: 0 },
          { accountCode: "2300", debit: 0, credit: amount },
        ],
      });

      return NextResponse.json(
        { ok: true, depositId, depositNumber: depNum, amount, status: "held", journalEntryId },
        { status: 201 },
      );
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/deposits POST]", e.message);
    return NextResponse.json({ error: e.message || "Failed to collect deposit" }, { status: 500 });
  }
}
