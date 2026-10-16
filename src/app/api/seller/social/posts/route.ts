import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { sellerActor, createServiceClient, audit } from "@/lib/social/host";
import { listingPublicUrl } from "@/lib/sellers/social-share";
import { processPost } from "@/lib/social/publish/engine";
import { sellerSectionGuard } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// /api/seller/social/posts — the module's post ledger for this seller.
// GET: posts with their targets (optionally ?from=&to= for the calendar).
// POST: create a post — draft, scheduled, or publish-now. A listing picker
// choice (listingId) becomes the post's link with the seller's UTM
// attribution attached, exactly like the listing-push panel.
export async function GET(req: NextRequest) {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const actor = await sellerActor();
  if (!actor) return NextResponse.json({ error: "Not authenticated as a seller" }, { status: 401 });
  const admin = createServiceClient();
  let q = admin.from("social_posts")
    .select("id, body, title, link_url, listing_id, status, scheduled_at, created_at, updated_at, social_post_targets(id, platform, status, platform_url, error_message, social_account_id)")
    .eq("tenant_id", actor.tenantId).eq("seller_id", actor.sellerId)
    .order("created_at", { ascending: false }).limit(200);
  const from = req.nextUrl.searchParams.get("from");
  const to = req.nextUrl.searchParams.get("to");
  if (from) q = q.gte("scheduled_at", from);
  if (to) q = q.lte("scheduled_at", to);
  const { data, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ posts: data ?? [] });
}

interface CreateBody {
  body?: string; title?: string; linkUrl?: string; listingId?: string;
  accountIds?: string[]; mediaUrls?: string[];
  targetOptions?: Record<string, { channel?: string; title?: string; subreddit?: string; boardId?: string; locationId?: string }>;
  when?: "now" | "draft" | "schedule"; scheduledAt?: string;
}

export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const actor = await sellerActor();
  if (!actor) return NextResponse.json({ error: "Not authenticated as a seller" }, { status: 401 });
  const body = await req.json().catch(() => null) as CreateBody | null;
  if (!body || !Array.isArray(body.accountIds) || body.accountIds.length === 0) {
    return NextResponse.json({ error: "Pick at least one connected account." }, { status: 400 });
  }
  if (!(body.body ?? "").trim() && !body.listingId) return NextResponse.json({ error: "Write something, or pick a listing to promote." }, { status: 400 });
  const when = body.when ?? "draft";
  if (when === "schedule" && !body.scheduledAt) return NextResponse.json({ error: "Scheduled posts need a date and time." }, { status: 400 });

  const admin = createServiceClient();
  // Accounts must belong to THIS seller — ids are never trusted.
  const { data: accounts } = await admin.from("social_accounts").select("id, platform")
    .eq("tenant_id", actor.tenantId).eq("seller_id", actor.sellerId).is("deleted_at", null).in("id", body.accountIds);
  if (!accounts || accounts.length === 0) return NextResponse.json({ error: "None of those accounts are yours." }, { status: 400 });

  // Listing promotion: link = the listing's public URL with UTM attribution.
  let linkUrl = body.linkUrl ?? null;
  let listingId: string | null = null;
  if (body.listingId) {
    const { data: listing } = await admin.from("commerce_catalog_items").select("id, slug").eq("id", body.listingId).maybeSingle();
    if (listing) {
      listingId = listing.id;
      // Same UTM convention as the share panel (utm_medium=social,
      // utm_campaign=seller_share, seller in utm_content); the source is
      // the module itself because one post spans many networks.
      const u = new URL(listingPublicUrl(listing.slug));
      u.searchParams.set("utm_source", "social");
      u.searchParams.set("utm_medium", "social");
      u.searchParams.set("utm_campaign", "seller_share");
      u.searchParams.set("utm_content", `seller_${actor.sellerId}`);
      linkUrl = u.toString();
    }
  }

  const postKey = `post_${randomUUID()}`;
  const { data: post, error } = await admin.from("social_posts").insert({
    tenant_id: actor.tenantId, seller_id: actor.sellerId, author_id: actor.userId,
    body: (body.body ?? "").trim() || null, title: body.title ?? null, link_url: linkUrl,
    listing_id: listingId,
    status: when === "schedule" ? "scheduled" : when === "now" ? "publishing" : "draft",
    scheduled_at: when === "schedule" ? new Date(body.scheduledAt!).toISOString() : null,
    idempotency_key: postKey,
  }).select("id").single();
  if (error || !post) return NextResponse.json({ error: error?.message ?? "Could not create the post." }, { status: 500 });

  const targets = accounts.map((a) => {
    const opts = body.targetOptions?.[a.id] ?? {};
    const metadata: Record<string, unknown> = {};
    if (opts.channel) metadata.channel = opts.channel;
    if (opts.subreddit) metadata.subreddit = opts.subreddit;
    if (opts.boardId) metadata.boardId = opts.boardId;
    if (opts.locationId) metadata.locationId = opts.locationId;
    return {
      post_id: post.id, tenant_id: actor.tenantId, seller_id: actor.sellerId,
      social_account_id: a.id, platform: a.platform,
      body_override: null, metadata,
      title_override: opts.title ?? null,
      idempotency_key: `${postKey}:${a.id}`,
      status: "queued" as const,
    };
  });
  // title_override is not a column — fold it into metadata instead
  const targetRows = targets.map(({ title_override, ...t }) => ({ ...t, metadata: { ...t.metadata, ...(title_override ? { title: title_override } : {}) } }));
  const { error: tErr } = await admin.from("social_post_targets").insert(targetRows);
  if (tErr) return NextResponse.json({ error: tErr.message }, { status: 500 });

  for (const url of body.mediaUrls ?? []) {
    const { data: asset } = await admin.from("social_media_assets").insert({
      tenant_id: actor.tenantId, seller_id: actor.sellerId, kind: "image", source: "url", external_url: url,
    }).select("id").single();
    if (asset) await admin.from("social_post_media").insert({ post_id: post.id, media_asset_id: asset.id });
  }

  await audit({ tenantId: actor.tenantId, sellerId: actor.sellerId, actorId: actor.userId, action: "social_post.create", resourceType: "social_post", resourceId: post.id, after: { when, accounts: accounts.length } });

  if (when === "now") {
    const finalStatus = await processPost(admin, post.id);
    return NextResponse.json({ ok: true, postId: post.id, status: finalStatus });
  }
  return NextResponse.json({ ok: true, postId: post.id, status: when === "schedule" ? "scheduled" : "draft" });
}
