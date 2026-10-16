import { NextRequest, NextResponse } from "next/server";
import { sellerActor, createServiceClient, audit } from "@/lib/social/host";
import { processPost, rollupPost } from "@/lib/social/publish/engine";
import { sellerSectionGuard } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// /api/seller/social/posts/[id] — one post, this seller's only.
// POST actions: publish_now | retry | retry_unknown (requires
// confirm:true — the double-post guard) | confirm_handoff | cancel.
async function ownPost(id: string) {
  const actor = await sellerActor();
  if (!actor) return { error: NextResponse.json({ error: "Not authenticated as a seller" }, { status: 401 }) };
  const admin = createServiceClient();
  const { data: post } = await admin.from("social_posts").select("*").eq("id", id)
    .eq("tenant_id", actor.tenantId).eq("seller_id", actor.sellerId).maybeSingle();
  if (!post) return { error: NextResponse.json({ error: "Post not found" }, { status: 404 }) };
  return { actor, admin, post };
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const { id } = await params;
  const got = await ownPost(id);
  if ("error" in got) return got.error;
  const { admin } = got;
  const { data: targets } = await admin.from("social_post_targets")
    .select("id, platform, status, platform_url, platform_post_id, error_code, error_message, handoff_completed_at, social_account_id, social_accounts(display_name, handle)")
    .eq("post_id", id).order("created_at");
  const { data: attempts } = await admin.from("social_publish_attempts")
    .select("id, post_target_id, attempt_no, result, error_code, error_message, started_at, finished_at")
    .in("post_target_id", (targets ?? []).map((t) => t.id)).order("started_at", { ascending: false });
  return NextResponse.json({ post: got.post, targets: targets ?? [], attempts: attempts ?? [] });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const { id } = await params;
  const got = await ownPost(id);
  if ("error" in got) return got.error;
  const { admin, post } = got;
  if (post.status !== "draft" && post.status !== "scheduled") return NextResponse.json({ error: "Only drafts and scheduled posts can be edited." }, { status: 409 });
  const body = await req.json().catch(() => null) as { body?: string; title?: string; scheduledAt?: string } | null;
  const patch: Record<string, unknown> = {};
  if (body?.body !== undefined) patch.body = body.body;
  if (body?.title !== undefined) patch.title = body.title;
  if (body?.scheduledAt) { patch.scheduled_at = new Date(body.scheduledAt).toISOString(); patch.status = "scheduled"; }
  const { error } = await admin.from("social_posts").update(patch).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const { id } = await params;
  const got = await ownPost(id);
  if ("error" in got) return got.error;
  const { admin, post } = got;
  if (post.status === "publishing") return NextResponse.json({ error: "That post is publishing right now." }, { status: 409 });
  await admin.from("social_post_media").delete().eq("post_id", id);
  await admin.from("social_post_targets").delete().eq("post_id", id);
  await admin.from("social_posts").delete().eq("id", id);
  return NextResponse.json({ ok: true });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const { id } = await params;
  const got = await ownPost(id);
  if ("error" in got) return got.error;
  const { actor, admin, post } = got;
  const body = await req.json().catch(() => null) as { action?: string; targetId?: string; confirm?: boolean } | null;
  const action = body?.action;
  try {
    if (action === "publish_now") {
      await admin.from("social_posts").update({ status: "publishing", scheduled_at: null }).eq("id", id);
      const status = await processPost(admin, id);
      return NextResponse.json({ ok: true, status });
    }
    if (action === "retry" || action === "retry_unknown") {
      const { data: target } = await admin.from("social_post_targets").select("*").eq("id", body?.targetId ?? "").eq("post_id", id).maybeSingle();
      if (!target) return NextResponse.json({ error: "Target not found" }, { status: 404 });
      if (target.status === "unknown" && !(action === "retry_unknown" && body?.confirm === true)) {
        return NextResponse.json({ error: "This target's outcome is unknown — it may already be posted. Check the platform first, then retry with confirm:true." }, { status: 409 });
      }
      if (!["failed", "unknown"].includes(target.status)) return NextResponse.json({ error: `A ${target.status} target can't be retried.` }, { status: 409 });
      await admin.from("social_post_targets").update({ status: "queued", error_code: null, error_message: null }).eq("id", target.id);
      await admin.from("social_posts").update({ status: "publishing" }).eq("id", id);
      const status = await processPost(admin, id);
      await audit({ tenantId: actor.tenantId, sellerId: actor.sellerId, actorId: actor.userId, action: action === "retry_unknown" ? "social_post.retry_unknown_confirmed" : "social_post.retry", resourceType: "social_post", resourceId: id });
      return NextResponse.json({ ok: true, status });
    }
    if (action === "confirm_handoff") {
      const { data: target } = await admin.from("social_post_targets").select("*").eq("id", body?.targetId ?? "").eq("post_id", id).maybeSingle();
      if (!target) return NextResponse.json({ error: "Target not found" }, { status: 404 });
      if (target.status !== "handoff_pending") return NextResponse.json({ error: "That target is not waiting on a handoff." }, { status: 409 });
      await admin.from("social_post_targets").update({ status: "skipped", handoff_completed_at: new Date().toISOString() }).eq("id", target.id);
      const status = await rollupPost(admin, id);
      return NextResponse.json({ ok: true, status });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Action failed" }, { status: 500 });
  }
  void post;
}
