import { NextResponse } from "next/server";
import { listArticlesForSite, docsServiceConfigured } from "@/lib/docs-center";

export const dynamic = "force-dynamic";

// GET /api/docs/articles?domain=help — published articles (and tooltips)
// for a domain, bound to the host-resolved tenant with master fallback
// (S5). Audience filtering happens client-side.
// Empty list when the table doesn't exist yet — never a 500.
export async function GET(req: Request) {
  const domain = new URL(req.url).searchParams.get("domain") || undefined;
  const articles = await listArticlesForSite({ domain, publishedOnly: true });
  return NextResponse.json({
    data: articles,
    total: articles.length,
    ...(docsServiceConfigured() ? {} : { note: "docs service not configured" }),
  });
}
