import { NextRequest, NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { sessionForSiteFlow } from "@/lib/portal-session-scope";
import { loadLicenses, resolveTelemedContext } from "@/lib/telemed/server";
import { loadEngineVetTrack } from "@/lib/telemed/engine-track";
import { pharmacyPacket } from "@/lib/telemed/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// /api/telemed/track — the in-portal join tracks (§1.2.1 veterinarian,
// §1.2.2 pharmacy) and the pharmacy onboarding packet (§1.7).
//
// GET returns the signed-in person's own track state. The veterinarian
// track reads the ONBOARDING ENGINE first: since the legacy intake
// wizard was retired, vet applications are born as engine cases
// (onboarding_cases, type 'veterinarian') and have no legacy row — the
// engine reader (lib/telemed/engine-track) derives the same stages from
// case state, gates and per-state capabilities. The legacy intake rows
// remain the fallback for pre-door applicants (and still contribute the
// VCPR attestation a legacy applicant actually made — the engine path
// never collected one). The pharmacy track is unchanged: application →
// stage derivation → partner profile → packet items. Identity comes
// only from the session; every query is keyed to that identity (auth
// user id or the email of record) inside the platform tenant.
//
// PATCH writes the §1.7 packet on the person's OWN pharmacy partner
// profile. Under Sunny's single-partner ruling (2026-10-14) the packet
// lives on pharmacy_profiles only (migration 20261053) — the application
// is an intake record and carries no packet. The state license fields on
// the profile already existed; the DEA / Vet-VIPPS / insurance / W-9
// fields are the 20261053 packet. Validation is bank-grade: formats are
// checked server-side and an out-of-shape value is a 400, never a silent
// trim.
// ============================================================================

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}

export async function GET() {
  try {
    const { user } = await sessionForSiteFlow();
    if (!user) return noStore({ error: "Sign in required." }, 401);

    const ctx = await resolveTelemedContext(user);
    const licenses = ctx.veterinarian ? await loadLicenses(ctx.veterinarian.id) : [];

    // Door-born veterinarian applications live in the engine. When the
    // person has an engine case it IS their live application and wins;
    // the legacy row, when one also exists for this identity, still
    // contributes the VCPR attestation made at intake.
    const engineVet = await loadEngineVetTrack(user, ctx.veterinarian).catch(() => null);
    if (engineVet && ctx.vetApplication?.vcpr_attestations?.length) {
      engineVet.application.vcpr_attestations = ctx.vetApplication.vcpr_attestations;
      engineVet.application.vcpr_attestation_version = ctx.vetApplication.vcpr_attestation_version;
      engineVet.application.vcpr_attested_at = ctx.vetApplication.vcpr_attested_at;
      engineVet.application.vcpr_attested_by_name = ctx.vetApplication.vcpr_attested_by_name;
    }

    return noStore({
      role: engineVet && ctx.role === "none" ? "vet_applicant" : ctx.role,
      vet: engineVet
        ? {
            stage: engineVet.stage,
            application: engineVet.application,
            veterinarian: ctx.veterinarian,
            licenses,
            profile: ctx.vetProfile,
            source: "engine" as const,
            states: engineVet.states,
            nextStep: engineVet.nextStep,
          }
        : ctx.vetApplication
          ? {
              stage: ctx.vetStage,
              application: ctx.vetApplication,
              veterinarian: ctx.veterinarian,
              licenses,
              profile: ctx.vetProfile,
              source: "legacy" as const,
              states: [],
              nextStep: null,
            }
          : null,
      pharmacy: ctx.pharmacyApplication || ctx.pharmacyProfile
        ? {
            stage: ctx.pharmacyStage,
            application: ctx.pharmacyApplication,
            profile: ctx.pharmacyProfile,
            packet: ctx.pharmacyProfile ? pharmacyPacket(ctx.pharmacyProfile) : null,
          }
        : null,
    });
  } catch (e) {
    console.error("[telemed/track GET]", e);
    return noStore({ error: "Failed to load your application track." }, 500);
  }
}

const str = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s ? s.slice(0, max) : null;
};

const dateOrNull = (v: unknown): { ok: boolean; value: string | null } => {
  if (v === null || v === undefined || v === "") return { ok: true, value: null };
  if (typeof v !== "string") return { ok: false, value: null };
  const s = v.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return { ok: false, value: null };
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return { ok: false, value: null };
  return { ok: true, value: s };
};

export async function PATCH(req: NextRequest) {
  try {
    const { user } = await sessionForSiteFlow();
    if (!user) return noStore({ error: "Sign in required." }, 401);

    const b = await req.json().catch(() => null);
    if (!b || typeof b !== "object") {
      return noStore({ error: "Invalid request." }, 400);
    }

    const deaExpires = dateOrNull(b.dea_expires_at);
    const vippsExpires = dateOrNull(b.vet_vipps_expires_at);
    const insExpires = dateOrNull(b.insurance_expires_at);
    if (!deaExpires.ok || !vippsExpires.ok || !insExpires.ok) {
      return noStore({ error: "Dates must be YYYY-MM-DD." }, 400);
    }

    const packet = {
      dea_number: str(b.dea_number, 40),
      dea_expires_at: deaExpires.value,
      vet_vipps_accredited: b.vet_vipps_accredited === true,
      vet_vipps_expires_at: vippsExpires.value,
      insurance_provider: str(b.insurance_provider, 160),
      insurance_policy_number: str(b.insurance_policy_number, 80),
      insurance_expires_at: insExpires.value,
      w9_on_file: b.w9_on_file === true,
    };

    const ctx = await resolveTelemedContext(user);

    // The packet lives on the partner profile — the single fulfillment
    // partner's record. No profile yet means the platform has not
    // provisioned the partner record; there is nothing to write to.
    if (ctx.pharmacyProfile) {
      const rows = await pgQueryStrict<{ id: string }>(
        `UPDATE clinical.pharmacy_profiles
            SET dea_number = $2, dea_expires_at = $3::date,
                vet_vipps_accredited = $4, vet_vipps_expires_at = $5::date,
                insurance_provider = $6, insurance_policy_number = $7,
                insurance_expires_at = $8::date, w9_on_file = $9,
                w9_received_at = CASE WHEN $9 AND w9_received_at IS NULL THEN now() ELSE w9_received_at END,
                dea_number_on_file = ($2 IS NOT NULL),
                updated_at = now()
          WHERE id = $1::uuid
          RETURNING id`,
        [
          ctx.pharmacyProfile.id,
          packet.dea_number,
          packet.dea_expires_at,
          packet.vet_vipps_accredited,
          packet.vet_vipps_expires_at,
          packet.insurance_provider,
          packet.insurance_policy_number,
          packet.insurance_expires_at,
          packet.w9_on_file,
        ],
      );
      if (rows.length === 0) return noStore({ error: "Pharmacy profile not found." }, 404);
      return noStore({ ok: true, target: "profile" });
    }

    return noStore(
      {
        error:
          "No pharmacy partner profile exists for this account yet. The fulfillment partner profile is provisioned under the partner agreement — the onboarding packet is recorded on that profile.",
      },
      404,
    );
  } catch (e) {
    console.error("[telemed/track PATCH]", e);
    return noStore({ error: "Could not save the onboarding packet." }, 500);
  }
}
