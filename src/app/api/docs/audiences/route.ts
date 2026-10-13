import { NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { listAudiences, docsServiceConfigured } from "@/lib/docs-center";

export const dynamic = "force-dynamic";

// GET /api/docs/audiences — the 12 role audiences for the role switcher.
export async function GET(req: Request) {
  const audiences = await listAudiences(resolveTenantId(req));
  return NextResponse.json({
    data: audiences,
    total: audiences.length,
    ...(docsServiceConfigured() ? {} : { note: "docs service not configured" }),
  });
}
