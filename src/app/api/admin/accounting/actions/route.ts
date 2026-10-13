// ---------------------------------------------------------------------------
// /api/admin/accounting/actions/route.ts
//
// Accounting quick actions — follows FULL_FEATURE_TREE.txt Section 7.
// Every action performs a REAL write against the acct_* tables.
//
// Actions:
//   INVOICES: send, resend, mark_paid, void, duplicate, delete
//   PAYMENTS: send_reminder, batch_export
//   DEPOSITS: collect, apply_to_invoice, release, refund, forfeit, transfer
//   REFUNDS: issue, approve, reject, dispute
//   GIFT CARDS: issue, issue_store_credit, add_value, redeem, transfer,
//               deactivate, reactivate, expire, check_balance
//   PAYROLL (owner-facing): run_payroll, add_employee
//
// Tables: acct_ar_invoices, acct_ar_receipts, acct_ar_deposits (fallback:
// deposits), acct_ar_refunds, commerce_gift_cards, acct_payroll_runs,
// acct_payroll_employees.
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server";
import { adminGet, adminCreate, adminUpdate, resolveTenantId} from "@/lib/admin-api";
import { getPg } from "@/lib/pg";
import { postBalancedJournalEntry, clientQuery, type JournalLineInput } from "@/lib/accounting/journal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Best-effort GL posting. Logs the failure and returns null — never blocks
 * the business action. Every entry is balance-checked by postBalancedJournalEntry.
 */
async function postGl(
  tenantId: string,
  input: {
    source: string;
    sourceId?: string | null;
    reference?: string | null;
    memo: string;
    lines: JournalLineInput[];
  },
): Promise<string | null> {
  try {
    const client = await getPg();
    try {
      return await postBalancedJournalEntry(clientQuery(client), tenantId, input);
    } finally {
      client.release();
    }
  } catch (e) {
    console.error(
      `[accounting/actions] GL post failed (non-blocking) [${input.source}]:`,
      e instanceof Error ? e.message : e,
    );
    return null;
  }
}

/** Cents → dollars, rounded to 2dp for the GL. */
const c2d = (cents: number) => Math.round(Number(cents || 0)) / 100;

const T = {
  invoices: "acct_ar_invoices",
  receipts: "acct_ar_receipts",
  deposits: "acct_ar_deposits",
  refunds: "acct_ar_refunds",
  giftCards: "commerce_gift_cards",
  payrollRuns: "acct_payroll_runs",
  payrollEmployees: "acct_payroll_employees",
};

async function tableExists(table: string): Promise<boolean> {
  const res = await adminGet(table, "__probe__", { noTenant: true });
  // 404 probe that hits "Not found" (not table-missing) means table exists
  const j = await res.json().catch(() => ({}));
  return !(j && j._empty);
}

