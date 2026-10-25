import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin/gate";
import { pgQuery } from "@/lib/pg";
import { ROLE_CAPABILITIES, ALL_CAPABILITY_CODES } from "@/lib/capabilities/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/capabilities — M3 proof surface (no user data, only the model).
//   ?view=matrix → the §3.3 conditions as stored on the capability rows
//     (public: the matrix is platform documentation, not user data).
//   (default) → admin-gated: every role's capability set from roles.ts,
//     diffed against the live platform_capabilities table, so a drift
//     between the code map and the live table is visible, not silent.
// The lens projector (M2) is untouched by this endpoint; it reports
// capabilities and transitions only.
export async function GET(req: NextRequest) {
  const view = new URL(req.url).searchParams.get("view");
  const rows = await pgQuery<{ capability_code: string; conditions: unknown }>(
    `SELECT capability_code, conditions FROM public.platform_capabilities
      WHERE capability_code IN ('commitment.transition', 'money.settle', 'commitment.settle')
      ORDER BY capability_code`,
  ).catch(() => [] as never[]);
  const matrix = Object.fromEntries(rows.map((r) => [r.capability_code, r.conditions ?? {}]));
  if (view === "matrix") {
    return NextResponse.json({ matrix });
  }
  const gate = await requireAdminApi();
  if (gate) return gate;
  const live = await pgQuery<{ capability_code: string }>(
    `SELECT capability_code FROM public.platform_capabilities ORDER BY capability_code`,
  ).catch(() => [] as never[]);
  const liveCodes = live.map((r) => String(r.capability_code));
  const codeSet = new Set<string>(ALL_CAPABILITY_CODES as readonly string[]);
  const inCodeNotLive = [...codeSet].filter((c) => !liveCodes.includes(c));
  const inLiveNotCode = liveCodes.filter((c) => !codeSet.has(c));
  const roles: Record<string, { count: number; capabilities: readonly string[] }> = {};
  for (const [role, caps] of Object.entries(ROLE_CAPABILITIES) as [string, readonly string[]][]) {
    roles[role] = { count: caps.length, capabilities: caps };
  }
  return NextResponse.json({
    reconciliation: {
      liveCapabilityRows: liveCodes.length,
      codeCapabilityCodes: ALL_CAPABILITY_CODES.length,
      inCodeNotLive,
      inLiveNotCode,
    },
    roles,
    matrix,
  });
}
