import { NextRequest, NextResponse } from "next/server";
import { sessionForPortal } from "@/lib/portal-session-scope";
import { getMuxLessonPlayback } from "@/lib/lms/learning-loop";

// ============================================================================
// GET /api/customer/learn/video?asset=<lms.mux_video_assets row id> —
// signed Mux playback URLs for one lesson video, enrollment-gated at
// the lib level (the same gate as the lesson read). The block in the
// lesson names the asset row; the playback id itself never reaches
// the client — only short-lived signed stream URLs do.
//
// Honest failures, plain language: asset not ready yet (still
// processing at Mux), and signing_unavailable — the deployment's Mux
// signing key cannot mint tokens (the key stored 2026-10-16 is
// corrupt; the owner re-pastes it in Vercel). No dead URLs are ever
// handed out in place of either state.
// ============================================================================

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  try {
    const { user } = await sessionForPortal("customer");
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);

    const asset = String(req.nextUrl.searchParams.get("asset") || "");
    if (!UUID_RE.test(asset)) return noStore({ error: "video_not_found" }, 404);

    const result = await getMuxLessonPlayback(user.authUserId, asset);
    if (!result.ok) {
      switch (result.reason) {
        case "not_found":
          return noStore({ error: "video_not_found" }, 404);
        case "not_enrolled":
          return noStore({ error: "not_enrolled" }, 403);
        case "not_ready":
          return noStore(
            { error: "video_processing", message: "This video is still processing. Check back in a few minutes." },
            409,
          );
        case "signing_unavailable":
          return noStore(
            { error: "playback_unavailable", message: "Video playback is temporarily unavailable. The school has been notified." },
            503,
          );
        case "store_missing":
          return noStore(
            { error: "playback_unavailable", message: "Video playback is not set up yet." },
            503,
          );
      }
    }
    return noStore({
      hlsUrl: result.hlsUrl,
      mp4Url: result.mp4Url,
      durationSeconds: result.durationSeconds,
    });
  } catch (err) {
    console.error("[GET /api/customer/learn/video]", err);
    return noStore({ error: "Failed to load this video" }, 500);
  }
}
