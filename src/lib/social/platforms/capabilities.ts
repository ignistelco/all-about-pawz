// Runtime capability reads. Truth lives in public.platform_capabilities
// (readable by authenticated users per its RLS policy, seeded by migration
// from capabilities-data.ts). The in-code matrix is only a fallback for
// pre-migration databases — if the two ever disagree, the DB wins and the
// drift test in tests/unit/capabilities.test.ts fails CI.
import type { SupabaseClient } from "@supabase/supabase-js";
import { CAPABILITY_MATRIX, type CapabilityRow } from "./capabilities-data";

export async function getCapabilities(db: SupabaseClient): Promise<Map<string, CapabilityRow>> {
  try {
    const { data } = await db.from("social_platform_capabilities").select("*");
    if (data && data.length) {
      return new Map(data.map((r: any) => [r.platform, {
        platform: r.platform, text: r.can_publish_text, image: r.can_publish_image,
        video: r.can_publish_video, carousel: r.can_publish_carousel, maxChars: r.max_chars,
        maxVideoSeconds: r.max_video_seconds, requiresPublicMediaUrl: r.requires_public_media_url,
        requiresAppReview: r.requires_app_review, notes: r.notes ?? "",
      } as CapabilityRow]));
    }
  } catch { /* pre-migration DB — fall through */ }
  return new Map(CAPABILITY_MATRIX.map((c) => [c.platform, c]));
}

/** Media-kind support check used by the engine before any platform call. */
export function mediaProblem(cap: CapabilityRow | undefined, media: { mimeType: string }[]): string | null {
  if (!cap || !media.length) return null;
  const hasImage = media.some((m) => m.mimeType.startsWith("image/"));
  const hasVideo = media.some((m) => m.mimeType.startsWith("video/"));
  if (hasVideo && !cap.video) return `${cap.platform} does not accept video posts here (${cap.notes})`;
  if (hasImage && !cap.image && !hasVideo) return `${cap.platform} does not accept image posts here (${cap.notes})`;
  return null;
}
