import { NextResponse } from "next/server";
import { listAudiencesForSite, docsServiceConfigured } from "@/lib/docs-center";

export const dynamic = "force-dynamic";

// GET /api/docs/audiences — the 12 role audiences for the role switcher.
// Bound to the host-resolved tenant with master fallback (S5).
export async function GET() {
  const audiences = await listAudiencesForSite();
  return NextResponse.json({
    data: audiences,
    total: audiences.length,
    ...(docsServiceConfigured() ? {} : { note: "docs service not configured" }),
  });
}
