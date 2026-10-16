import { NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { requireModuleApi } from "@/lib/admin/modules"
import { muxConfig, playbackKeyStatus } from "@/lib/mux"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/admin/mux/status — the Mux layer's honest state for the
// admin surfaces: which credentials are present (presence only —
// values are never returned), whether the playback signing key can
// actually sign (the verdict is re-derived from the live env; the
// 2026-10-16 stored value could NOT, and this endpoint says so until
// the owner re-pastes it), and the two stores' row counts by status.
// Missing tables report as null (migration 20261084 unapplied), not 0.

export async function GET() {
  const denied = await requireModuleApi("telemed", "read")
  if (denied) return denied
  const cfg = muxConfig()
  const key = playbackKeyStatus()

  const countByStatus = async (
    table: string,
  ): Promise<Record<string, number> | null> => {
    try {
      const rows = await pgQuery<{ status: string; n: number }>(
        `SELECT status, count(*)::int AS n FROM ${table} GROUP BY status`,
      )
      const out: Record<string, number> = {}
      for (const r of rows) out[r.status] = Number(r.n)
      return out
    } catch {
      return null
    }
  }

  const [recordings, lessonVideos] = await Promise.all([
    countByStatus("clinical.consult_recordings"),
    countByStatus("lms.mux_video_assets"),
  ])

  return NextResponse.json({
    configured: {
      api: cfg.apiConfigured,
      webhook: cfg.webhookConfigured,
      signingKeyId: Boolean(cfg.signingKeyId),
    },
    playbackSigning: key.ok
      ? { ok: true, bits: key.bits }
      : { ok: false, reason: key.reason },
    stores: { recordings, lessonVideos },
  })
}
