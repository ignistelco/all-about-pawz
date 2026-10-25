// Publishing engine — the worker brain. Invoked by:
//   * POST /api/v1/posts (publish-now fast path, after the response is queued)
//   * GET  /api/cron/publish-due (scheduled posts + outbox retries + token refresh)
// Guarantees from the DB layer: every attempt is a row, publishing is
// idempotent per post_target, partial success is a first-class outcome.
import type { SupabaseClient } from "@supabase/supabase-js";
import { adapterForAccount, uiPlatformForAccount } from "../platforms/registry";
import { readTokens, storeTokens } from "../platforms/tokens";
import { getOperatorKeys } from "../platforms/operator-keys";
import { metaLongLived, refreshAccessToken } from "../platforms/oauth";
import { PublishError, type AccountContext, type PublishInput } from "../platforms/types";
import { PLATFORM_CONFIG } from "../platforms/config";
import { getCapabilities, mediaProblem } from "../platforms/capabilities";

type Admin = SupabaseClient;

async function markRefreshFailed(admin: Admin, account: any, message: string) {
  await admin.from("social_accounts").update({
    access_status: "refresh_failed", last_refresh_error: message.slice(0, 500),
  }).eq("id", account.id);
}

/** Returns true when the account's token is usable. A failed refresh is
 * RECORDED on the account (access_status=refresh_failed + the error) and the
 * publish aborts with a named error — never swallowed (audit defect #5). */
async function refreshIfNeeded(admin: Admin, account: any): Promise<boolean> {
  if (!account.expires_at || new Date(account.expires_at).getTime() > Date.now() + 5 * 60_000) return true;
  let tokens: { accessToken: string; refreshToken: string | null };
  try { tokens = await readTokens(admin, account.id); }
  catch { await markRefreshFailed(admin, account, "Stored token could not be read/decrypted."); return false; }
  if (!tokens.refreshToken) {
    await markRefreshFailed(admin, account, "Access token expired and no refresh token is stored. Reconnect the account.");
    return false;
  }
  const ui = uiPlatformForAccount(account);
  try {
    if (ui === "bluesky") {
      const res = await fetch("https://bsky.social/xrpc/com.atproto.server.refreshSession", {
        method: "POST", headers: { authorization: `Bearer ${tokens.refreshToken}` },
      });
      const j: any = await res.json().catch(() => null);
      if (!res.ok || !j?.accessJwt) throw new Error(`Bluesky refresh failed (${res.status}).`);
      await storeTokens(admin, { socialAccountId: account.id, tenantId: account.tenant_id, accessToken: j.accessJwt, refreshToken: j.refreshJwt ?? tokens.refreshToken, expiresAt: new Date(Date.now() + 2 * 3600_000).toISOString() });
    } else if (ui === "facebook" || ui === "instagram" || ui === "threads") {
      const keys = await getOperatorKeys(ui);
      const t = await metaLongLived(ui, keys, tokens.accessToken);
      if (t.accessToken !== tokens.accessToken) {
        await storeTokens(admin, { socialAccountId: account.id, tenantId: account.tenant_id, accessToken: t.accessToken, refreshToken: tokens.refreshToken, expiresAt: t.expiresIn ? new Date(Date.now() + t.expiresIn * 1000).toISOString() : null });
      }
    } else {
      const keys = await getOperatorKeys(ui);
      const t = await refreshAccessToken(ui, keys, tokens.refreshToken);
      await storeTokens(admin, { socialAccountId: account.id, tenantId: account.tenant_id, accessToken: t.accessToken, refreshToken: t.refreshToken ?? tokens.refreshToken, expiresAt: t.expiresIn ? new Date(Date.now() + t.expiresIn * 1000).toISOString() : null });
    }
    await admin.from("social_accounts").update({ status: "connected", access_status: "approved", last_refresh_error: null, last_health_check_at: new Date().toISOString() }).eq("id", account.id);
    return true;
  } catch (e) {
    await markRefreshFailed(admin, account, e instanceof Error ? e.message : "Token refresh failed.");
    return false;
  }
}

