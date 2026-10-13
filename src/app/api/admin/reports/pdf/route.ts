import { NextRequest, NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/admin/modules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// POST /api/admin/reports/pdf — Generate printable HTML for PDF export.
// Body: { title, data } — returns HTML that auto-prints (user saves as PDF).
// ============================================================================

export async function POST(req: NextRequest) {
  const gate = await requireModuleApi("reports", "read");
  if (gate) return gate;

  const body = await req.json();
  const title = String(body.title || "Report");
  const data = body.data || {};

  const date = new Date().toLocaleDateString();
  const dataHtml = renderData(data);

  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  body { font-family: -apple-system, sans-serif; max-width: 800px; margin: 40px auto; padding: 0 20px; color: #111; }
  h1 { font-size: 24px; margin-bottom: 4px; }
  .meta { color: #666; font-size: 13px; margin-bottom: 24px; border-bottom: 2px solid #111; padding-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; margin: 16px 0; }
  th { text-align: left; padding: 10px; background: #f5f5f5; font-size: 12px; text-transform: uppercase; border-bottom: 2px solid #ddd; }
  td { padding: 10px; border-bottom: 1px solid #eee; font-size: 14px; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  pre { background: #f9f9f9; padding: 16px; border-radius: 6px; font-size: 12px; overflow-x: auto; }
  @media print { body { margin: 0; } .no-print { display: none; } }
</style></head><body>
  <div class="no-print" style="margin-bottom:16px;">
    <button onclick="window.print()" style="padding:10px 20px;background:#111;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:14px;">Print / Save as PDF</button>
    <p style="color:#666;font-size:13px;margin-top:8px;">Use your browser's print dialog and select "Save as PDF" as the destination.</p>
  </div>
  <h1>${escapeHtml(title)}</h1>
  <div class="meta">All About Pawz &bull; Generated ${date}</div>
  ${dataHtml}
  <script>window.onload = () => window.print();</script>
</body></html>`;

  return new NextResponse(html, {
    headers: { "Content-Type": "text/html" },
  });
}

function renderData(data: any): string {
  if (!data || typeof data !== "object") {
    return `<p style="color:#999;">No data available.</p>`;
  }

  // If it's an array, render as table
  if (Array.isArray(data)) {
    if (data.length === 0) return `<p style="color:#999;">No rows.</p>`;
    const keys = Object.keys(data[0]);
    const header = keys.map(k => `<th>${escapeHtml(k)}</th>`).join("");
    const rows = data.map((row: any) =>
      `<tr>${keys.map(k => {
        const v = row[k];
        const isNum = typeof v === "number";
        return `<td class="${isNum ? "num" : ""}">${escapeHtml(formatValue(v))}</td>`;
      }).join("")}</tr>`
    ).join("");
    return `<table><thead><tr>${header}</tr></thead><tbody>${rows}</tbody></table>`;
  }

  // If it's an object, render key-value or nested
  const entries = Object.entries(data);
  if (entries.length === 0) return `<p style="color:#999;">No data.</p>`;

  // Check if values are arrays (grouped report)
  let html = "";
  for (const [key, value] of entries) {
    html += `<h3 style="margin-top:24px;font-size:16px;">${escapeHtml(key)}</h3>`;
    html += renderData(value);
  }
  return html;
}

function formatValue(v: any): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "number") return v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function escapeHtml(s: string): string {
  return String(s || "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c] || c));
}
