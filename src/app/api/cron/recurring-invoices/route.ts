import { NextRequest, NextResponse } from "next/server";
import { pgQuery, pgExec } from "@/lib/pg";
import { requireAdminApi } from "@/lib/admin/gate";

// ============================================================================
// GET /api/cron/recurring-invoices — generate invoices from recurring templates.
//
// Every ACTIVE recurring invoice template whose next_run_on is today or
// earlier gets one invoice in acct_ar_invoices. The template's next_run_on
// advances by its frequency; occurrences_done increments; the template is
// marked completed when occurrences_limit is reached.
//
// TRIGGERS:
//   - Vercel Cron (vercel.json) — daily.
//   - Manual: /api/cron/recurring-invoices?secret=$CRON_SECRET
//
// Gate: CRON_SECRET (Authorization: Bearer <redacted> x-cron-secret / ?secret=) or an
// authenticated admin session — same rule as /api/cron/subscription-reminders.
//
// Idempotency: next_run_on only advances after the invoice insert succeeds,
// so a retry never double-generates.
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

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const Bearer <redacted> (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const headerSecret = req.headers.get("x-cron-secret") || "";
    const querySecret = new URL(req.url).searchParams.get("secret") || "";
    const authorized = Bearer <redacted> cronSecret || headerSecret === cronSecret || querySecret === cronSecret;
    if (!authorized) {
      const adminGate = await requireAdminApi();
      if (adminGate) return adminGate;
    }
  } else {
    const adminGate = await requireAdminApi();
    if (adminGate) return adminGate;
  }

  try {
    const due = await pgQuery<{
      id: string; tenant_id: string; template_name: string; customer_id: string | null;
      frequency: string; interval_count: number; next_run_on: string;
      occurrences_limit: number | null; occurrences_done: number;
      auto_send: boolean; currency: string; subtotal: number; total: number;
      metadata: Record<string, unknown>;
    }>(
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
    const errors: string[] = [];

    for (const t of due) {
      try {
        const entityRows = await pgQuery<{ id: string }>(
          `SELECT id FROM public.acct_entities WHERE tenant_id = $1 LIMIT 1`,
          [t.tenant_id],
        );
        const entityId = entityRows[0]?.id;
        if (!entityId) throw new Error(`no acct_entities row for tenant ${t.tenant_id}`);

        const meta = t.metadata || {};
        const interval = FREQUENCY_INTERVALS[t.frequency] || "1 month";
        const invoiceNumber = `INV-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}`;

        // Create the invoice
        await pgExec(
          `INSERT INTO public.acct_ar_invoices
             (tenant_id, entity_id, customer_id, invoice_number, invoice_date, due_date,
              currency, subtotal, total, status, terms, notes, source_system)
           VALUES ($1, $2, $3, $4, CURRENT_DATE, CURRENT_DATE + interval '30 days',
                   $5, $6, $7, $8, $9, $10, 'recurring')`,
          [
            t.tenant_id, entityId, t.customer_id, invoiceNumber,
            t.currency || "USD", t.subtotal || 0, t.total || 0,
            t.auto_send ? "sent" : "draft",
            (meta.terms as string) || null,
            `Generated from recurring template "${t.template_name}"`,
          ],
        );

        // Advance the template
        const newDone = (t.occurrences_done || 0) + 1;
        const completed = t.occurrences_limit != null && newDone >= t.occurrences_limit;
        await pgExec(
          `UPDATE public.acct_recurring_invoices
           SET last_run_on = CURRENT_DATE,
               next_run_on = (COALESCE(next_run_on, CURRENT_DATE) + ($1::interval * $2))::date,
               occurrences_done = $3,
               status = CASE WHEN $4 THEN 'completed' ELSE status END,
               updated_at = NOW()
           WHERE id = $5`,
          [interval, t.interval_count || 1, newDone, completed, t.id],
        );
        generated += 1;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        errors.push(`${t.template_name}: ${msg}`);
        // Mark failed so it doesn't silently retry forever without visibility
        await pgExec(
          `UPDATE public.acct_recurring_invoices SET status = 'failed', updated_at = NOW() WHERE id = $1`,
          [t.id],
        );
      }
    }

    return NextResponse.json({ ok: true, due: due.length, generated, errors });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[cron/recurring-invoices] failed:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
