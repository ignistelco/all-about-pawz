import { NextRequest, NextResponse } from "next/server";
import { pgQuery, pgQueryStrict } from "@/lib/pg";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import {
  loadAuditTrail,
  telemedActor,
  writeTelemedAudit,
} from "@/lib/telemed/server";
import {
  packetComplete,
  pharmacyPacket,
  type PharmacyProfileRow,
} from "@/lib/telemed/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// /api/admin/telemed/partner — the ONE national pharmacy fulfillment
// partner (§1.7 under Sunny's single-partner ruling, 2026-10-14: pharmacy
// onboarding, the pharmacy agreement §12.5, and invite-a-pharmacy §22.1
// collapse into a single partner agreement + one partner profile).
//
// The partner's record is clinical.pharmacy_profiles — the row the platform
// provisions under the agreement. The §1.7 packet (state license, DEA,
// Vet-VIPPS, insurance, W-9 — the packet columns are migration 20261053)
// lives on that record and nowhere else; pharmacy_partner_applications
// is a public intake/lead record and carries no packet.
//
// GET returns the tenant's partner record(s) with packet completeness
// and the audit trail. POST administers the record:
//   update_packet  the DEA / Vet-VIPPS / insurance / W-9 packet fields
//   set_license    the state license number / state / expiry
// Every write is tenant-predicated and lands in the activity_log audit
// with the acting admin named. There is deliberately no per-applicant
// pharmacy review here — that pipeline died with the multi-pharmacy
// model.
// ============================================================================

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PROFILE_COLS = `id, tenant_id, portal_user_id, license_number, license_state,
  license_expires_at, pharmacy_name, dea_number_on_file, status,
  dea_number, dea_expires_at, vet_vipps_accredited, vet_vipps_expires_at,
  insurance_provider, insurance_policy_number, insurance_expires_at,
  w9_on_file, w9_received_at, created_at, updated_at`;

const PROFILE_COLS_P = `p.id, p.tenant_id, p.portal_user_id, p.license_number, p.license_state,
  p.license_expires_at, p.pharmacy_name, p.dea_number_on_file, p.status,
  p.dea_number, p.dea_expires_at, p.vet_vipps_accredited, p.vet_vipps_expires_at,
  p.insurance_provider, p.insurance_policy_number, p.insurance_expires_at,
  p.w9_on_file, p.w9_received_at, p.created_at, p.updated_at`;

type PartnerRow = PharmacyProfileRow & { portal_email: string | null };

async function loadPartners(tenant: string) {
  const rows = await pgQuery<PartnerRow>(
    `SELECT ${PROFILE_COLS_P}, pu.email AS portal_email
       FROM clinical.pharmacy_profiles p
       LEFT JOIN public.portal_users pu ON pu.id = p.portal_user_id
      WHERE p.tenant_id = $1
      ORDER BY p.created_at ASC`,
    [tenant],
  );
  return Promise.all(
    rows.map(async (profile) => {
      const audit = await loadAuditTrail(tenant, [profile.id]);
      const packet = pharmacyPacket(profile);
      return {
        profile,
        portalEmail: profile.portal_email,
        packet,
        packetComplete: packetComplete(packet),
        audit,
      };
    }),
  );
}