async function buildContext(admin: Admin, account: any): Promise<AccountContext> {
  const ui = uiPlatformForAccount(account);
  let accessToken = "";
  let refreshToken: string | null = null;
  try { const t = await readTokens(admin, account.id); accessToken = t.accessToken; refreshToken = t.refreshToken; } catch { /* bot/operator flows have no per-user token */ }
  const operator = await getOperatorKeys(ui);
  const metadata = { ...(account.metadata ?? {}) } as Record<string, unknown>;
  let platformAccountId: string = account.platform_account_id;
  if (account.platform === "google_business" && typeof metadata.locationName === "string" && metadata.locationName) {
    // Adapter needs the full resource name accounts/{a}/locations/{l}; users
    // normally enter just locations/{l} and we combine it with the account name.
    platformAccountId = metadata.locationName.startsWith("accounts/") ? metadata.locationName : `${account.platform_account_id}/${metadata.locationName}`;
  }
  return { platformAccountId, handle: account.handle, accessToken, refreshToken, metadata, operator };
}

export async function processTarget(admin: Admin, post: any, target: any): Promise<void> {
  const { data: account } = await admin.from("social_accounts").select("*").eq("id", target.social_account_id).maybeSingle();
  if (!account) { await admin.from("social_post_targets").update({ status: "failed", error_code: "account_missing", error_message: "Connected account no longer exists." }).eq("id", target.id); return; }
  const tokenOk = await refreshIfNeeded(admin, account);
  if (!tokenOk) {
    await admin.from("social_post_targets").update({ status: "failed", error_code: "token_refresh_failed", error_message: "The account's token could not be refreshed — the account is flagged on the Accounts page. Reconnect it, then retry." }).eq("id", target.id);
    return;
  }
  const { count } = await admin.from("social_publish_attempts").select("id", { count: "exact", head: true }).eq("post_target_id", target.id);
  const attemptNo = (count ?? 0) + 1;
  const { data: mediaRows } = await admin.from("social_post_media").select("media_asset_id").eq("post_id", post.id).order("position");
  const media: PublishInput["media"] = [];
  for (const m of mediaRows ?? []) {
    const { data: asset } = await admin.from("social_media_assets").select("storage_path, mime_type").eq("id", m.media_asset_id).maybeSingle();
    if (asset) {
      // Bucket is always 'media'; storage_path is the path inside it.
      // The signed URL is what platforms fetch (Instagram requires a public URL).
      const { data: signed } = await admin.storage.from("media").createSignedUrl(asset.storage_path, 3600);
      if (signed?.signedUrl) media.push({ url: signed.signedUrl, mimeType: asset.mime_type });
    }
  }
  // Stable per-target idempotency: the SAME key anchors every attempt of
  // this target (attempt rows suffix it for their own uniqueness). It is
  // never regenerated per attempt (audit defect #2).
  const targetKey = (target.idempotency_key as string | null) ?? target.id;
  const { data: attempt } = await admin.from("social_publish_attempts").insert({
    post_target_id: target.id, tenant_id: target.tenant_id, seller_id: target.seller_id, attempt_no: attemptNo,
    idempotency_key: `${targetKey}#${attemptNo}`,
  }).select("id").single();
  await admin.from("social_post_targets").update({ status: "publishing" }).eq("id", target.id);
  const caps = await getCapabilities(admin);
  const capProblem = mediaProblem(caps.get(account.platform), media);
  if (capProblem) {
    await admin.from("social_post_targets").update({ status: "failed", error_code: "capability", error_message: capProblem }).eq("id", target.id);
    if (attempt) await admin.from("social_publish_attempts").update({ finished_at: new Date().toISOString(), result: "terminal_error", error_code: "capability", error_message: capProblem }).eq("id", attempt.id);
    return;
  }
  const adapter = adapterForAccount(account);
  const input: PublishInput = {
    body: target.body_override ?? post.body ?? "", title: post.title ?? null, linkUrl: post.link_url ?? null,
    media, idempotencyKey: targetKey, platformSpecific: (target.metadata ?? {}) as Record<string, unknown>,
  };
  try {
    const problems = adapter.validate?.(input, await buildContext(admin, account)) ?? [];
    if (problems.length) throw new PublishError("validation", problems.join(" "));
    const ctxAccount = await buildContext(admin, account);
    const result = await adapter.publish(input, ctxAccount);
    const cfg = PLATFORM_CONFIG[adapter.platform];
    if (cfg.capability === "user_handoff") {
      // A handoff is NOT a publish: the user still has to complete it in the
      // platform's own app and confirm here. Nothing auto-completes it.
      await admin.from("social_post_targets").update({ status: "handoff_pending", platform_post_id: result.platformPostId, error_message: null }).eq("id", target.id);
    } else {
      await admin.from("social_post_targets").update({ status: "published", platform_post_id: result.platformPostId, platform_url: result.url ?? null, published_at: new Date().toISOString(), error_code: null, error_message: null }).eq("id", target.id);
    }
    if (attempt) await admin.from("social_publish_attempts").update({ finished_at: new Date().toISOString(), result: "success" }).eq("id", attempt.id);
  } catch (e: any) {
    const ambiguous = e instanceof PublishError ? e.ambiguous : true; // unknown errors post-dispatch are ambiguous
    const retryable = e instanceof PublishError ? e.retryable : false;
    const code = e instanceof PublishError ? e.code : "publish_failed";
    const message = String(e?.message ?? e).slice(0, 1000);
    if (ambiguous) {
      // The platform may already have this post. Do NOT requeue: park the
      // target as 'unknown' for a human retry decision (audit defect #2).
      await admin.from("social_post_targets").update({ status: "unknown", error_code: "ambiguous_outcome", error_message: `Outcome unknown — the request may have reached the platform, so it was NOT auto-retried (retrying could double-post). Check the platform, then retry from the post page if it never appeared. Original error: ${message}` }).eq("id", target.id);
      if (attempt) await admin.from("social_publish_attempts").update({ finished_at: new Date().toISOString(), result: "unknown", error_code: code, error_message: message }).eq("id", attempt.id);
      return;
    }
    await admin.from("social_post_targets").update({ status: retryable ? "queued" : "failed", error_code: code, error_message: message }).eq("id", target.id);
    if (attempt) await admin.from("social_publish_attempts").update({ finished_at: new Date().toISOString(), result: retryable ? "retryable_error" : "terminal_error", error_code: code, error_message: message }).eq("id", attempt.id);
    if (retryable) {
      await admin.from("social_outbox_events").insert({
        tenant_id: target.tenant_id, seller_id: target.seller_id, aggregate_type: "post_target", aggregate_id: target.id,
        event_type: "post.publish", payload: { postId: post.id, targetId: target.id },
        next_attempt_at: new Date(Date.now() + Math.min(2 ** attemptNo, 60) * 60_000).toISOString(),
      });
    }
  }
}

