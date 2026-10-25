import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";
import { deriveSellerPayoutDelay } from "@/lib/sellers/payout-delay";
import { resolveSellerConnectState } from "@/lib/sellers/connect";
import { listSellerSettlements } from "@/lib/settlement/settlement";

export const dynamic = "force-dynamic";

// GET /api/seller/payments — the seller's money surfaces (data graph E):
// wallet balances, payouts the platform scheduled/paid (E1), statements,
// tax documents issued to the seller (E3), their payout methods, and the
// tenant's published fee schedules (E2 — seller_fee_schedules are keyed by
// tenant + category, not by seller; the seller reads the schedule that
// applies to them), and the seller_wallet_transactions ledger behind the
// wallet (§8.2 — written by the accrual engine as 'earnings' and by the
// admin A5 hold/release actions as 'hold' / 'hold_release').
// Money columns on seller_* tables are dollars.
//
// `connect` is the seller's Stripe Connect state (seller_stripe_accounts,
// written by lib/sellers/connect.ts): the rail payouts actually execute
// on. The Methods and Payouts surfaces render it so a seller can see —
// before requesting anything — whether an approved payout can be sent.
export async function GET() {
  const denied = await sellerSectionGuard("payments");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const [wallet, walletTransactions, payouts, statements, taxDocuments, methods, fees, disputes, settlements] = await Promise.all([
        scopedRows(c, "seller_wallets", sellerId),
        // sellerScopedRows passes orderBy through verbatim (its default is
        // already "created_at DESC"), so the ledger reads newest first.
        scopedRows(c, "seller_wallet_transactions", sellerId, "created_at DESC"),
        scopedRows(c, "seller_payouts", sellerId),
        scopedRows(c, "seller_statements", sellerId),
        scopedRows(c, "seller_tax_documents", sellerId),
        scopedRows(c, "seller_payment_methods", sellerId),
        c.query(
          `SELECT f.id, f.category_id, f.fee_type, f.rate, f.flat_amount,
                  f.effective_from, f.effective_to, cat.name AS category_name
             FROM public.seller_fee_schedules f
             LEFT JOIN public.seller_catalog_categories cat ON cat.id = f.category_id
            WHERE f.tenant_id = $1
              AND (f.effective_to IS NULL OR f.effective_to >= CURRENT_DATE)
            ORDER BY f.fee_type ASC, cat.name ASC NULLS FIRST`,
          [tenant],
        ).then((r) => r.rows),
        // Payment disputes (chargebacks) on the seller's orders — the
        // seller responds with evidence on the Returns → Disputes
        // surface; the count is surfaced here so the H.8 leaf is
        // reachable from Payments, where the tree puts it.
        scopedRows(c, "seller_disputes", sellerId, "created_at DESC"),
        // Per-order settlements (contract step 11): the seller's
        // share of every finalized order — gross / commission / net,
        // the settlement state, and refund reversals against it.
        // Probe-guarded in the reader: [] until migration 20261197
        // is applied, never an error on this surface. Amounts are
        // named *_cents (the settlement store's unit), unlike the
        // dollar money columns above.
        listSellerSettlements(c as any, tenant, sellerId).catch(() => []),
      ]);
      const connect = await resolveSellerConnectState(c, tenant, sellerId);
      return {
        wallet: wallet[0] || null,
        walletTransactions,
        payouts,
        statements,
        taxDocuments,
        methods,
        fees,
        disputes,
        settlements,
        connect,
      };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load payments" },
      { status: 500 },
    );
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function money(v: unknown): number {
  const n = typeof v === "string" ? Number(v) : (v as number);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

// POST /api/seller/payments — the seller's own money writes:
//   { action: "request_payout", amount? }  (H.2) — record a payout
//     request against the wallet's AVAILABLE balance. The request lands
//     as a seller_payouts row in 'pending' — the same review queue the
//     accrual engine's payouts enter (admin E1 desk approves, then the
//     payout-execution module moves the money via Stripe Connect). The
//     amount may not exceed the wallet balance minus what open payouts
//     (pending / approved / on_hold) already commit: a payout is never
//     promised twice against the same dollars. scheduled_at follows the
//     seller's recorded payout-delay policy; with no policy configured
//     it stays NULL and the response says so — no delay is invented.
//   { action: "set_default_method", method_id }  (H.5) — make one of
//     the seller's own active methods the default payout destination.
//   { action: "update_bank", bank_name, account_last4 }  (H.6) —
//     replace the payout bank account. Only the last four digits are
//     ever stored (the platform's standing rule); the new account
//     becomes the default, exactly as the onboarding bank step records
//     it — against the live seller_payment_methods columns
//     (method_type / brand / last4), which the onboarding writer does
//     not (it still names the pre-rename type/label columns — flagged
//     to the onboarding cluster; this route is the working path).
// Every write is audit-logged in the same transaction scope.
export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("payments");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action || "");
    const ipAddress = requestIp(req);

    if (action === "request_payout") {
      const out = await withPg(async (c) => {
        const wRes = await c.query(
          `SELECT id, balance::float AS balance FROM public.seller_wallets
            WHERE tenant_id = $1 AND seller_id = $2::uuid LIMIT 1`,
          [tenant, sellerId],
        );
        const wallet = wRes.rows[0] as Record<string, unknown> | undefined;
        if (!wallet) {
          return { error: "You don't have a seller wallet yet — it is created when your first sale settles.", status: 409 } as const;
        }
        const committedRes = await c.query(
          `SELECT COALESCE(SUM(amount), 0)::float AS committed
             FROM public.seller_payouts
            WHERE tenant_id = $1 AND seller_id = $2::uuid
              AND status IN ('pending', 'approved', 'on_hold')`,
          [tenant, sellerId],
        );
        const balance = money(wallet.balance);
        const committed = money(committedRes.rows[0]?.committed);
        const available = money(balance - committed);
        if (available <= 0) {
          return {
            error: committed > 0
              ? `Your available balance of $${balance.toFixed(2)} is already committed to open payouts — there is nothing further to request right now.`
              : "Your wallet has no available balance to pay out yet.",
            status: 409,
          } as const;
        }
        let amount = available;
        if (body.amount !== undefined && body.amount !== null && body.amount !== "") {
          amount = money(body.amount);
          if (!(amount > 0)) return { error: "amount must be a positive dollar amount", status: 400 } as const;
          if (amount > available) {
            return {
              error: `That exceeds the amount available to request ($${available.toFixed(2)} after open payouts).`,
              status: 400,
            } as const;
          }
        }
        const methodRes = await c.query(
          `SELECT id FROM public.seller_payment_methods
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND status = 'active'
            ORDER BY is_default DESC, created_at DESC LIMIT 1`,
          [tenant, sellerId],
        );
        const delay = await deriveSellerPayoutDelay(c, tenant, sellerId);
        const ins = await c.query(
          `INSERT INTO public.seller_payouts
             (tenant_id, seller_id, amount, status, payout_method_id, scheduled_at)
           VALUES ($1, $2::uuid, $3, 'pending', $4::uuid,
                   CASE WHEN $5::int IS NULL THEN NULL
                        ELSE now() + ($5::int || ' days')::interval END)
           RETURNING id, amount::float AS amount, status, scheduled_at, payout_method_id, created_at`,
          [tenant, sellerId, amount, methodRes.rows[0]?.id ?? null, delay.delayDays],
        );
        const payout = ins.rows[0] as Record<string, unknown>;
        await writeSellerAudit(c, {
          tenantId: tenant,
          sellerId,
          actorId: null,
          actorType: "seller",
          action: "payout.requested",
          entityType: "seller_payout",
          entityId: String(payout.id),
          afterState: {
            amount,
            available_at_request: available,
            delay_days: delay.delayDays,
            delay_source: delay.source,
            payout_method_id: methodRes.rows[0]?.id ?? null,
          },
          ipAddress,
        });
        return { payout, delayDays: delay.delayDays, delaySource: delay.source };
      });
      if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
      if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
      return NextResponse.json({ ok: true, ...out }, { status: 201 });
    }

    if (action === "set_default_method") {
      const methodId = String(body.method_id || "");
      if (!UUID_RE.test(methodId)) {
        return NextResponse.json({ error: "method_id must be a payment method id" }, { status: 400 });
      }
      const out = await withPg(async (c) => {
        const mRes = await c.query(
          `SELECT id, method_type, brand, last4, status FROM public.seller_payment_methods
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid LIMIT 1`,
          [tenant, sellerId, methodId],
        );
        const method = mRes.rows[0] as Record<string, unknown> | undefined;
        if (!method) return { error: "That payment method is not on your account.", status: 404 } as const;
        if (String(method.status || "active") !== "active") {
          return { error: "An inactive payment method can't be the default.", status: 409 } as const;
        }
        // The default is the PAYOUT destination, and the only payout
        // rail is a bank transfer (Connect — census G.4/G.6/G.8): a
        // card or PayPal record can be on file, but it can never
        // receive a payout, so it can never be the default. Refuse
        // here rather than letting the surface name a destination
        // payouts can't reach.
        if (!/bank|ach/i.test(String(method.method_type || ""))) {
          return {
            error: "Only a bank account can be the default payout method — payouts are sent by bank transfer. A card or PayPal record stays on file, but it can't receive payouts.",
            status: 409,
          } as const;
        }
        await c.query(
          `UPDATE public.seller_payment_methods SET is_default = false, updated_at = now()
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND is_default = true`,
          [tenant, sellerId],
        );
        const upd = await c.query(
          `UPDATE public.seller_payment_methods SET is_default = true, updated_at = now()
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid
            RETURNING id, method_type, brand, last4, is_default`,
          [tenant, sellerId, methodId],
        );
        const row = upd.rows[0] as Record<string, unknown>;
        await writeSellerAudit(c, {
          tenantId: tenant,
          sellerId,
          actorId: null,
          actorType: "seller",
          action: "payment_method.default_changed",
          entityType: "seller_payment_method",
          entityId: String(row.id),
          afterState: { method_type: row.method_type, brand: row.brand, last4: row.last4 },
          ipAddress,
        });
        return { method: row };
      });
      if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
      if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
      return NextResponse.json({ ok: true, ...out });
    }

    if (action === "update_bank") {
      const bankName = String(body.bank_name || "").trim().slice(0, 200);
      const last4 = String(body.account_last4 || "").replace(/\D/g, "").slice(-4);
      if (!bankName) {
        return NextResponse.json({ error: "bank_name is required" }, { status: 400 });
      }
      if (!/^\d{4}$/.test(last4)) {
        return NextResponse.json({ error: "account_last4 must be the account's last four digits" }, { status: 400 });
      }
      const out = await withPg(async (c) => {
        // Re-saving the account already on file must not stack a
        // duplicate method row: the identical default is kept as-is.
        const existing = await c.query(
          `SELECT id FROM public.seller_payment_methods
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND is_default = true
              AND method_type = 'bank' AND last4 = $3 AND brand = $4
            LIMIT 1`,
          [tenant, sellerId, last4, bankName],
        );
        if (existing.rows[0]) {
          return { method: { id: String(existing.rows[0].id), unchanged: true } };
        }
        await c.query(
          `UPDATE public.seller_payment_methods SET is_default = false, updated_at = now()
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND is_default = true`,
          [tenant, sellerId],
        );
        const ins = await c.query(
          `INSERT INTO public.seller_payment_methods
             (tenant_id, seller_id, method_type, brand, last4, is_default, status)
           VALUES ($1, $2::uuid, 'bank', $3, $4, true, 'active')
           RETURNING id, method_type, brand, last4, is_default, status`,
          [tenant, sellerId, bankName, last4],
        );
        const row = ins.rows[0] as Record<string, unknown>;
        await writeSellerAudit(c, {
          tenantId: tenant,
          sellerId,
          actorId: null,
          actorType: "seller",
          action: "payment_method.bank_updated",
          entityType: "seller_payment_method",
          entityId: String(row.id),
          afterState: { method_type: "bank", brand: bankName, last4, is_default: true },
          ipAddress,
        });
        return { method: row };
      });
      if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
      return NextResponse.json({ ok: true, ...out }, { status: 201 });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Payments action failed" },
      { status: 500 },
    );
  }
}
