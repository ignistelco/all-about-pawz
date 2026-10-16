import { NextRequest, NextResponse } from "next/server"
import { pgQueryStrict } from "@/lib/pg"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { createMuxDirectUpload, muxConfig } from "@/lib/mux"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/admin/lms/mux-upload — start a lesson-video upload to Mux.
//
// Creates the lms.mux_video_assets row FIRST (its id rides as the Mux
// passthrough so the webhook can complete the record), then asks Mux
// for a direct-upload URL the authoring surface uploads the file to
// browser-side. Playback policy is "signed" — learners get signed
// stream URLs, never public asset URLs.
//
// Body: { lessonId?: string, courseId?: string } — either may be
// attached later; the row exists from the moment the upload starts so
// an abandoned upload is visible as waiting_upload, never invisible.
// Answers 503 honestly when Mux API credentials are not configured.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("lms", "write")
  if (denied) return denied
  if (!muxConfig().apiConfigured) {
    return NextResponse.json(
      { error: "Mux is not configured on this deployment (MUX_TOKEN_ID / MUX_TOKEN_SECRET missing)." },
      { status: 503 },
    )
  }
  const b = await req.json().catch(() => null)
  const lessonId =
    typeof b?.lessonId === "string" && UUID_RE.test(b.lessonId) ? b.lessonId : null
  const courseId =
    typeof b?.courseId === "string" && UUID_RE.test(b.courseId) ? b.courseId : null
  const tenant = resolveTenantId(req)
  const origin =
    req.headers.get("origin") ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    "https://www.aapawz.com"

  try {
    const rows = await pgQueryStrict<{ id: string }>(
      `INSERT INTO lms.mux_video_assets (tenant_id, lesson_id, course_id, status)
       VALUES ($1, $2::uuid, $3::uuid, 'waiting_upload')
       RETURNING id`,
      [tenant, lessonId, courseId],
    )
    const rowId = rows[0].id
    const upload = await createMuxDirectUpload({
      corsOrigin: origin,
      passthrough: rowId,
    })
    await pgQueryStrict(
      `UPDATE lms.mux_video_assets
          SET mux_upload_id = $2, status = 'uploading', updated_at = now()
        WHERE id = $1::uuid`,
      [rowId, upload.id],
    )
    return NextResponse.json({
      ok: true,
      assetRowId: rowId,
      uploadId: upload.id,
      uploadUrl: upload.url,
    })
  } catch (e) {
    if ((e as { code?: string })?.code === "42P01") {
      return NextResponse.json(
        { error: "The Mux video store is not provisioned yet (migration 20261084 unapplied)." },
        { status: 503 },
      )
    }
    console.error("[admin/lms/mux-upload]", e)
    return NextResponse.json(
      { error: "The upload could not be started. Please try again." },
      { status: 500 },
    )
  }
}
