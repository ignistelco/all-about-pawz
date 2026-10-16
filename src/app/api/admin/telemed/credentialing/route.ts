import { NextRequest, NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import {
  packetComplete,
  pharmacyPacket,
  pharmacyTrackStage,
  vetTrackStage,
  type PharmacyApplicationRow,
  type PharmacyProfileRow,
  type VetApplicationRow,
  type VeterinarianRow,
} from "@/lib/telemed/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/admin/telemed/credentialing — the credentialing desk queue
// (Telemedicine Portal tree §1.3, admin face).
//
// Both partner queues for the resolved tenant, read from the stores the
// public intakes write: vet_partner_applications (with the linked
// veterinarians roster record and its license counts, joined on
// source_application_id) and pharmacy_partner_applications (the intake
// leads list — under the single-partner ruling the §1.7 packet is read
// from the activated pharmacy_profiles record when one exists, never
// from the application). Tenant-scoped in every query; gated on the
// telemed module.
// ============================================================================

export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("telemed", "read");
  if (denied) return denied;
  const tenant = resolveTenantId(req);

  try {
    const [vetApps, pharmApps, vets, profiles] = await Promise.all([
      pgQuery<VetApplicationRow & { license_count: number; verified_license_count: number }>(
        `SELECT a.id, a.tenant_id, a.practice_name, a.contact_name, a.email, a.phone,
                a.address, a.city, a.state, a.zip, a.zip_codes_served, a.license_number,
                a.license_state, a.partner_type, a.status, a.notes, a.created_at,
                (SELECT count(*)::int FROM clinical.veterinarian_licenses l
                  WHERE l.vet_id = v.id) AS license_count,
                (SELECT count(*)::int FROM clinical.veterinarian_licenses l
                  WHERE l.vet_id = v.id AND l.verified_at IS NOT NULL) AS verified_license_count
           FROM clinical.vet_partner_applications a
           LEFT JOIN clinical.veterinarians v
             ON v.source_application_id = a.id AND v.tenant_id = a.tenant_id
          WHERE a.tenant_id = $1 AND a.status <> 'draft'
          ORDER BY a.created_at DESC
          LIMIT 200`,
        [tenant],
      ),
      pgQuery<PharmacyApplicationRow>(
        `SELECT id, tenant_id, pharmacy_name, pharmacist_name, email, phone, address,
                city, state, zip, zip_codes_served, license_number, license_state,
                partner_type, status, notes, created_at
           FROM clinical.pharmacy_partner_applications
          WHERE tenant_id = $1
          ORDER BY created_at DESC
          LIMIT 200`,
        [tenant],
      ),
      pgQuery<VeterinarianRow>(
        `SELECT id, tenant_id, user_id, first_name, last_name, display_name, specialties,
                credential_status, credential_verified_at, malpractice_policy_number,
                malpractice_expires_at, status, source_application_id, created_at, updated_at
           FROM clinical.veterinarians WHERE tenant_id = $1`,
        [tenant],
      ),
      pgQuery<PharmacyProfileRow & { app_email: string | null }>(
        `SELECT p.id, p.tenant_id, p.portal_user_id, p.license_number, p.license_state,
                p.license_expires_at, p.pharmacy_name, p.dea_number_on_file, p.status,
                p.dea_number, p.dea_expires_at, p.vet_vipps_accredited, p.vet_vipps_expires_at,
                p.insurance_provider, p.insurance_policy_number, p.insurance_expires_at,
                p.w9_on_file, p.w9_received_at, p.created_at, p.updated_at,
                pu.email AS app_email
           FROM clinical.pharmacy_profiles p
           LEFT JOIN public.portal_users pu ON pu.id = p.portal_user_id
          WHERE p.tenant_id = $1`,
        [tenant],
      ),
    ]);

    const vetByApp = new Map(vets.map((v) => [v.source_application_id, v]));
    const profileByEmail = new Map(
      profiles.filter((p) => p.app_email).map((p) => [String(p.app_email).toLowerCase(), p]),
    );

    return NextResponse.json({
      tenant,
      vetApplications: vetApps.map((a) => {
        const vet = vetByApp.get(a.id) || null;
        return {
          application: a,
          stage: vetTrackStage(a, vet),
          veterinarian: vet,
          licenseCount: a.license_count ?? 0,
          verifiedLicenseCount: a.verified_license_count ?? 0,
        };
      }),
      pharmacyApplications: pharmApps.map((a) => {
        const profile = profileByEmail.get(a.email.toLowerCase()) || null;
        const packet = profile ? pharmacyPacket(profile) : null;
        return {
          application: a,
          stage: pharmacyTrackStage(a, profile),
          profile,
          packet,
          packetComplete: packet ? packetComplete(packet) : false,
        };
      }),
    });
  } catch (e) {
    console.error("[admin/telemed/credentialing GET]", e);
    return NextResponse.json({ error: "Failed to load the credentialing queue." }, { status: 500 });
  }
}