export async function rollupPost(admin: Admin, postId: string): Promise<string> {
  const { data: targets } = await admin.from("social_post_targets").select("status, handoff_completed_at").eq("post_id", postId);
  const list = targets ?? [];
  const done = list.filter((t) => t.status === "published" || (t.status === "skipped" && t.handoff_completed_at)).length;
  const failed = list.filter((t) => t.status === "failed").length;
  const pending = list.filter((t) => ["queued", "publishing", "uploading"].includes(t.status)).length;
  const unknown = list.filter((t) => t.status === "unknown").length;
  const handoffPending = list.filter((t) => t.status === "handoff_pending" || (t.status === "skipped" && !t.handoff_completed_at)).length;
  // 'published' requires EVERY target published or handoff completed by the
  // user (audit defect #6). Unknown outcomes and pending handoffs surface as
  // needs_attention / partially_published — never as published.
  let status = "publishing";
  if (pending > 0) status = "publishing";
  else if (unknown > 0) status = "needs_attention";
  else if (handoffPending > 0) status = done > 0 ? "partially_published" : "needs_attention";
  else if (failed === 0 && done === list.length && list.length > 0) status = "published";
  else if (done > 0) status = "partially_published";
  else status = "failed";
  const { data: before } = await admin.from("social_posts").select("status").eq("id", postId).maybeSingle();
  await admin.from("social_posts").update({ status }).eq("id", postId);
  const terminal = ["published", "partially_published", "failed", "needs_attention"].includes(status);
  if (terminal && before?.status !== status) {
    const { data: post } = await admin.from("social_posts").select("*").eq("id", postId).maybeSingle();
    if (post) { const { deliverPostWebhooks } = await import("./webhooks"); await deliverPostWebhooks(admin, post, status).catch(() => null); }
  }
  return status;
}

