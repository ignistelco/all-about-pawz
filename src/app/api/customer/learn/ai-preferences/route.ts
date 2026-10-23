import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { sessionForPortal } from "@/lib/portal-session-scope"
import { GATEWAY_MODELS } from "@/lib/ai/gateway"

export const dynamic = "force-dynamic"

// ============================================================================
// Learner AI preferences — §6.16.11.1.2 (model selector) + §6.16.11.1.5
// (AI settings in Learn). GET returns the gateway's configured model
// set and the learner's saved choice (null = automatic rotation).
// PUT saves a choice — validated against the configured set, so the
// selector can only ever name a model the platform already runs.
// Stored in lms.learner_ai_preferences (migration 20261065); the
// tutor route reads it and passes it to the gateway as the first-try
// model inside the existing rotation.
// ============================================================================

const LMS_TENANT = "b2a3b20c-9816-5518-92db-f9395c063acd"

function noStore(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } })
}

export async function GET() {
  const { user } = await sessionForPortal("customer")
  if (!user) return noStore({ error: "not_signed_in" }, 401)
  const rows = await pgQuery<{ tutor_model: string | null }>(
    `SELECT tutor_model FROM lms.learner_ai_preferences WHERE tenant_id = $1 AND user_id = $2 LIMIT 1`,
    [LMS_TENANT, user.authUserId],
  ).catch(() => [] as { tutor_model: string | null }[])
  return noStore({
    models: [...GATEWAY_MODELS],
    selected: rows[0]?.tutor_model ?? null,
  })
}

export async function PUT(req: NextRequest) {
  const { user } = await sessionForPortal("customer")
  if (!user) return noStore({ error: "not_signed_in" }, 401)
  const body = (await req.json().catch(() => null)) as { model?: unknown } | null
  const model = typeof body?.model === "string" && body.model ? body.model : null
  if (model !== null && !GATEWAY_MODELS.includes(model)) {
    return noStore({ error: "unknown_model" }, 400)
  }
  await pgQuery(
    `INSERT INTO lms.learner_ai_preferences (tenant_id, user_id, tutor_model)
     VALUES ($1, $2, $3)
     ON CONFLICT (tenant_id, user_id)
     DO UPDATE SET tutor_model = EXCLUDED.tutor_model, updated_at = now()`,
    [LMS_TENANT, user.authUserId, model],
  )
  return noStore({ ok: true, selected: model })
}