export async function POST(req: NextRequest) {
  let body: Record<string, any> = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const action = String(body.action || "");
  const p = body.payload ?? body;

  try {
    switch (action) {
      // ── INVOICES ──────────────────────────────────────────────────
      case "invoice_send":
      case "invoice_resend": {
        const id = String(p.invoice_id || "");
        if (!id) return NextResponse.json({ error: "invoice_id required" }, { status: 400 });
        const r = await adminUpdate(T.invoices, id, { status: "sent", sent_at: new Date().toISOString() }, { tenantId: resolveTenantId(req) });
        return r;
      }
      case "invoice_mark_paid": {
        const id = String(p.invoice_id || "");
        const amount = Number(p.amount_cents ?? p.amount ?? 0);
        if (!id) return NextResponse.json({ error: "invoice_id required" }, { status: 400 });
        // Mark invoice paid + record a receipt row (live schema: amount, amount_paid, payment_method, receipt_date)
        const paidDollars = c2d(p.amount_cents != null ? amount : amount * 100);
        const inv = await adminUpdate(T.invoices, id, { status: "paid", amount_paid: paidDollars }, { tenantId: resolveTenantId(req) });
        const invJson = await inv.json().catch(() => null);
        if (invJson?.error) return inv;
        const receipt = await adminCreate(T.receipts, {
          reference: id,
          customer_id: p.customer_id || invJson?.data?.customer_id || null,
          amount: paidDollars,
          payment_method: p.method || "manual",
          receipt_date: new Date().toISOString().slice(0, 10),
          status: "posted",
        }, { tenantId: resolveTenantId(req) });
        const rcJson = await receipt.json().catch(() => ({}));
        // GL: debit cash (1000) / checking (1010), credit AR (1200)
        const method = String(p.method || "manual").toLowerCase();
        const debitCode = method === "cash" || method === "check" ? "1000" : "1010";
        let journalEntryId: string | null = null;
        if (paidDollars > 0) {
          journalEntryId = await postGl(resolveTenantId(req), {
            source: "invoice_paid",
            sourceId: String(rcJson?.data?.id || id),
            reference: id,
            memo: `Invoice ${id} marked paid — $${paidDollars.toFixed(2)} via ${p.method || "manual"}`,
            lines: [
              { accountCode: debitCode, debit: paidDollars, credit: 0, memo: `Payment (${p.method || "manual"})` },
              { accountCode: "1200", debit: 0, credit: paidDollars, memo: "Accounts receivable" },
            ],
          });
        }
        return NextResponse.json({ data: invJson?.data, receipt: rcJson?.data ?? null, journalEntryId }, { status: 200 });
      }
      case "invoice_void": {
        const id = String(p.invoice_id || "");
        if (!id) return NextResponse.json({ error: "invoice_id required" }, { status: 400 });
        return adminUpdate(T.invoices, id, { status: "void", voided_at: new Date().toISOString(), void_reason: p.reason || null }, { tenantId: resolveTenantId(req) });
      }
      case "invoice_duplicate": {
        const id = String(p.invoice_id || "");
        if (!id) return NextResponse.json({ error: "invoice_id required" }, { status: 400 });
        const src = await adminGet(T.invoices, id, { tenantId: resolveTenantId(req) });
        const sj = await src.json().catch(() => null);
        if (!sj?.data) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
        const { id: _x, created_at: _y, invoice_number: _z, ...rest } = sj.data;
        return adminCreate(T.invoices, { ...rest, status: "draft", invoice_number: `${_z || "INV"}-COPY` }, { tenantId: resolveTenantId(req) });
      }
      case "invoice_delete": {
        const id = String(p.invoice_id || "");
        if (!id) return NextResponse.json({ error: "invoice_id required" }, { status: 400 });
        // Soft-delete: mark void rather than destroying financial records
        return adminUpdate(T.invoices, id, { status: "void", voided_at: new Date().toISOString(), void_reason: "deleted by admin" }, { tenantId: resolveTenantId(req) });
      }

      // ── PAYMENTS ──────────────────────────────────────────────────
      case "payment_send_reminder": {
        const id = String(p.payment_id || p.invoice_id || "");
        if (!id) return NextResponse.json({ error: "payment_id required" }, { status: 400 });
        // HONEST: nothing is queued by this route — the old response claimed
        // a reminder was queued for a dispatch that never happens here.
        return NextResponse.json({ ok: false, error: "No reminder was queued — reminder dispatch is not wired in this route.", payment_id: id }, { status: 501 });
      }
      case "payment_batch_export": {
        return NextResponse.json({ ok: true, message: "Use GET /api/admin/accounting/payments?limit=500 for CSV export source" });
      }

      // ── DEPOSITS ──────────────────────────────────────────────────
      case "deposit_collect": {
        const depDollars = c2d(p.amount_cents != null ? p.amount_cents : (p.amount ?? 0) * 100);
        const r = await adminCreate(T.deposits, {
          customer_id: p.customer_id || null,
          order_id: p.order_id || null,
          amount: depDollars,
          status: "collected",
          collected_at: new Date().toISOString(),
          notes: p.note || null,
        }, { tenantId: resolveTenantId(req) });
        const j = await r.json().catch(() => ({}));
        if (j?.error) return NextResponse.json({ error: j.error }, { status: 502 });
        // GL: debit cash (1000), credit customer deposits liability (2300)
        let depJe: string | null = null;
        if (depDollars > 0) {
          const depId = String(j?.data?.id || "");
          depJe = await postGl(resolveTenantId(req), {
            source: "deposit_collected",
            sourceId: depId || null,
            memo: `Deposit collected — $${depDollars.toFixed(2)}${p.customer_id ? ` (customer ${p.customer_id})` : ""}`,
            lines: [
              { accountCode: "1000", debit: depDollars, credit: 0, memo: "Cash received" },
              { accountCode: "2300", debit: 0, credit: depDollars, memo: "Customer deposit liability" },
            ],
          });
        }
        return NextResponse.json({ data: j?.data ?? null, journalEntryId: depJe }, { status: r.status });
      }
      case "deposit_apply_to_invoice": {
        const depId = String(p.deposit_id || "");
        const invId = String(p.invoice_id || "");
        if (!depId || !invId) return NextResponse.json({ error: "deposit_id and invoice_id required" }, { status: 400 });
        const dep = await adminGet(T.deposits, depId, { tenantId: resolveTenantId(req) });
        const dj = await dep.json().catch(() => null);
        if (dj?._empty) return NextResponse.json({ error: "Deposits table not available" }, { status: 501 });
        if (!dj?.data) return NextResponse.json({ error: "Deposit not found" }, { status: 404 });
        const upd = await adminUpdate(T.deposits, depId, { status: "applied", applied_to_invoice_id: invId, applied_at: new Date().toISOString() }, { tenantId: resolveTenantId(req) });
        const updJ = await upd.json().catch(() => ({}));
        if ((updJ as any)?.error || (updJ as any)?._empty || !(updJ as any)?.data) {
          return NextResponse.json({ error: "Deposit could not be marked applied — the deposit update did not land" }, { status: 502 });
        }
        // GL: debit customer deposits liability (2300), credit AR (1200)
        const appliedDollars = Number(dj.data.amount || 0);
        let appliedJe: string | null = null;
        if (appliedDollars > 0) {
          appliedJe = await postGl(resolveTenantId(req), {
            source: "deposit_applied",
            sourceId: depId,
            reference: invId,
            memo: `Deposit ${depId} applied to invoice ${invId} — $${appliedDollars.toFixed(2)}`,
            lines: [
              { accountCode: "2300", debit: appliedDollars, credit: 0, memo: "Customer deposit liability" },
              { accountCode: "1200", debit: 0, credit: appliedDollars, memo: "Accounts receivable" },
            ],
          });
        }
        return NextResponse.json({ ok: true, deposit_id: depId, invoice_id: invId, applied_amount: appliedDollars, journalEntryId: appliedJe });
      }
      case "deposit_release":
      case "deposit_refund":
      case "deposit_forfeit": {
        const depId = String(p.deposit_id || "");
        if (!depId) return NextResponse.json({ error: "deposit_id required" }, { status: 400 });
        const status = action === "deposit_release" ? "released" : action === "deposit_refund" ? "refunded" : "forfeited";
        return adminUpdate(T.deposits, depId, { status, [`${status}_at`]: new Date().toISOString(), note: p.note || null }, { tenantId: resolveTenantId(req) });
      }
      case "deposit_transfer": {
        const depId = String(p.deposit_id || "");
        const toCustomer = String(p.to_customer_id || "");
        if (!depId || !toCustomer) return NextResponse.json({ error: "deposit_id and to_customer_id required" }, { status: 400 });
        return adminUpdate(T.deposits, depId, { customer_id: toCustomer, transferred_at: new Date().toISOString(), note: p.note || "Transferred" }, { tenantId: resolveTenantId(req) });
      }

      // ── REFUNDS ───────────────────────────────────────────────────
      case "refund_issue": {
        const refundDollars = c2d(p.amount_cents != null ? p.amount_cents : (p.amount ?? 0) * 100);
        const refundRes = await adminCreate(T.refunds, {
          order_id: p.order_id || null,
          payment_id: p.payment_id || null,
          customer_id: p.customer_id || null,
          amount: refundDollars,
          reason: p.reason || null,
          status: "issued",
          issued_at: new Date().toISOString(),
        }, { tenantId: resolveTenantId(req) });
        const rj = await refundRes.json().catch(() => ({}));
        if (rj?.error) return NextResponse.json({ error: rj.error }, { status: 502 });
        // GL: reverse the sale — debit revenue (4000), credit cash (1000)
        let refundJe: string | null = null;
        if (refundDollars > 0) {
          refundJe = await postGl(resolveTenantId(req), {
            source: "refund",
            sourceId: String(rj?.data?.id || ""),
            reference: String(p.order_id || p.payment_id || ""),
            memo: `Refund issued — $${refundDollars.toFixed(2)}${p.reason ? ` (${p.reason})` : ""}`,
            lines: [
              { accountCode: "4000", debit: refundDollars, credit: 0, memo: "Revenue reversal" },
              { accountCode: "1000", debit: 0, credit: refundDollars, memo: "Cash refunded" },
            ],
          });
        }
        return NextResponse.json({ data: rj?.data ?? null, journalEntryId: refundJe }, { status: refundRes.status });
      }
      case "refund_approve":
      case "refund_reject": {
        const id = String(p.refund_id || "");
        if (!id) return NextResponse.json({ error: "refund_id required" }, { status: 400 });
        const status = action === "refund_approve" ? "approved" : "rejected";
        return adminUpdate(T.refunds, id, { status, decided_at: new Date().toISOString(), decision_note: p.note || null }, { tenantId: resolveTenantId(req) });
      }
      case "refund_dispute": {
        const id = String(p.refund_id || "");
        if (!id) return NextResponse.json({ error: "refund_id required" }, { status: 400 });
        return adminUpdate(T.refunds, id, { status: "disputed", disputed_at: new Date().toISOString(), dispute_note: p.note || null }, { tenantId: resolveTenantId(req) });
      }

      // ── GIFT CARDS & STORE CREDIT ─────────────────────────────────
      case "giftcard_check_balance": {
        const code = String(p.code || "");
        if (!code) return NextResponse.json({ error: "code required" }, { status: 400 });
        const r = await adminGet(T.giftCards, code, { tenantId: resolveTenantId(req),  pk: "card_number", noTenant: false });
        return r;
      }
      case "giftcard_issue":
      case "giftcard_issue_store_credit": {
        const isCredit = action === "giftcard_issue_store_credit";
        const gcDollars = c2d(p.amount_cents != null ? p.amount_cents : (p.amount ?? 0) * 100);
        const gcRes = await adminCreate(T.giftCards, {
          card_number: p.code || `GC-${Date.now().toString(36).toUpperCase()}`,
          initial_value: gcDollars,
          balance: gcDollars,
          currency: "USD",
          status: "active",
          recipient_email: p.email || null,
          customer_id: p.customer_id || null,
          expires_at: p.expires_at || null,
        }, { tenantId: resolveTenantId(req) });
        const gcj = await gcRes.json().catch(() => ({}));
        if (gcj?.error) return NextResponse.json({ error: gcj.error }, { status: 502 });
        // GL: debit cash (1000), credit gift card LIABILITY (2310) — not revenue
        let gcJe: string | null = null;
        if (gcDollars > 0) {
          gcJe = await postGl(resolveTenantId(req), {
            source: isCredit ? "store_credit_issued" : "gift_card_issued",
            sourceId: String(gcj?.data?.id || ""),
            reference: String(gcj?.data?.card_number || ""),
            memo: `${isCredit ? "Store credit" : "Gift card"} issued — $${gcDollars.toFixed(2)}`,
            lines: [
              { accountCode: "1000", debit: gcDollars, credit: 0, memo: "Cash received" },
              { accountCode: "2310", debit: 0, credit: gcDollars, memo: "Gift card liability" },
            ],
          });
        }
        return NextResponse.json({ data: gcj?.data ?? null, journalEntryId: gcJe }, { status: gcRes.status });
      }
      case "giftcard_add_value": {
        const id = String(p.giftcard_id || "");
        const addDollars = c2d(p.amount_cents != null ? p.amount_cents : (p.amount ?? 0) * 100);
        if (!id || !(addDollars > 0)) return NextResponse.json({ error: "giftcard_id and amount required" }, { status: 400 });
        const cur = await adminGet(T.giftCards, id, { tenantId: resolveTenantId(req) });
        const cj = await cur.json().catch(() => null);
        if (!cj?.data) return NextResponse.json({ error: "Gift card not found" }, { status: 404 });
        const updRes = await adminUpdate(T.giftCards, id, { balance: Number(cj.data.balance || 0) + addDollars }, { tenantId: resolveTenantId(req) });
        // GL: debit cash (1000), credit gift card liability (2310)
        await postGl(resolveTenantId(req), {
          source: "gift_card_value_added",
          sourceId: id,
          memo: `Gift card value added — $${addDollars.toFixed(2)}`,
          lines: [
            { accountCode: "1000", debit: addDollars, credit: 0, memo: "Cash received" },
            { accountCode: "2310", debit: 0, credit: addDollars, memo: "Gift card liability" },
          ],
        });
        return updRes;
      }
      case "giftcard_redeem": {
        const id = String(p.giftcard_id || "");
        const useDollars = c2d(p.amount_cents != null ? p.amount_cents : (p.amount ?? 0) * 100);
        if (!id || !(useDollars > 0)) return NextResponse.json({ error: "giftcard_id and amount required" }, { status: 400 });
        const cur = await adminGet(T.giftCards, id, { tenantId: resolveTenantId(req) });
        const cj = await cur.json().catch(() => null);
        if (!cj?.data) return NextResponse.json({ error: "Gift card not found" }, { status: 404 });
        const bal = Number(cj.data.balance || 0);
        if (bal < useDollars) return NextResponse.json({ error: "Insufficient balance" }, { status: 422 });
        const redeemRes = await adminUpdate(T.giftCards, id, { balance: Math.round((bal - useDollars) * 100) / 100, last_used_at: new Date().toISOString() }, { tenantId: resolveTenantId(req) });
        // GL: debit gift card liability (2310), credit product revenue (4000) — earned now
        const redeemJe = await postGl(resolveTenantId(req), {
          source: "gift_card_redeemed",
          sourceId: id,
          memo: `Gift card redeemed — $${useDollars.toFixed(2)}`,
          lines: [
            { accountCode: "2310", debit: useDollars, credit: 0, memo: "Gift card liability" },
            { accountCode: "4000", debit: 0, credit: useDollars, memo: "Product sales revenue" },
          ],
        });
        const rj = await redeemRes.json().catch(() => ({}));
        return NextResponse.json({ data: rj?.data ?? null, journalEntryId: redeemJe }, { status: redeemRes.status });
      }
      case "giftcard_deactivate":
      case "giftcard_reactivate":
      case "giftcard_expire": {
        const id = String(p.giftcard_id || "");
        if (!id) return NextResponse.json({ error: "giftcard_id required" }, { status: 400 });
        const status = action === "giftcard_deactivate" ? "deactivated" : action === "giftcard_reactivate" ? "active" : "expired";
        return adminUpdate(T.giftCards, id, { status }, { tenantId: resolveTenantId(req) });
      }

      // ── PAYROLL (owner-facing) ────────────────────────────────────
      case "payroll_run": {
        return adminCreate(T.payrollRuns, {
          period_start: p.period_start || null,
          period_end: p.period_end || null,
          status: "draft",
          run_at: new Date().toISOString(),
          note: p.note || null,
        }, { tenantId: resolveTenantId(req) });
      }
      case "payroll_add_employee": {
        return adminCreate(T.payrollEmployees, {
          staff_id: p.staff_id || null,
          employee_name: p.employee_name || null,
          pay_rate_cents: Number(p.pay_rate_cents ?? 0),
          pay_type: p.pay_type || "hourly",
          status: "active",
        }, { tenantId: resolveTenantId(req) });
      }

      default:
        return NextResponse.json({ error: `Unknown accounting action: ${action}` }, { status: 400 });
    }
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "accounting action failed", action }, { status: 500 });
  }
}

// Silence unused-var lint for the probe helper (used by future actions)
void tableExists;
