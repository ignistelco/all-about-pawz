import { NextRequest, NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/admin/modules";
import { getServiceProfile } from "@/lib/admin/service-profile";
import { TENANT_ID } from "@/lib/crm/enterprise";

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const gate = await requireModuleApi("customers", "read");
  if (gate) return gate;

  try {
    const profile = await getServiceProfile(params.id, TENANT_ID());
    return NextResponse.json({ data: profile });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load service profile" }, { status: 500 });
  }
}
