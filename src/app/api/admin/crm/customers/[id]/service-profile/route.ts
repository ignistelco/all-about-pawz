import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { getServiceProfile } from "@/lib/admin/service-profile";

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const gate = await requireModuleApi("customers", "read");
  if (gate) return gate;

  try {
    const profile = await getServiceProfile(params.id, resolveTenantId(req));
    return NextResponse.json({ data: profile });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load service profile" }, { status: 500 });
  }
}
