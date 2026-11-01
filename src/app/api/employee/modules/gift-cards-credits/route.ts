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
// WRITE LEGS (BL-12): the counter acts the tree names for this
// module now run here, mirroring the admin finance actions statement
// for statement (issue_gift_card / redeem_gift_card / add_value /
// issue_store_credit / the generic redeem):
//   POST (write) { action: 'issue_card' }  — a new card (GC number,
//     balance = initial value, GL giftcard_issue Dr 1000 / Cr 2310);
//   POST (write) { action: 'issue_credit' } — a new store credit for
//     a named customer, inserted directly on the RESOLVED tenant (the
//     shared issueStoreCredit helper binds the env tenant and is never
//     used on employee routes), GL store_credit_issued Dr 1000 /
//     Cr 2310;
//   POST /gift-cards-credits/[id] (write) { kind, action } — redeem a
//     card or a credit (the balance/status guard rides IN the UPDATE,
//     exactly as the finance redeem; GL Dr 2310 / Cr 4000) and
//     add_value to a card (GL giftcard_add_value Dr 1000 / Cr 2310).
// The lifecycle verbs that remain admin substance (deactivate /
// reactivate / expire / transfer / replace / convert) stay there; the
// live gift-card status CHECK carries no 'deactivated' value (active /
// redeemed / partially_redeemed / expired / cancelled / replaced /
// converted).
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

      // Customer picker for the issue forms, write level and above.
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
        cards: cards.rows,
        credits: credits.rows,
        summary: summary.rows[0],
        accessLevel: gate.level,
        customers,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/gift-cards-credits GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load gift cards & credits" }, { status: 500 });
  }
}

// ---------------------------------------------------------------------------
// POST — issue a gift card or a store credit (BL-12). Gate:
// 'gift_cards_credits' write. Mirrors the finance issue_gift_card /
// issue_store_credit statements on the resolved tenant.
// ---------------------------------------------------------------------------
export async function POST(req: NextRequest) {
  const payload = await req.json().catch(() => null);
  const userId = await employeeUserId(payload?.user_id);
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const action = String(payload?.action || "").trim().toLowerCase();
  if (action !== "issue_card" && action !== "issue_credit") {
    return NextResponse.json({ error: "action must be 'issue_card' or 'issue_credit'" }, { status: 400 });
  }
  const amount = Number(payload?.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ error: "amount (dollars) greater than zero is required" }, { status: 400 });
  }

  try {
    const glEntries: Array<{ entryType: string; description: string; lines: Array<{ accountCode: string; debit: number; credit: number }>; referenceType: string; referenceId: string }> = [];
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "write")) return notAssigned();

      const customerId = String(payload?.customer_id || "");
      const hasCustomer = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(customerId);
      if (hasCustomer) {
        const cu = await client.query(
          `SELECT id FROM public.crm_customers WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
          [tenant, customerId],
        );
        if (!cu.rows[0]) {
          return NextResponse.json({ error: "Customer not found" }, { status: 404 });
        }
      }

      if (action === "issue_card") {
        const recipientName = String(payload?.recipient_name || "").trim() || null;
        const recipientEmail = String(payload?.recipient_email || "").trim() || null;
        const cardNumber = `GC-${Date.now().toString(36).toUpperCase()}`;
        // The desk's read joins the holder via holder_customer_id; the
        // finance insert writes customer_id. A counter issue names the
        // same customer in both unless a recipient is given (a gift —
        // then the recipient is the holder in name only).
        await client.query(
          `INSERT INTO public.commerce_gift_cards
             (id, tenant_id, card_number, customer_id, holder_customer_id, initial_value, balance, currency, status,
              issued_at, recipient_name, recipient_email)
           VALUES (gen_random_uuid(), $1, $2, $3::uuid, $3::uuid, $4, $4, 'USD', 'active', now(), $5, $6)`,
          [tenant, cardNumber, hasCustomer ? customerId : null, amount, recipientName, recipientEmail],
        );
        glEntries.push({
          entryType: "giftcard_issue",
          description: `Gift card ${cardNumber} issued: $${amount}`,
          lines: [
            { accountCode: "1000", debit: amount, credit: 0 },
            { accountCode: "2310", debit: 0, credit: amount },
          ],
          referenceType: "gift_card",
          referenceId: cardNumber,
        });
        return NextResponse.json({ ok: true, cardNumber, initialBalance: amount }, { status: 201 });
      }

      // issue_credit — the credit's customer is required
      // (commerce_store_credits.customer_id is NOT NULL, FK to
      // crm_customers).
      if (!hasCustomer) {
        return NextResponse.json(
          { error: "A store credit names its customer — pick one." },
          { status: 400 },
        );
      }
      const expiresRaw = String(payload?.expires_at || "").trim();
      const expiresAt = /^\d{4}-\d{2}-\d{2}$/.test(expiresRaw) ? expiresRaw : null;
      const creditNumber = `SC-${Date.now().toString(36).toUpperCase()}`;
      await client.query(
        `INSERT INTO public.commerce_store_credits
           (id, tenant_id, credit_number, customer_id, original_amount, balance, currency, status, issued_at, expires_at)
         VALUES (gen_random_uuid(), $1, $2, $3::uuid, $4::numeric, $4::numeric, 'USD', 'active', now(), $5)`,
        [tenant, creditNumber, customerId, amount.toFixed(2), expiresAt],
      );
      glEntries.push({
        entryType: "store_credit_issued",
        description: `Store credit ${creditNumber} issued: $${amount}`,
        lines: [
          { accountCode: "1000", debit: amount, credit: 0 },
          { accountCode: "2310", debit: 0, credit: amount },
        ],
        referenceType: "store_credit",
        referenceId: creditNumber,
      });
      return NextResponse.json({ ok: true, creditNumber, amount }, { status: 201 });
    });
    if (out) {
      for (const entry of glEntries) {
        await postEmployeeGl(resolveTenantId(req), { source: entry.entryType, sourceId: entry.referenceId, reference: entry.referenceType, memo: entry.description, lines: entry.lines }).catch((e) =>
          console.error("[employee gift-cards GL]", e.message),
        );
      }
    }
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/gift-cards-credits POST]", e.message);
    return NextResponse.json({ error: e.message || "Failed to issue" }, { status: 500 });
  }
}
