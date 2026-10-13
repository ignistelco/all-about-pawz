import { NextRequest, NextResponse } from "next/server";
import { pgQuery, pgExec } from "@/lib/pg";
import { requireAdminApi } from "@/lib/admin/gate";
import { sendEmail } from "@/lib/email";
import { invoiceEmailHtml } from "@/lib/email/templates/invoices";
import { getEmailProviderSettings } from "@/lib/email/provider-settings";
import {
  ensureAcctCustomer,
  resolveEntityId,
  resolveRevenueAccountId,
  type SqlFn,
} from "@/lib/accounting/invoice-store";

// ============================================================================
// GET /api/cron/recurring-invoices — generate invoices from recurring templates.
//
// Every ACTIVE recurring invoice template whose next_run_on is today or
// earlier gets one invoice in the SINGLE invoice record —
// public.acct_ar_invoices (the enterprise AR table the Invoices UI, send
// path, payments and statements all run on). Generated invoices are
// ordinary open invoices: status 'posted', balance due = total, due 30
// days out. The resolved source customer id is kept in
// source_customer_id; customer_id is the tenant's AR customer.
//
// Templates whose customer_id is an acct_customers id are resolved to the
// canonical identity set (acct_customers.external_customer_id → CRM id,
// falling back to the salon customers row matched by email) — the same
// mixed id space the invoices list already resolves.
//
// auto_send: after the invoice is created it is emailed through the SAME
// Resend path as POST /api/admin/invoices/send, and sent_at is stamped
// ONLY when delivery actually succeeds — the stamp-on-success rule the
// manual send path follows. A failed send never fails generation; the
// invoice stays an ordinary unsent open invoice and the error is reported.
//
// Failure isolation: a template that fails is recorded in the response and
// its metadata.last_error, but it is NOT flipped to status 'failed' and it
// does NOT stop the run — one bad template must not poison the others, and
// a transient failure retries on the next scheduled run (next_run_on only
// advances after a successful generation, so retries never double-generate).
//
// TRIGGERS:
//   - Vercel Cron (vercel.json) — daily.
//   - Manual: Recurring Invoices → "Run Due Now", or
//     /api/cron/recurring-invoices?secret=$CRON_SECRET
//
// Gate: CRON_SECRET (Authorization: Bearer / x-cron-secret / ?secret=) or an
// authenticated admin session — same rule as /api/cron/subscription-reminders.
// ============================================================================

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FREQUENCY_INTERVALS: Record<string, string> = {
  weekly: "1 week",
  biweekly: "2 weeks",
  monthly: "1 month",
  quarterly: "3 months",
  semiannual: "6 months",
  annual: "1 year",
};

type Template = {
  id: string; tenant_id: string; template_name: string; customer_id: string | null;
  frequency: string; interval_count: number; next_run_on: string;
  occurrences_limit: number | null; occurrences_done: number;
  auto_send: boolean; currency: string; subtotal: number; total: number;
  metadata: Record<string, unknown>;
};

const fmtMoney = (v: number) => `$${(Math.round(v * 100) / 100).toFixed(2)}`;

/**
 * Email a freshly generated invoice through the canonical send path.
 * Returns true only when Resend accepted the message — the caller stamps
 * sent_at exclusively on true, mirroring /api/admin/invoices/send.
 */
