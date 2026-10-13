import { NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { listDomains, docsServiceConfigured } from "@/lib/docs-center";

export const dynamic = "force-dynamic";

// GET /api/docs/domains — the 4 Document Center domains, tenant-scoped.
// Honest empty list when the doc_domains table doesn't exist yet.
export async function GET(req: Request) {
  const domains = await listDomains(resolveTenantId(req));
  return NextResponse.json({
    data: domains,
    total: domains.length,
    ...(docsServiceConfigured() ? {} : { note: "docs service not configured" }),
  });
}
