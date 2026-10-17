import { NextResponse } from "next/server";
import { sellerSectionGuard } from "@/lib/sellers/api-context";
import { composeTemplateCsv } from "@/lib/sellers/catalog-import-spec";

export const dynamic = "force-dynamic";

// GET /api/seller/imports/template — the canonical import template:
// every column of the spec (src/lib/sellers/catalog-import-spec.ts) in
// contract order, plus three example rows — a single-variant product
// and a two-variant product sharing one parent_key. The example GTINs
// carry valid check digits and the categories are real published
// taxonomy paths, so the template itself passes a dry run.
export async function GET() {
  const denied = await sellerSectionGuard("catalog");
  if (denied) return denied;
  return new NextResponse(composeTemplateCsv(), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="pawz-catalog-import-template.csv"',
      "Cache-Control": "no-store",
    },
  });
}
