import { NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";
import { sessionForSiteFlow } from "@/lib/portal-session-scope";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/telemed/state-rules — scope of practice by state (§1.5), read
// straight off clinical.state_vcpr_rules: the same substrate the §19
// booking gate enforces (a state's virtual-VCPR rule is shown to the pet
// owner before a consult can be booked). Platform reference data — no
// tenant column, 51 rows (50 states + DC) — read-only here; the rules
// themselves are maintained as platform data, never from this surface.
// Any signed-in user may read it: the portal's partners practice under
// these rules and the admin desk reviews against them.
// ============================================================================

export interface StateRuleRow {
  state_code: string;
  state_name: string;
  virtual_vcpr_allowed: boolean;
  requires_synchronous_video: boolean;
  max_non_antimicrobial_days: number | null;
  max_antimicrobial_days: number | null;
  max_flea_tick_days: number | null;
  allows_controlled_substances: boolean;
  allows_compounding: boolean;
  allows_extra_label_use: boolean;
  notes: string | null;
  legal_reviewed: boolean;
  legal_reviewed_at: string | null;
}

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}

export async function GET() {
  try {
    const { user } = await sessionForSiteFlow();
    if (!user) return noStore({ error: "Sign in required." }, 401);

    const rules = await pgQuery<StateRuleRow>(
      `SELECT state_code, state_name, virtual_vcpr_allowed, requires_synchronous_video,
              max_non_antimicrobial_days, max_antimicrobial_days, max_flea_tick_days,
              allows_controlled_substances, allows_compounding, allows_extra_label_use,
              notes, legal_reviewed, legal_reviewed_at
         FROM clinical.state_vcpr_rules
        ORDER BY state_code`,
    );
    return noStore({ rules, total: rules.length });
  } catch (e) {
    console.error("[telemed/state-rules GET]", e);
    return noStore({ error: "Failed to load state practice rules." }, 500);
  }
}
