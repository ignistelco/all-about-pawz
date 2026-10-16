// Series materialization — the worker turns due post_series rows into real
// scheduled posts (targets + media linked), then advances the series clock.
// Idempotent enough for cron: next_run_at only advances after the post row
// exists, so a crash re-creates at most one duplicate window per minute.
import type { SupabaseClient } from "@supabase/supabase-js";
import { nextSeriesRun } from "./time";

type Admin = SupabaseClient;

export async function materializeSeries(admin: Admin, limit = 10): Promise<number> {
  const now = new Date();
  const { data: due } = await admin.from("social_post_series")
    .select("*").eq("status", "active").is("deleted_at", null).lte("next_run_at", now.toISOString())
    .order("next_run_at").limit(limit);
  let created = 0;
  for (const s of due ?? []) {
    const postKey = crypto.randomUUID();
    const { data: post, error } = await admin.from("social_posts").insert({
      tenant_id: s.tenant_id, seller_id: s.seller_id, author_id: s.author_id,
      body: s.body, title: s.title, link_url: s.link_url,
      status: "scheduled", scheduled_at: s.next_run_at, series_id: s.id,
      idempotency_key: postKey,
    }).select("id").single();
    if (error || !post) continue;
    // Targets need each account's platform — look them up once.
    const { data: accounts } = await admin.from("social_accounts").select("id, platform").in("id", s.target_account_ids as string[]);
    for (const acc of accounts ?? []) {
      await admin.from("social_post_targets").insert({
        post_id: post.id, tenant_id: s.tenant_id, seller_id: s.seller_id, social_account_id: acc.id, platform: acc.platform,
        metadata: (s.platform_specific ?? {}) as Record<string, unknown>, status: "queued",
        idempotency_key: `${postKey}:${acc.id}`,
      });
    }
    let pos = 0;
    for (const mid of (s.media_asset_ids as string[]) ?? []) {
      await admin.from("social_post_media").insert({ post_id: post.id, media_asset_id: mid, tenant_id: s.tenant_id, position: pos++ });
    }
    // Host schema (20261127): the series row carries `interval` (not
    // interval_count), a single `weekday` (not days_of_week), and no
    // ends_at / runs_created columns — advance only what exists.
    const next = nextSeriesRun(
      { frequency: s.frequency, intervalCount: s.interval ?? 1, daysOfWeek: s.weekday != null ? [s.weekday] : [], timeLocal: s.time_local, timezone: s.timezone },
      new Date(s.next_run_at),
    );
    await admin.from("social_post_series").update({
      next_run_at: next.toISOString(), updated_at: new Date().toISOString(),
    }).eq("id", s.id);
    created++;
  }
  return created;
}
