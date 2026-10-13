import { NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { listArticles, docsServiceConfigured } from "@/lib/docs-center";

export const dynamic = "force-dynamic";

// GET /api/docs/articles?domain=help — published articles (and tooltips)
// for a domain, tenant-scoped. Audience filtering happens client-side.
// Empty list when the table doesn't exist yet — never a 500.
export async function GET(req: Request) {
  const domain = new URL(req.url).searchParams.get("domain") || undefined;
  const articles = await listArticles(resolveTenantId(req), { domain, publishedOnly: true });
  return NextResponse.json({
    data: articles,
    total: articles.length,
    ...(docsServiceConfigured() ? {} : { note: "docs service not configured" }),
  });
}
