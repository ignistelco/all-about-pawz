import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";
import { getActorIdFromRequest } from "@/lib/quick-actions/audit";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

const STATUSES = ["draft", "active", "archived"];

// PATCH /api/admin/ai-ops/prompts/[id] -> edit text (bumps version) and/or status
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const denied = await requireModuleApi("ai_ops", "write");
  if (denied) return denied;
  const { id } = await ctx.params;
  const b = await req.json().catch(() => ({}));
  const tenant = resolveTenantId(req);

  const hasText = typeof b.prompt_text === "string";
  const status = b.status !== undefined ? String(b.status).trim() : null;
  if (status !== null && !STATUSES.includes(status)) {
    return NextResponse.json({ error: `status must be one of: ${STATUSES.join(", ")}` }, { status: 400 });
  }
  if (!hasText && status === null) {
    return NextResponse.json({ error: "nothing to update" }, { status: 400 });
  }
  const actorId = await getActorIdFromRequest(req).catch(() => null);
  try {
    const out = await withPg(async (c) => {
      const { rows } = await c.query(
        `UPDATE public.ai_prompts
            SET prompt_text = CASE WHEN $3 THEN $4 ELSE prompt_text END,
                version = CASE WHEN $3 THEN version + 1 ELSE version END,
                status = coalesce($5, status),
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2::uuid
          RETURNING id, name, feature, prompt_text, version, status, created_at, updated_at`,
        [tenant, id, hasText, hasText ? String(b.prompt_text) : null, status]
      );
      if (rows[0]) {
        await writeSellerAudit(c, {
          tenantId: tenant,
          actorId,
          action: "ai_prompt.updated",
          entityType: "ai_prompt",
          entityId: id,
          afterState: { version: rows[0].version, status: rows[0].status, text_edited: hasText },
          ipAddress: requestIp(req),
        });
      }
      return rows[0] || null;
    });
    if (out === null) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if (!out) return NextResponse.json({ error: "prompt not found" }, { status: 404 });
    return NextResponse.json({ prompt: out });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "ai prompt update failed" }, { status: 500 });
  }
}