async function deliverGeneratedInvoice(
  tenantId: string,
  invoice: { id: string; number: string; customerId: string | null; subtotal: number; total: number; dueDate: string | null; notes: string | null },
): Promise<{ sent: boolean; error?: string }> {
  try {
    const provider = await getEmailProviderSettings(tenantId);
    if (!provider.resendApiKey) return { sent: false, error: "Email not configured" };
    if (!invoice.customerId) return { sent: false, error: "Template has no customer to email" };

    // Customer email + name across the mixed id space (CRM first, salon fallback)
    let customerEmail: string | null = null;
    let customerName = "there";
    const crm = await pgQuery<{ email: string | null; first_name: string | null }>(
      `SELECT email, first_name FROM public.crm_customers WHERE id = $1::uuid AND tenant_id = $2`,
      [invoice.customerId, tenantId],
    ).catch(() => [] as { email: string | null; first_name: string | null }[]);
    if (crm[0]?.email) {
      customerEmail = crm[0].email;
      if (crm[0].first_name) customerName = crm[0].first_name;
    }
    if (!customerEmail) {
      const salon = await pgQuery<{ email: string | null; first_name: string | null }>(
        `SELECT email, "firstName" AS first_name FROM public.customers WHERE id = $1 AND tenant_id = $2`,
        [invoice.customerId, tenantId],
      ).catch(() => [] as { email: string | null; first_name: string | null }[]);
      if (salon[0]?.email) {
        customerEmail = salon[0].email;
        if (salon[0].first_name) customerName = salon[0].first_name;
      }
    }
    if (!customerEmail) return { sent: false, error: "Customer has no email address" };

    const items = await pgQuery<{ description: string; quantity: number; unitPrice: string; totalPrice: string }>(
      `SELECT description, quantity, unit_price::text AS "unitPrice", line_subtotal::text AS "totalPrice"
       FROM public.acct_ar_invoice_lines WHERE invoice_id = $1::uuid ORDER BY line_no`,
      [invoice.id],
    );

    const html = invoiceEmailHtml({
      invoiceNumber: invoice.number,
      customerName,
      amountDue: fmtMoney(invoice.total),
      total: fmtMoney(invoice.total),
      subtotal: fmtMoney(invoice.subtotal),
      dueDate: invoice.dueDate,
      notes: invoice.notes,
      lineItems: items.map((r) => ({
        description: r.description,
        quantity: r.quantity,
        unitPrice: fmtMoney(Number(r.unitPrice || 0)),
        total: fmtMoney(Number(r.totalPrice || 0)),
      })),
      paymentUrl: `${process.env.NEXT_PUBLIC_SITE_URL || "https://www.aapawz.com"}/pay/invoice/${invoice.id}`,
      isReminder: false,
    });

    const result = await sendEmail({
      to: customerEmail,
      template: "invoice_send",
      subject: `Invoice ${invoice.number} — ${fmtMoney(invoice.total)} due`,
      html,
      relatedInvoiceId: invoice.id,
      customerId: invoice.customerId,
      tenantId,
    });
    if (!result.ok) return { sent: false, error: result.error || "Send failed" };
    return { sent: true };
  } catch (e) {
    return { sent: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const bearerToken = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const headerSecret = req.headers.get("x-cron-secret") || "";
    const querySecret = new URL(req.url).searchParams.get("secret") || "";
    const authorized = bearerToken === cronSecret || headerSecret === cronSecret || querySecret === cronSecret;
    if (!authorized) {
      const adminGate = await requireAdminApi();
      if (adminGate) return adminGate;
    }
  } else {
    const adminGate = await requireAdminApi();
    if (adminGate) return adminGate;
  }

  try {
    const due = await pgQuery<Template>(
      `SELECT id, tenant_id, template_name, customer_id, frequency, interval_count,
              next_run_on, occurrences_limit, occurrences_done, auto_send, currency,
              subtotal, total, metadata
       FROM public.acct_recurring_invoices
       WHERE status = 'active'
         AND next_run_on IS NOT NULL
         AND next_run_on <= CURRENT_DATE
         AND (occurrences_limit IS NULL OR occurrences_done < occurrences_limit)
       ORDER BY next_run_on`,
    );

    let generated = 0;
    let sent = 0;
    const errors: string[] = [];

    for (const t of due) {
      try {
        const meta = t.metadata || {};
        const interval = FREQUENCY_INTERVALS[t.frequency] || "1 month";
        const subtotal = Math.round(Number(t.subtotal || 0) * 100) / 100;
        const total = Math.round(Number(t.total || t.subtotal || 0) * 100) / 100;

        // ── Resolve the customer into the canonical invoice id space ──
        // Template customer_id values were historically acct_customers ids.
        // Resolve acct → external (CRM) id; if that yields nothing, try the
        // id as-is (CRM or salon). Fail closed: never mint an invoice whose
        // customer nothing else can resolve.
        let customerId: string | null = null;
        if (t.customer_id) {
          const acct = await pgQuery<{ external_customer_id: string | null }>(
            `SELECT external_customer_id FROM public.acct_customers WHERE id = $1::uuid AND tenant_id = $2`,
            [t.customer_id, t.tenant_id],
          );
          const candidate = acct[0]?.external_customer_id || t.customer_id;
          const crm = await pgQuery<{ id: string }>(
            `SELECT id::text AS id FROM public.crm_customers WHERE id = $1::uuid AND tenant_id = $2`,
            [candidate, t.tenant_id],
          ).catch(() => [] as { id: string }[]);
          if (crm[0]?.id) {
            customerId = crm[0].id;
          } else {
            const salon = await pgQuery<{ id: string }>(
              `SELECT id::text AS id FROM public.customers WHERE id::text = $1 AND tenant_id = $2`,
              [candidate, t.tenant_id],
            );
            if (salon[0]?.id) customerId = salon[0].id;
          }
          if (!customerId) {
            // Last resort: an acct customer matched by email to a salon row.
            const byEmail = await pgQuery<{ id: string }>(
              `SELECT c.id::text AS id FROM public.acct_customers a
                 JOIN public.customers c
                   ON c.tenant_id = a.tenant_id AND lower(c.email) = lower(a.email)
                WHERE a.id = $1::uuid AND a.tenant_id = $2 AND a.email IS NOT NULL
                LIMIT 1`,
              [t.customer_id, t.tenant_id],
            );
            if (byEmail[0]?.id) customerId = byEmail[0].id;
          }
        }
        if (!customerId) {
          throw new Error(`template customer ${t.customer_id ?? "(none)"} does not resolve to a CRM or salon customer`);
        }

        // ── Canonical invoice number: next INV-#### for the tenant ──
        const seq = await pgQuery<{ next: string }>(
          `SELECT (COALESCE(MAX(NULLIF(regexp_replace(invoice_number, '\\D', '', 'g'), '')::bigint), 0) + 1)::text AS next
             FROM public.acct_ar_invoices WHERE tenant_id = $1 AND invoice_number LIKE 'INV-%'`,
          [t.tenant_id],
        );
        const number = `INV-${String(seq[0]?.next ?? "1").padStart(4, "0")}`;

        const notes = `Generated from recurring template "${t.template_name}"`;
        const dueDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

        // Enterprise placement: entity + the tenant's AR customer for the
        // resolved source customer (created on first use).
        const q: SqlFn = async (text, params) => pgQuery(text, params as any);
        const entityId = await resolveEntityId(q, t.tenant_id);
        if (!entityId) throw new Error("no accounting entity configured for this tenant");
        const acctCustomerId = await ensureAcctCustomer(q, t.tenant_id, { sourceId: customerId });
        const revenueAccountId = await resolveRevenueAccountId(q, t.tenant_id);
        if (!revenueAccountId) throw new Error("no revenue account configured for this tenant");

        const inserted = await pgQuery<{ id: string }>(
          `INSERT INTO public.acct_ar_invoices
             (tenant_id, entity_id, customer_id, source_customer_id, invoice_number,
              status, invoice_date, due_date, subtotal, tax_total, discount_total,
              total, amount_paid, amount_credited, deposit_paid, currency, notes)
           VALUES ($1, $2, $3, $4, $5, 'posted', CURRENT_DATE, $6::date, $7, 0, 0, $8, 0, 0, 0, $9, $10)
           RETURNING id::text AS id`,
          [t.tenant_id, entityId, acctCustomerId, customerId, number, dueDate, subtotal, total, t.currency || "USD", notes],
        );
        const invoiceId = inserted[0]?.id;
        if (!invoiceId) throw new Error(`invoice ${number} could not be saved`);

        // Line detail: templates carry header totals; metadata.line_items
        // (when the template was authored with lines) becomes real lines,
        // otherwise a single summary line for the template total — the same
        // shape the send template and detail view render.
        const metaLines = Array.isArray((meta as { line_items?: unknown }).line_items)
          ? ((meta as { line_items: Array<Record<string, unknown>> }).line_items)
          : [];
        const lines = metaLines
          .map((i) => {
            const qty = Math.max(1, Number(i.quantity ?? 1) || 1);
            const unit = i.unit_price != null ? Number(i.unit_price) : i.amount != null ? Number(i.amount) / qty : 0;
            return { description: String(i.description || t.template_name), quantity: qty, unitPrice: Math.round(unit * 100) / 100 };
          })
          .filter((i) => i.unitPrice > 0);
        const finalLines = lines.length > 0
          ? lines
          : [{ description: t.template_name, quantity: 1, unitPrice: total }];
        let lineNo = 0;
        for (const li of finalLines) {
          lineNo += 1;
          await pgExec(
            `INSERT INTO public.acct_ar_invoice_lines
               (invoice_id, line_no, description, quantity, unit_price, discount_amount, line_subtotal, tax_amount, revenue_account_id)
             VALUES ($1::uuid, $2, $3, $4, $5, 0, $6, 0, $7)`,
            [invoiceId, lineNo, li.description, li.quantity, li.unitPrice, Math.round(li.quantity * li.unitPrice * 100) / 100, revenueAccountId],
          );
        }

        // ── auto_send: real Resend delivery, stamp only on success ──
        let sendError: string | null = null;
        if (t.auto_send) {
          const delivery = await deliverGeneratedInvoice(t.tenant_id, {
            id: invoiceId, number, customerId, subtotal, total, dueDate, notes,
          });
          if (delivery.sent) {
            await pgExec(
              `UPDATE public.acct_ar_invoices SET sent_at = now(), updated_at = now() WHERE id = $1::uuid AND tenant_id = $2`,
              [invoiceId, t.tenant_id],
            );
            sent += 1;
          } else {
            sendError = delivery.error || "send failed";
          }
        }

        // Advance the template (only after the invoice insert succeeded)
        const newDone = (t.occurrences_done || 0) + 1;
        const completed = t.occurrences_limit != null && newDone >= t.occurrences_limit;
        await pgExec(
          `UPDATE public.acct_recurring_invoices
           SET last_run_on = CURRENT_DATE,
               next_run_on = (COALESCE(next_run_on, CURRENT_DATE) + ($1::interval * $2))::date,
               occurrences_done = $3,
               status = CASE WHEN $4 THEN 'completed' ELSE status END,
               metadata = metadata - 'last_error',
               updated_at = NOW()
           WHERE id = $5`,
          [interval, t.interval_count || 1, newDone, completed, t.id],
        );
        generated += 1;
        if (sendError) errors.push(`${t.template_name}: invoice ${number} generated but email not sent (${sendError})`);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        errors.push(`${t.template_name}: ${msg}`);
        // Record the failure on the template for visibility, but keep it
        // 'active' so the next run retries it — a transient failure must
        // not permanently kill a subscription template, and one failure
        // never stops the remaining templates in this run.
        await pgExec(
          `UPDATE public.acct_recurring_invoices
           SET metadata = metadata || $1::jsonb, updated_at = NOW()
           WHERE id = $2`,
          [JSON.stringify({ last_error: msg, last_error_at: new Date().toISOString() }), t.id],
        ).catch(() => null);
      }
    }

    return NextResponse.json({ ok: true, due: due.length, generated, sent, errors });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[cron/recurring-invoices] failed:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
