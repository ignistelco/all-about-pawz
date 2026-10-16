import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

// GET/POST /api/seller/account/onboarding-settings (§1.6, §1.7) — the
// post-onboarding settings surface the wizard promised but never had.
//
// Steps 5 (customer favorites) and 7 (global markets) persist their
// choices ONLY as JSON in seller_onboarding_state.data — there is no
// markets table, no favorites consumer, and no other write target. So
// this endpoint reads and writes THOSE SAME ROWS (same steps, same
// keys) so the data stays one thing no matter where it was entered:
//
//   step-5: { placements: string[], primary_categories: string[], tagline: string }
//   step-7: { regions: string[] }
//
// GET  → { step5: <data|null>, step7: <data|null> } — the current
//         values, exactly as the wizard wrote them.
// POST → { step: "step-5"|"step-7", data } — merges the supplied keys
//         into the step's existing data (keys the wizard wrote that
//         the form doesn't touch are preserved), upserting the row and
//         keeping its completed status.
// PLACEMENTS / REGIONS / CATEGORIES below mirror the wizard's option
// lists so the settings form validates against the same vocabulary.
export const PLACEMENTS = ["homepage", "category", "deals", "email"] as const;
export const REGIONS = ["us", "ca", "uk", "eu", "au"] as const;
export const CATEGORIES = [
  "Dog food",
  "Dog toys",
  "Cat food",
  "Cat toys",
  "Grooming",
  "Health & wellness",
  "Accessories",
] as const;

const STEP_TO_GROUP: Record<string, "step5" | "step7"> = {
  "step-5": "step5",
  "step-7": "step7",
};

function validate(step: string, data: Record<string, unknown>): string | null {
  if (step === "step-5") {
    if ("placements" in data) {
      if (
        !Array.isArray(data.placements) ||
        (data.placements as unknown[]).some(
          (p) => !(PLACEMENTS as readonly string[]).includes(String(p)),
        )
      )
        return "placements contains an unknown placement";
    }
    if ("primary_categories" in data) {
      if (
        !Array.isArray(data.primary_categories) ||
        (data.primary_categories as unknown[]).some(
          (c) => !(CATEGORIES as readonly string[]).includes(String(c)),
        )
      )
        return "primary_categories contains an unknown category";
    }
    if ("tagline" in data && typeof data.tagline !== "string") return "tagline must be a string";
  }
  if (step === "step-7") {
    if ("regions" in data) {
      if (
        !Array.isArray(data.regions) ||
        (data.regions as unknown[]).some(
          (r) => !(REGIONS as readonly string[]).includes(String(r)),
        )
      )
        return "regions contains an unknown region";
    }
  }
  return null;
}

export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const res = await c.query(
        `SELECT step, data, status FROM public.seller_onboarding_state
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND step IN ('step-5', 'step-7')`,
        [tenant, sellerId],
      );
      const by: Record<string, Record<string, unknown> | null> = {
        step5: null,
        step7: null,
      };
      for (const row of res.rows as { step: string; data: unknown }[]) {
        const group = STEP_TO_GROUP[row.step];
        if (group && row.data && typeof row.data === "object") {
          by[group] = row.data as Record<string, unknown>;
        }
      }
      return by;
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load settings" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const step = typeof body.step === "string" ? body.step : "";
    const raw =
      body.data && typeof body.data === "object" && !Array.isArray(body.data)
        ? (body.data as Record<string, unknown>)
        : null;
    if (!STEP_TO_GROUP[step]) {
      return NextResponse.json({ error: 'step must be "step-5" or "step-7"' }, { status: 400 });
    }
    if (!raw) {
      return NextResponse.json({ error: "data is required" }, { status: 400 });
    }
    const invalid = validate(step, raw);
    if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });

    const out = await withPg(async (c) => {
      const existing = await c.query(
        `SELECT id, data FROM public.seller_onboarding_state
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND step = $3
          LIMIT 1`,
        [tenant, sellerId, step],
      );
      const current =
        existing.rows[0]?.data && typeof existing.rows[0].data === "object"
          ? (existing.rows[0].data as Record<string, unknown>)
          : {};
      const merged = { ...current, ...raw };
      if (existing.rows[0]) {
        await c.query(
          `UPDATE public.seller_onboarding_state
              SET data = $1::jsonb, updated_at = now()
            WHERE id = $2::uuid`,
          [JSON.stringify(merged), String(existing.rows[0].id)],
        );
      } else {
        await c.query(
          `INSERT INTO public.seller_onboarding_state (tenant_id, seller_id, step, status, data)
           VALUES ($1, $2::uuid, $3, 'completed', $4::jsonb)`,
          [tenant, sellerId, step, JSON.stringify(merged)],
        );
      }
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "account.onboarding_settings_saved",
        entityType: "seller_onboarding_state",
        afterState: { step, data: raw },
        ipAddress: requestIp(req),
      });
      return { data: merged };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json({ ok: true, step, data: out.data });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to save settings" },
      { status: 500 },
    );
  }
}
