import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/payments/export?kind=payouts|ledger|statements|fees
// GET /api/seller/payments/export?kind=statement&id=<statement uuid>
// — CSV downloads for the Payments surfaces, generated on demand from
// the seller's real ledger rows (the same rows the pages render).
// Statements carry no generated artifact in the platform today
// (seller_statements.statement_url stays NULL — the accrual engine
// never invents one), so the per-statement download is built here from
// the statement row plus the orders accrued into its period (the
// earnings stamps the accrual engine wrote on commerce_orders).
// seller_* money columns are dollars.

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(headers: string[], rows: Record<string, unknown>[]): string {
  const lines = [headers.join(",")];
  for (const r of rows) lines.push(headers.map((h) => csvCell(r[h])).join(","));
  return lines.join("\r\n") + "\r\n";
}

function csvResponse(body: string, filename: string) {
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  const denied = await sellerSectionGuard("payments");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const kind = req.nextUrl.searchParams.get("kind") || "";

    if (kind === "statement") {
      const id = req.nextUrl.searchParams.get("id") || "";
      if (!UUID_RE.test(id)) {
        return NextResponse.json({ error: "A statement id is required" }, { status: 400 });
      }
      const out = await withPg(async (c) => {
        const stmtRes = await c.query(
          `SELECT id, period_start, period_end, gross, fees, net, status, created_at
             FROM public.seller_statements
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid
            LIMIT 1`,
          [tenant, sellerId, id],
        );
        const stmt = stmtRes.rows[0] as Record<string, unknown> | undefined;
        if (!stmt) return null;
        const ordersRes = await c.query(
          `SELECT o.id AS order_id,
                  (o.metadata->>'earnings_accrued_at') AS accrued_at,
                  NULLIF(regexp_replace(coalesce(o.total_amount, ''), '[^0-9.]', '', 'g'), '')::numeric AS order_total_dollars,
                  o.metadata->>'earnings_fee' AS earnings_fee_dollars,
                  o.metadata->>'earnings_payout_id' AS payout_id
             FROM public.commerce_orders o
            WHERE o.tenant_id = $1 AND o.metadata->>'seller_id' = $2
              AND o.metadata->>'earnings_accrued_at' IS NOT NULL
              AND (o.metadata->>'earnings_accrued_at')::timestamptz::date BETWEEN $3::date AND $4::date
            ORDER BY (o.metadata->>'earnings_accrued_at')::timestamptz ASC`,
          [tenant, sellerId, stmt.period_start, stmt.period_end],
        );
        const head = toCsv(
          ["statement_id", "period_start", "period_end", "gross", "fees", "net", "status"],
          [stmt],
        );
        const detail = toCsv(
          ["order_id", "accrued_at", "order_total_dollars", "earnings_fee_dollars", "payout_id"],
          ordersRes.rows as Record<string, unknown>[],
        );
        return head + "\r\n" + detail;
      });
      if (!out) {
        return NextResponse.json({ error: "Statement not found" }, { status: 404 });
      }
      return csvResponse(out, `statement-${id}.csv`);
    }

    const out = await withPg(async (c) => {
      switch (kind) {
        case "payouts": {
          const rows = await scopedRows(c, "seller_payouts", sellerId, "created_at DESC");
          return {
            filename: "payouts.csv",
            body: toCsv(
              ["id", "created_at", "scheduled_at", "paid_at", "amount", "status", "payout_method_id"],
              rows,
            ),
          };
        }
        case "ledger": {
          const rows = await scopedRows(c, "seller_wallet_transactions", sellerId, "created_at DESC");
          return {
            filename: "wallet-activity.csv",
            body: toCsv(
              ["id", "created_at", "transaction_type", "amount", "balance_after", "notes"],
              rows,
            ),
          };
        }
        case "statements": {
          const rows = await scopedRows(c, "seller_statements", sellerId, "period_start DESC");
          return {
            filename: "statements.csv",
            body: toCsv(
              ["id", "period_start", "period_end", "gross", "fees", "net", "status", "created_at"],
              rows,
            ),
          };
        }
        case "fees": {
          const r = await c.query(
            `SELECT f.fee_type, cat.name AS category_name, f.rate, f.flat_amount,
                    f.effective_from, f.effective_to
               FROM public.seller_fee_schedules f
               LEFT JOIN public.seller_catalog_categories cat ON cat.id = f.category_id
              WHERE f.tenant_id = $1
                AND (f.effective_to IS NULL OR f.effective_to >= CURRENT_DATE)
              ORDER BY f.fee_type ASC, cat.name ASC NULLS FIRST`,
            [tenant],
          );
          return {
            filename: "fee-schedule.csv",
            body: toCsv(
              ["fee_type", "category_name", "rate_percent", "flat_amount", "effective_from", "effective_to"],
              r.rows as Record<string, unknown>[],
            ),
          };
        }
        default:
          return null;
      }
    });

    if (!out) {
      return NextResponse.json({ error: "Unknown export kind" }, { status: 400 });
    }
    return csvResponse(out.body, out.filename);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to export payments data" },
      { status: 500 },
    );
  }
}
