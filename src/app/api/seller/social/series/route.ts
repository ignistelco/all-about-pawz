import { NextRequest, NextResponse } from "next/server";
import { sellerActor, createServiceClient } from "@/lib/social/host";
import { sellerSectionGuard } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// Evergreen series — a recurring post (daily/weekly/monthly) the worker
// materializes into scheduled posts on each cron pass.
export async function GET() {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const actor = await sellerActor();
  if (!actor) return NextResponse.json({ error: "Not authenticated as a seller" }, { status: 401 });
  const admin = createServiceClient();
  const { data } = await admin.from("social_post_series").select("*")
    .eq("tenant_id", actor.tenantId).eq("seller_id", actor.sellerId).order("created_at", { ascending: false });
  return NextResponse.json({ series: data ?? [] });
}

export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const actor = await sellerActor();
  if (!actor) return NextResponse.json({ error: "Not authenticated as a seller" }, { status: 401 });
  const body = await req.json().catch(() => null) as {
    name?: string; body?: string; accountIds?: string[]; frequency?: string; interval?: number;
    timeLocal?: string; timezone?: string; weekday?: number; monthday?: number; listingId?: string; linkUrl?: string;
  } | null;
  if (!body?.name || !Array.isArray(body.accountIds) || body.accountIds.length === 0) {
    return NextResponse.json({ error: "A series needs a name and at least one account." }, { status: 400 });
  }
  const admin = createServiceClient();
  const { data: accounts } = await admin.from("social_accounts").select("id")
    .eq("tenant_id", actor.tenantId).eq("seller_id", actor.sellerId).is("deleted_at", null).in("id", body.accountIds);
  if (!accounts?.length) return NextResponse.json({ error: "None of those accounts are yours." }, { status: 400 });
  const { data, error } = await admin.from("social_post_series").insert({
    tenant_id: actor.tenantId, seller_id: actor.sellerId, author_id: actor.userId,
    name: body.name, body: body.body ?? null, listing_id: body.listingId ?? null, link_url: body.linkUrl ?? null,
    target_account_ids: accounts.map((a) => a.id),
    frequency: body.frequency ?? "weekly", interval: body.interval ?? 1,
    time_local: body.timeLocal ?? "09:00", timezone: body.timezone ?? "America/Chicago",
    weekday: body.weekday ?? null, monthday: body.monthday ?? null, status: "active",
  }).select("id").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, seriesId: data.id });
}

export async function PATCH(req: NextRequest) {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const actor = await sellerActor();
  if (!actor) return NextResponse.json({ error: "Not authenticated as a seller" }, { status: 401 });
  const body = await req.json().catch(() => null) as { id?: string; status?: string } | null;
  if (!body?.id || !["active", "paused", "ended"].includes(body.status ?? "")) return NextResponse.json({ error: "Bad series update" }, { status: 400 });
  const admin = createServiceClient();
  await admin.from("social_post_series").update({ status: body.status }).eq("id", body.id).eq("tenant_id", actor.tenantId).eq("seller_id", actor.sellerId);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const actor = await sellerActor();
  if (!actor) return NextResponse.json({ error: "Not authenticated as a seller" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing series id" }, { status: 400 });
  const admin = createServiceClient();
  await admin.from("social_post_series").delete().eq("id", id).eq("tenant_id", actor.tenantId).eq("seller_id", actor.sellerId);
  return NextResponse.json({ ok: true });
}
