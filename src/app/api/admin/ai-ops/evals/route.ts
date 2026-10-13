import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";

export const dynamic = "force-dynamic";

// B.11 Evals — public.ai_evals (exists live): one row per eval run, linked to
// the model and/or prompt it exercised. Pass rate rides in results jsonb
// (results.pass_rate) when the runner reports it; score is the run's score.

const COLS = `e.id, e.eval_name, e.dataset_ref, e.score::float AS score, e.status,
  e.results, e.created_at, e.model_id, e.prompt_id,
  m.name AS model_name, p.name AS prompt_name`;

const FROM = `FROM public.ai_evals e
  LEFT JOIN public.ai_models m ON m.id = e.model_id
  LEFT JOIN public.ai_prompts p ON p.id = e.prompt_id`;

export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("ai_ops", "read");
  if (denied) return denied;
  const tenant = resolveTenantId(req);
  try {
    const out = await withPg(async (c) => {
      const { rows } = await c.query(
        `SELECT ${COLS} ${FROM} WHERE e.tenant_id = $1 ORDER BY e.created_at DESC LIMIT 200`,
        [tenant]
      );
      return { evals: rows };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json(out);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "ai evals list failed" }, { status: 500 });
  }
}

// POST /api/admin/ai-ops/evals -> record an eval run
export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("ai_ops", "write");
  if (denied) return denied;
  const b = await req.json().catch(() => ({}));
  const tenant = resolveTenantId(req);
  const evalName = String(b.eval_name || "").trim();
  if (!evalName) return NextResponse.json({ error: "eval_name is required" }, { status: 400 });
  const score = b.score === null || b.score === undefined || b.score === "" ? null : Number(b.score);
  if (score !== null && Number.isNaN(score)) return NextResponse.json({ error: "score must be a number" }, { status: 400 });
  const passRate = b.pass_rate === null || b.pass_rate === undefined || b.pass_rate === "" ? null : Number(b.pass_rate);
  if (passRate !== null && (Number.isNaN(passRate) || passRate < 0 || passRate > 1)) {
    return NextResponse.json({ error: "pass_rate must be between 0 and 1" }, { status: 400 });
  }
  const status = ["pending", "running", "passed", "failed"].includes(String(b.status)) ? String(b.status) : "pending";
  const modelId = b.model_id ? String(b.model_id) : null;
  const promptId = b.prompt_id ? String(b.prompt_id) : null;
  const datasetRef = b.dataset_ref ? String(b.dataset_ref).trim() : null;
  try {
    const out = await withPg(async (c) => {
      const { rows } = await c.query(
        `INSERT INTO public.ai_evals (tenant_id, model_id, prompt_id, eval_name, dataset_ref, score, status, results)
         VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6, $7, $8::jsonb) RETURNING id`,
        [tenant, modelId, promptId, evalName, datasetRef, score, status, JSON.stringify(passRate !== null ? { pass_rate: passRate } : {})]
      );
      const { rows: full } = await c.query(`SELECT ${COLS} ${FROM} WHERE e.id = $1`, [rows[0].id]);
      return { eval: full[0] };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json(out, { status: 201 });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "ai eval create failed" }, { status: 500 });
  }
}
