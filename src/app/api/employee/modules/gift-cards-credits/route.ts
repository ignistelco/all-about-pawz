import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import {
  levelAtLeast,
  resolveEmployeeModule,
} from "@/lib/employee/module-gate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/employee/modules/gift-cards-credits — §7.7 Gift Cards &
// Credits, the EMPLOYEE scoped surface (Sunny, 2026-10-14: scoped
// surfaces in the employee portal — never the admin doors; gate
// semantics applied on the employee side via
// src/lib/employee/module-gate.ts).
//
// WHO IT IS FOR: front-desk staff holding the 'gift_cards_credits'
// assignment — the desk's balance questions: what is left on this card,
// what credit does this customer hold. The stores are
// commerce_gift_cards and commerce_store_credits, the same rows the
// admin gift-cards face reads; the summary carries the designed
// dashboard figures (active card balance, credits outstanding) from the
// original tree's Gift Cards & Credits section. Search by card or
// credit number IS the tree's Check Card Balance act.
//
// GATE: a crm_staff row in the resolved tenant + a 'gift_cards_credits'
// grant at read or above ('owner' staff = full). No grant → 403.
//
// READ-ONLY, BY CENSUS: issuing, adding value, redeeming, and
// converting are register acts — they run through the POS / register
// machinery (a sale settles them), and the lifecycle verbs on the admin
// finance actions (deactivate / reactivate / expire / transfer /
// replace) are admin substance; the live gift-card status CHECK does
// not even carry a 'deactivated' value (active / redeemed /
// partially_redeemed / expired / cancelled / replaced / converted).
// This surface reports balances truthfully and moves no value.
//
// FIELD SET: card/credit numbers, format, initial value, balance,
// status, issued / expires / last used, recipient + holder names for
// cards, customer name for credits. Deliberately NOT carried:
// recipient email/phone, sender internals, design ids, conversion /
// replacement chains, and every audit internal. Credits vocabulary is
// the live CHECK (active / partially_used / used / expired / revoked).
// Tenant is a WHERE predicate in every statement.
// ============================================================================

const MODULE_CODE = "gift_cards_credits";

const ilikeLiteral = (s: string) => `%${s.replace(/[%_\\]/g, "\\$&")}%`;

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Gift Cards & Credits area is not assigned to you. Management sets the areas in each person's role.",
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
      let cardWhere = "gc.tenant_id = $1";
      let creditWhere = "sc.tenant_id = $1";
      if (q) {
        params.push(ilikeLiteral(q));
        const p = `$${params.length}`;
        cardWhere += ` AND (gc.card_number ILIKE ${p} OR gc.recipient_name ILIKE ${p}
                        OR EXISTS (SELECT 1 FROM public.crm_customers c
                                    WHERE c.id = gc.holder_customer_id AND c.tenant_id = gc.tenant_id
                                      AND (c.first_name ILIKE ${p} OR c.last_name ILIKE ${p} OR c.email ILIKE ${p})))`;
        creditWhere += ` AND (sc.credit_number ILIKE ${p}
                          OR EXISTS (SELECT 1 FROM public.crm_customers c
                                      WHERE c.id = sc.customer_id AND c.tenant_id = sc.tenant_id
                                        AND (c.first_name ILIKE ${p} OR c.last_name ILIKE ${p} OR c.email ILIKE ${p})))`;
      }

      const summary = await client.query(
        `SELECT (SELECT COALESCE(SUM(balance), 0)::float8 FROM public.commerce_gift_cards
                  WHERE tenant_id = $1 AND status IN ('active','partially_redeemed')) AS card_balance_outstanding,
                (SELECT COUNT(*)::int FROM public.commerce_gift_cards
                  WHERE tenant_id = $1 AND status IN ('active','partially_redeemed')) AS cards_active,
                (SELECT COALESCE(SUM(balance), 0)::float8 FROM public.commerce_store_credits
                  WHERE tenant_id = $1 AND status IN ('active','partially_used')) AS credits_outstanding,
                (SELECT COUNT(*)::int FROM public.commerce_store_credits
                  WHERE tenant_id = $1 AND status IN ('active','partially_used')) AS credits_active`,
        [tenant],
      );

      const cards = await client.query(
        `SELECT gc.id::text AS id, gc.card_number, gc.card_format,
                gc.initial_value::float8 AS initial_value, gc.balance::float8 AS balance,
                gc.status, gc.issued_at, gc.expires_at, gc.last_used_at,
                gc.recipient_name,
                NULLIF(trim(COALESCE(h.first_name,'') || ' ' || COALESCE(h.last_name,'')), '') AS holder_name
           FROM public.commerce_gift_cards gc
           LEFT JOIN public.crm_customers h
             ON h.id = gc.holder_customer_id AND h.tenant_id = gc.tenant_id
          WHERE ${cardWhere}
          ORDER BY gc.issued_at DESC NULLS LAST
          LIMIT 200`,
        params,
      );

      const credits = await client.query(
        `SELECT sc.id::text AS id, sc.credit_number,
                sc.original_amount::float8 AS original_amount, sc.balance::float8 AS balance,
                sc.status, sc.issued_at, sc.expires_at,
                NULLIF(trim(COALESCE(c.first_name,'') || ' ' || COALESCE(c.last_name,'')), '') AS customer_name,
                c.email AS customer_email
           FROM public.commerce_store_credits sc
           LEFT JOIN public.crm_customers c
             ON c.id = sc.customer_id AND c.tenant_id = sc.tenant_id
          WHERE ${creditWhere}
          ORDER BY sc.issued_at DESC NULLS LAST
          LIMIT 200`,
        params,
      );

      return NextResponse.json({
        cards: cards.rows,
        credits: credits.rows,
        summary: summary.rows[0],
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/gift-cards-credits GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load gift cards & credits" }, { status: 500 });
  }
}
