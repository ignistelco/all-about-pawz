import { NextResponse } from "next/server";
import { listDomainsForSite, docsServiceConfigured } from "@/lib/docs-center";

export const dynamic = "force-dynamic";

// GET /api/docs/domains — the 4 Document Center domains, bound to the
// tenant resolved from the request host (S5), with master fallback when
// the tenant has no docs of its own. Honest empty list when the
// doc_domains table doesn't exist yet.
export async function GET() {
  const domains = await listDomainsForSite();
  return NextResponse.json({
    data: domains,
    total: domains.length,
    ...(docsServiceConfigured() ? {} : { note: "docs service not configured" }),
  });
}