export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("telemed", "read");
  if (denied) return denied;
  const tenant = resolveTenantId(req);
  try {
    const partners = await loadPartners(tenant);
    return NextResponse.json({ tenant, partners });
  } catch (e) {
    console.error("[admin/telemed/partner GET]", e);
    return NextResponse.json({ error: "Failed to load the pharmacy partner record." }, { status: 500 });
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

export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("telemed", "write");
  if (denied) return denied;
  const tenant = resolveTenantId(req);
  const b = await req.json().catch(() => null);
  const action = typeof b?.action === "string" ? b.action : "";
  const profileId = typeof b?.profile_id === "string" ? b.profile_id : "";
  if (!action) return NextResponse.json({ error: "action is required." }, { status: 400 });
  if (!UUID_RE.test(profileId)) {
    return NextResponse.json({ error: "profile_id must be the partner profile id." }, { status: 400 });
  }

  try {
    const existing = await pgQuery<PartnerRow>(
      `SELECT ${PROFILE_COLS_P}, pu.email AS portal_email
         FROM clinical.pharmacy_profiles p
         LEFT JOIN public.portal_users pu ON pu.id = p.portal_user_id
        WHERE p.id = $1::uuid AND p.tenant_id = $2 LIMIT 1`,
      [profileId, tenant],
    );
    if (existing.length === 0) {
      return NextResponse.json({ error: "Partner profile not found for this tenant." }, { status: 404 });
    }
    const actor = await telemedActor();

    if (action === "update_packet") {
      const deaExpires = dateOrNull(b.dea_expires_at);
      const vippsExpires = dateOrNull(b.vet_vipps_expires_at);
      const insExpires = dateOrNull(b.insurance_expires_at);
      if (!deaExpires.ok || !vippsExpires.ok || !insExpires.ok) {
        return NextResponse.json({ error: "Dates must be YYYY-MM-DD." }, { status: 400 });
      }
      const rows = await pgQueryStrict<PharmacyProfileRow>(
        `UPDATE clinical.pharmacy_profiles
            SET dea_number = $2, dea_expires_at = $3::date,
                vet_vipps_accredited = $4, vet_vipps_expires_at = $5::date,
                insurance_provider = $6, insurance_policy_number = $7,
                insurance_expires_at = $8::date, w9_on_file = $9,
                w9_received_at = CASE WHEN $9 AND w9_received_at IS NULL THEN now() ELSE w9_received_at END,
                dea_number_on_file = ($2 IS NOT NULL),
                updated_at = now()
          WHERE id = $1::uuid AND tenant_id = $10
          RETURNING ${PROFILE_COLS}`,
        [
          profileId,
          str(b.dea_number, 40),
          deaExpires.value,
          b.vet_vipps_accredited === true,
          vippsExpires.value,
          str(b.insurance_provider, 160),
          str(b.insurance_policy_number, 80),
          insExpires.value,
          b.w9_on_file === true,
          tenant,
        ],
      );
      const packet = pharmacyPacket(rows[0]);
      const missing = packet.filter((p) => !p.present).map((p) => p.label);
      await writeTelemedAudit({
        tenant,
        entity: "pharmacy_profile",
        entityId: profileId,
        action: "telemed.partner_packet_updated",
        summary: `Fulfillment partner packet updated (${rows[0].pharmacy_name || "partner profile"}). On file: ${
          missing.length === 0
            ? "complete (license, DEA, Vet-VIPPS, insurance, W-9)"
            : `missing ${missing.join(", ")}`
        }.`,
        actor,
      });
    } else if (action === "set_license") {
      const expires = dateOrNull(b.license_expires_at);
      if (!expires.ok) {
        return NextResponse.json({ error: "license_expires_at must be YYYY-MM-DD." }, { status: 400 });
      }
      const state = str(b.license_state, 2)?.toUpperCase() ?? null;
      if (state && !/^[A-Z]{2}$/.test(state)) {
        return NextResponse.json({ error: "license_state must be a 2-letter state code." }, { status: 400 });
      }
      const rows = await pgQueryStrict<PharmacyProfileRow>(
        `UPDATE clinical.pharmacy_profiles
            SET license_number = $2, license_state = $3,
                license_expires_at = $4::date, updated_at = now()
          WHERE id = $1::uuid AND tenant_id = $5
          RETURNING ${PROFILE_COLS}`,
        [profileId, str(b.license_number, 80), state, expires.value, tenant],
      );
      await writeTelemedAudit({
        tenant,
        entity: "pharmacy_profile",
        entityId: profileId,
        action: "telemed.partner_license_recorded",
        summary: `State pharmacy license recorded for the fulfillment partner: ${rows[0].license_number || "—"}${rows[0].license_state ? ` (${rows[0].license_state})` : ""}, expires ${rows[0].license_expires_at || "—"}.`,
        actor,
      });
    } else {
      return NextResponse.json({ error: `Unknown action "${action}".` }, { status: 400 });
    }

    const partners = await loadPartners(tenant);
    return NextResponse.json({ ok: true, partners });
  } catch (e) {
    console.error("[admin/telemed/partner POST]", e);
    return NextResponse.json({ error: "The action could not be completed." }, { status: 500 });
  }
}
