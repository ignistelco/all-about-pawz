import { NextRequest, NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { getActorIdFromRequest } from "@/lib/quick-actions/audit";
import {
  createCategory,
  recordChangeCalculation,
  OperatorRefusal,
} from "@/lib/ai-ops/operator";
import { calculateChange } from "@/lib/ai-ops/operator-core";

// ---------------------------------------------------------------------------
// POST /api/admin/ai-ops/operator/actions — DIRECTED ACTIONS. A click
// executes a governed act, recorded as an ai_tasks directed_action:
//
//   act "create_category"  { name, parent_id, subcategory_name? }
//     Builds the node (and its subcategory, in the same act) on the
//     canonical taxonomy (taxonomy_nodes) through §G's write shapes.
//   act "calculate_change" { tendered_cents, total_cents }
//     The register assist: exact change in integer cents with the
//     denomination breakdown. Its seat is this action surface — the
//     computation is performed and recorded on the task.
// ---------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("ai_ops", "write");
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  const act = typeof body?.act === "string" ? body.act : "";
  const actorId = await getActorIdFromRequest(req);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
  try {
    if (act === "create_category") {
      const result = await withPg(async (c) => {
        const tenant = await resolveTenantId(c as any);
        return createCategory(c as any, tenant, actorId, ip, {
          name: typeof body?.name === "string" ? body.name : "",
          parent_id: typeof body?.parent_id === "string" ? body.parent_id : "",
          subcategory_name:
            typeof body?.subcategory_name === "string"
              ? body.subcategory_name
              : null,
        });
      });
      return NextResponse.json({ ok: true, ...result });
    }
    if (act === "calculate_change") {
      const tendered = Number(body?.tendered_cents);
      const total = Number(body?.total_cents);
      if (!Number.isFinite(tendered) || !Number.isFinite(total)) {
        return NextResponse.json(
          { error: "tendered_cents and total_cents must be numbers (integer cents)." },
          { status: 400 },
        );
      }
      const change = calculateChange(tendered, total);
      if (!change.ok) {
        return NextResponse.json({ error: change.error }, { status: 400 });
      }
      const taskId = await withPg(async (c) => {
        const tenant = await resolveTenantId(c as any);
        return recordChangeCalculation(c as any, tenant, actorId, tendered, total, {
          change_cents: change.result.change_cents,
          denominations: change.result.denominations,
        });
      });
      return NextResponse.json({
        ok: true,
        task_id: taskId,
        change_cents: change.result.change_cents,
        denominations: change.result.denominations,
      });
    }
    return NextResponse.json(
      { error: "act must be 'create_category' or 'calculate_change'." },
      { status: 400 },
    );
  } catch (e) {
    if (e instanceof OperatorRefusal) {
      const status = e.kind === "missing" ? 404 : e.kind === "state" ? 409 : 400;
      return NextResponse.json({ error: e.message }, { status });
    }
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Action failed." },
      { status: 500 },
    );
  }
}
