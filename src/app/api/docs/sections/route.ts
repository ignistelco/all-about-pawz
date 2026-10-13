import { NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { listSections, docsServiceConfigured } from "@/lib/docs-center";

export const dynamic = "force-dynamic";

// GET /api/docs/sections?domain=help — sidebar level-1 sections for a domain.
// Honest empty list when the doc_sections table doesn't exist yet.
export async function GET(req: Request) {
  const domain = new URL(req.url).searchParams.get("domain") || undefined;
  const sections = await listSections(resolveTenantId(req), domain);
  return NextResponse.json({
    data: sections,
    total: sections.length,
    ...(docsServiceConfigured() ? {} : { note: "docs service not configured" }),
  });
}
