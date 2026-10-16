import { NextRequest, NextResponse } from "next/server";
import { sellerActor, createServiceClient } from "@/lib/social/host";
import { sellerSectionGuard } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// Posting slots — the seller's recurring weekly times. "Next slot" is a
// first-class composer action: slots are how regular posting stays regular.
export async function GET() {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const actor = await sellerActor();
  if (!actor) return NextResponse.json({ error: "Not authenticated as a seller" }, { status: 401 });
  const admin = createServiceClient();
  const { data } = await admin.from("social_schedule_slots").select("*")
    .eq("tenant_id", actor.tenantId).eq("seller_id", actor.sellerId).order("weekday").order("time_local");
  return NextResponse.json({ slots: data ?? [] });
}

export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const actor = await sellerActor();
  if (!actor) return NextResponse.json({ error: "Not authenticated as a seller" }, { status: 401 });
  const body = await req.json().catch(() => null) as { weekday?: number; timeLocal?: string; label?: string; timezone?: string } | null;
  if (body?.weekday === undefined || !body.timeLocal) return NextResponse.json({ error: "A slot needs a weekday and a time." }, { status: 400 });
  const admin = createServiceClient();
  const { data, error } = await admin.from("social_schedule_slots").insert({
    tenant_id: actor.tenantId, seller_id: actor.sellerId, weekday: body.weekday,
    time_local: body.timeLocal, timezone: body.timezone ?? "America/Chicago", label: body.label ?? null,
  }).select("id").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, slotId: data.id });
}

export async function DELETE(req: NextRequest) {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const actor = await sellerActor();
  if (!actor) return NextResponse.json({ error: "Not authenticated as a seller" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing slot id" }, { status: 400 });
  const admin = createServiceClient();
  await admin.from("social_schedule_slots").delete().eq("id", id).eq("tenant_id", actor.tenantId).eq("seller_id", actor.sellerId);
  return NextResponse.json({ ok: true });
}
