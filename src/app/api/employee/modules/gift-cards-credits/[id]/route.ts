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
// /api/employee/modules/gift-cards-credits/[id] — the value acts on one
// card or credit (BL-12). Gate: 'gift_cards_credits' write. [id] is the
// card's or credit's id; the body's kind says which store.
//
//   POST { kind: 'card',   action: 'redeem',    amount } — mirrors the
//     finance redeem_gift_card: the guard (status active /
//     partially_redeemed AND balance >= amount) rides IN the UPDATE;
//     status derives to 'redeemed' / 'partially_redeemed'; GL
//     giftcard_redeem Dr 2310 / Cr 4000. No row updated → 422.
//   POST { kind: 'card',   action: 'add_value', amount } — mirrors
//     finance add_value: balance += amount on an active card; GL
//     giftcard_add_value Dr 1000 / Cr 2310.
//   POST { kind: 'credit', action: 'redeem',    amount } — the finance
//     generic redeem's credit leg: guard status active /
//     partially_used AND balance >= amount; status derives to 'used'
//     / 'partially_used'; GL store_credit_redeemed Dr 2310 / Cr 4000.
// TENANT: every statement is predicated on the resolved tenant.
// ============================================================================

const MODULE_CODE = "gift_cards_credits";

const isUuid = (v: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v || "");

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Gift Cards & Credits area is not assigned to you. Management sets the areas in each person's role.",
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
    return NextResponse.json({ error: "card/credit id required" }, { status: 400 });
  }
  const payload = await req.json().catch(() => null);
  const userId = await employeeUserId(payload?.user_id);
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const kind = String(payload?.kind || "").trim().toLowerCase();
  const action = String(payload?.action || "").trim().toLowerCase();
  if (kind !== "card" && kind !== "credit") {
    return NextResponse.json({ error: "kind must be 'card' or 'credit'" }, { status: 400 });
  }
  if (action !== "redeem" && action !== "add_value") {
    return NextResponse.json({ error: "action must be 'redeem' or 'add_value'" }, { status: 400 });
  }
  if (kind === "credit" && action === "add_value") {
    return NextResponse.json(
      { error: "Value is added to a customer's account by issuing a new credit (the desk's Issue credit act)." },
      { status: 400 },
    );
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

      if (kind === "card") {
        const cur = await client.query(
          `SELECT card_number, balance::float8 AS balance FROM public.commerce_gift_cards
            WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
          [tenant, id],
        );
        const card = cur.rows[0] as any;
        if (!card) {
          return NextResponse.json({ error: "Gift card not found" }, { status: 404 });
        }
        if (action === "redeem") {
          const upd = await client.query(
            `UPDATE public.commerce_gift_cards
                SET balance = balance - $1, last_used_at = now(),
                    status = CASE WHEN balance - $1 = 0 THEN 'redeemed' ELSE 'partially_redeemed' END
              WHERE id = $2::uuid AND tenant_id = $3 AND status IN ('active','partially_redeemed') AND balance >= $1
              RETURNING balance::float8 AS balance, status`,
            [amount, id, tenant],
          );
          if (!upd.rows[0]) {
            return NextResponse.json(
              { ok: false, error: "No active gift card with sufficient balance for that redemption" },
              { status: 422 },
            );
          }
          glEntries.push({
            entryType: "giftcard_redeem",
            description: `Gift card ${card.card_number} redeemed: $${amount}`,
            lines: [
              { accountCode: "2310", debit: amount, credit: 0 },
              { accountCode: "4000", debit: 0, credit: amount },
            ],
            referenceType: "gift_card",
            referenceId: String(card.card_number),
          });
          return NextResponse.json({ ok: true, balance: upd.rows[0].balance, status: upd.rows[0].status });
        }
        const upd = await client.query(
          `UPDATE public.commerce_gift_cards
              SET balance = balance + $1, last_used_at = now()
            WHERE id = $2::uuid AND tenant_id = $3 AND status IN ('active','partially_redeemed')
            RETURNING balance::float8 AS balance`,
          [amount, id, tenant],
        );
        if (!upd.rows[0]) {
          return NextResponse.json(
            { ok: false, error: "Card not found or not active — no value was added" },
            { status: 422 },
          );
        }
        glEntries.push({
          entryType: "giftcard_add_value",
          description: `Gift card ${card.card_number} topped up: $${amount}`,
          lines: [
            { accountCode: "1000", debit: amount, credit: 0 },
            { accountCode: "2310", debit: 0, credit: amount },
          ],
          referenceType: "gift_card",
          referenceId: String(card.card_number),
        });
        return NextResponse.json({ ok: true, balance: upd.rows[0].balance });
      }

      // credit redeem
      const cur = await client.query(
        `SELECT credit_number FROM public.commerce_store_credits
          WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
        [tenant, id],
      );
      const credit = cur.rows[0] as any;
      if (!credit) {
        return NextResponse.json({ error: "Store credit not found" }, { status: 404 });
      }
      const upd = await client.query(
        `UPDATE public.commerce_store_credits
            SET balance = balance - $1,
                status = CASE WHEN balance - $1 = 0 THEN 'used' ELSE 'partially_used' END
          WHERE id = $2::uuid AND tenant_id = $3 AND status IN ('active','partially_used') AND balance >= $1
          RETURNING balance::float8 AS balance, status`,
        [amount, id, tenant],
      );
      if (!upd.rows[0]) {
        return NextResponse.json(
          { ok: false, error: "Insufficient balance or the credit is not active — nothing was redeemed" },
          { status: 422 },
        );
      }
      glEntries.push({
        entryType: "store_credit_redeemed",
        description: `Store credit ${credit.credit_number} redeemed: $${amount}`,
        lines: [
          { accountCode: "2310", debit: amount, credit: 0 },
          { accountCode: "4000", debit: 0, credit: amount },
        ],
        referenceType: "store_credit",
        referenceId: String(credit.credit_number),
      });
      return NextResponse.json({ ok: true, balance: upd.rows[0].balance, status: upd.rows[0].status });
    });
    if (out) {
      for (const entry of glEntries) {
        await postEmployeeGl(resolveTenantId(req), { source: entry.entryType, sourceId: entry.referenceId, reference: entry.referenceType, memo: entry.description, lines: entry.lines }).catch((e) =>
          console.error("[employee gift-cards [id] GL]", e.message),
        );
      }
    }
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/gift-cards-credits/[id] POST]", e.message);
    return NextResponse.json({ error: e.message || "Failed to update the card/credit" }, { status: 500 });
  }
}