export async function processPost(admin: Admin, postId: string): Promise<string> {
  const { data: post } = await admin.from("social_posts").select("*").eq("id", postId).maybeSingle();
  if (!post) return "missing";
  const { data: targets } = await admin.from("social_post_targets").select("*").eq("post_id", postId).eq("status", "queued");
  for (const t of targets ?? []) await processTarget(admin, post, t);
  return rollupPost(admin, postId);
}

export async function enqueuePublish(admin: Admin, tenantId: string, sellerId: string, postId: string) {
  await admin.from("social_outbox_events").insert({
    tenant_id: tenantId, seller_id: sellerId, aggregate_type: "post", aggregate_id: postId,
    event_type: "post.publish", payload: { postId },
  });
}

/** Cron entry: due scheduled posts, then pending outbox events. */
export async function runWorker(admin: Admin, limit = 25): Promise<{ scheduled: number; events: number; series?: number }> {
  const nowIso = new Date().toISOString();
  const { materializeSeries } = await import("../scheduling/engine");
  const seriesCreated = await materializeSeries(admin).catch(() => 0);
  const { data: due } = await admin.from("social_posts").select("id, tenant_id, seller_id").eq("status", "scheduled").lte("scheduled_at", nowIso).limit(limit);
  for (const p of due ?? []) {
    // Conditional claim (perf/queue hardening, 2026-10-24): the status
    // flip must WIN against the status we read — two overlapping worker
    // runs used to both flip and both enqueue, double-publishing the
    // post. Only the run whose update actually transitions the row
    // enqueues it.
    const { data: claimedPost } = await admin.from("social_posts")
      .update({ status: "publishing" }).eq("id", p.id).eq("status", "scheduled").select("id");
    if (!claimedPost || claimedPost.length === 0) continue;
    await enqueuePublish(admin, p.tenant_id, p.seller_id, p.id);
  }
  const { data: events } = await admin.from("social_outbox_events")
    .select("*").in("status", ["pending", "processing"]).lte("next_attempt_at", nowIso)
    .order("next_attempt_at").limit(limit);
  let processed = 0;
  for (const ev of events ?? []) {
    // Compare-and-swap claim (perf/queue hardening, 2026-10-24): the
    // claim update is guarded by the (status, attempts) pair we read,
    // and the claim itself mutates both — so exactly one of two racing
    // workers transitions the row; the loser's update matches nothing
    // and it skips the event. This is the SKIP LOCKED guarantee in the
    // PostgREST idiom this engine is written in (the old unguarded
    // flip let overlapping runs process the same event twice).
    let claim = admin.from("social_outbox_events")
      .update({ status: "processing", attempts: (ev.attempts ?? 0) + 1 })
      .eq("id", ev.id)
      .eq("status", ev.status);
    claim = ev.attempts == null ? claim.is("attempts", null) : claim.eq("attempts", ev.attempts);
    const { data: claimed } = await claim.select("id");
    if (!claimed || claimed.length === 0) continue;
    try {
      const payload = (ev.payload ?? {}) as any;
      if (payload.postId) await processPost(admin, payload.postId);
      await admin.from("social_outbox_events").update({ status: "done", processed_at: new Date().toISOString() }).eq("id", ev.id);
      processed++;
    } catch {
      const attempts = (ev.attempts ?? 0) + 1;
      await admin.from("social_outbox_events").update({
        status: attempts >= 8 ? "dead" : "pending",
        next_attempt_at: new Date(Date.now() + Math.min(2 ** attempts, 120) * 60_000).toISOString(),
      }).eq("id", ev.id);
    }
  }
  return { scheduled: due?.length ?? 0, events: processed, series: seriesCreated };
}
