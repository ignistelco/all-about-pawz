import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { withPg } from "@/lib/crm/enterprise";
import { cached } from "@/lib/cache";
import { sessionForSiteFlow } from "@/lib/portal-session-scope";
import { listFeatureFlags, type FlagAudience } from "@/lib/admin/feature-flags";

export const dynamic = "force-dynamic";

// ===========================================================================
// GET /api/portal/flags — K5 · Feature flags, the CONSUMER read.
//
// The flag store (platform_feature_flags) and the admin writer existed;
// nothing consumed a flag anywhere, so every flag was inert. This is
// the one read every surface makes: the caller's audience is resolved
// from their session scope (seller / customer / employee incl. groomer /
// vet incl. pharmacy; signed-out callers read the 'global' audience
// only), and each flag key resolves audience-row-first with the
// tenant's 'global' row as fallback — the store's recorded contract
// (absence everywhere reads OFF). Tenant: the session's home tenant,
// else the request's resolved tenant.
//
// Response: { audience, flags: {key: enabled}, details: [{key,
// audience, description}] } — details carries the winning row's
// description, which announcement consumers render as their message.
// ===========================================================================

function audienceForScope(scope: string | undefined, role: string | undefined): FlagAudience {
  if (scope === "seller") return "seller";
  if (scope === "customer") return "customer";
  if (scope === "employee" || role === "groomer") return "employee";
  if (scope === "vet" || scope === "pharmacy") return "vet";
  return "global";
}

// PER-PAGEVIEW TAX + OUTAGE FIX (2026-10-24): FlagAnnouncement mounts on
// EVERY public page, so this route used to pay a session decode PLUS a
// platform_feature_flags read PER PAGEVIEW — and during a database
// episode it 500/503'd per visitor. Now:
//   1. cached() — the tenant's flag ROWS are read once per 15s per
//      process (audience filtering stays per-request, per-user);
//   2. DEGRADE, NEVER ERROR — a flags read powers an announcement banner;
//   on total failure it answers 200 with empty flags (the store's own
//   contract: "absence everywhere reads OFF"), so a database episode can
//   never error the consumer surface. cached() never parks a rejection,
//   so recovery is automatic.
async function readFlagRowsUncached(tenant: string) {
  const out = await withPg(async (c) => listFeatureFlags(c, tenant));
  if (!out) throw new Error("[flags] database unavailable");
  return out;
}

export async function GET(req: NextRequest) {
  const { user } = await sessionForSiteFlow().catch(() => ({ user: null }));
  const audience = user
    ? audienceForScope((user as any).scope, (user as any).role)
    : "global";
  const tenant = (user as any)?.homeTenantId || resolveTenantId(req);
  try {
    // The flag ROWS are cached per tenant for 60s (perf root-cause fix,
    // 2026-10-24): every pageview used to pay a real database query here
    // just to resolve a maintenance banner. Flags change on admin action,
    // so a minute of propagation is the right price; the caller's
    // audience resolution stays per-request, computed from the cached
    // rows exactly as before. A failed read throws out of the loader
    // (never cached — cached() never parks a rejection, so recovery is
    // automatic) and lands on the absence contract in the catch below.
    const rows = await cached(`portal-flags:${tenant}`, 60_000, () =>
      readFlagRowsUncached(tenant),
    );
    const mine = rows.filter((r) => r.audience === audience || r.audience === "global");
    const flags: Record<string, boolean> = {};
    const details: Array<{ key: string; audience: string; description: string | null }> = [];
    const keys = [...new Set(mine.map((r) => r.key))];
    for (const key of keys) {
      const exact = mine.find((r) => r.key === key && r.audience === audience);
      const winner = exact ?? mine.find((r) => r.key === key && r.audience === "global");
      if (!winner) continue;
      flags[key] = winner.enabled;
      details.push({ key, audience: winner.audience, description: winner.description });
    }
    return NextResponse.json({ audience, flags, details });
  } catch (e: any) {
    // DEGRADE, NEVER ERROR — this read powers an announcement banner; on
    // total failure it answers 200 with empty flags (the store's own
    // contract: "absence everywhere reads OFF"), so a database episode can
    // never error the consumer surface.
    console.warn("[flags] read failed, serving empty flags:", e?.message || String(e));
    return NextResponse.json({ audience, flags: {}, details: [] });
  }
}
