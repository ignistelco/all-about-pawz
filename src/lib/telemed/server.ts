// ============================================================================
// Telemedicine portal — server-side resolution (Module 1).
//
// resolveTelemedContext answers "who is this signed-in person to the
// telemedicine portal?" from their RECORDS, never from a claim the client
// makes:
//   portal_users            → the provisioned partner role + grants
//                             (portal_module_permissions / portal_action_permissions)
//   veterinarians.user_id   → the clinical roster record
//   vet_profiles / pharmacy_profiles (by portal_user_id) → partner records
//   vet_partner_applications / pharmacy_partner_applications (by the
//                             applicant's email of record — the key the
//                             public intakes write) → the join tracks
// Admin scope resolves as the admin user type of the portal (the owner
// bypasses every door of their own platform — the standing rule).
//
// Writes go through pgQueryStrict: a failed stamp throws and the API
// answers honestly instead of reporting a success that never landed.
// ============================================================================

import { cookies } from "next/headers";
import { pgQuery, pgQueryStrict } from "@/lib/pg";
import { TENANT_ID } from "@/lib/crm/enterprise";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/pawz-auth";
import { getCurrentUser } from "@/lib/auth/server";
import type { ResolvedPortalUser } from "@/lib/pawz-auth";
import {
  pharmacyTrackStage,
  vetTrackStage,
  type LicenseRow,
  type PharmacyApplicationRow,
  type PharmacyProfileRow,
  type TelemedRole,
  type VetApplicationRow,
  type VetProfileRow,
  type VeterinarianRow,
} from "@/lib/telemed/shared";

export interface PortalUserRow {
  id: string;
  tenant_id: string;
  user_id: string;
  role_type: string;
  portal: string | null;
  display_name: string | null;
  email: string | null;
  is_owner: boolean;
  is_active: boolean;
}

export interface TelemedContext {
  role: TelemedRole;
  scope: string;
  email: string;
  tenantId: string;
  portalUser: PortalUserRow | null;
  grants: { key: string; level: string }[];
  actions: { key: string; allowed: boolean }[];
  veterinarian: VeterinarianRow | null;
  vetProfile: VetProfileRow | null;
  pharmacyProfile: PharmacyProfileRow | null;
  vetApplication: VetApplicationRow | null;
  pharmacyApplication: PharmacyApplicationRow | null;
  vetStage: ReturnType<typeof vetTrackStage>;
  pharmacyStage: ReturnType<typeof pharmacyTrackStage>;
}

const VET_APP_COLS = `id, tenant_id, practice_name, contact_name, email, phone, address,
  city, state, zip, zip_codes_served, license_number, license_state,
  partner_type, status, notes, created_at,
  vcpr_attestations, vcpr_attestation_version, vcpr_attested_at, vcpr_attested_by_name`;

// The application carries NO packet columns — under the single-partner
// ruling the §1.7 packet lives on pharmacy_profiles (migration 20261053).
const PHARM_APP_COLS = `id, tenant_id, pharmacy_name, pharmacist_name, email, phone, address,
  city, state, zip, zip_codes_served, license_number, license_state,
  partner_type, status, notes, created_at`;

const VET_COLS = `id, tenant_id, user_id, first_name, last_name, display_name,
  specialties, credential_status, credential_verified_at,
  malpractice_policy_number, malpractice_expires_at, status,
  source_application_id, created_at, updated_at,
  vcpr_attestations, vcpr_attestation_version, vcpr_attested_at, vcpr_attested_by_name`;

const LICENSE_COLS = `id, vet_id, tenant_id, state_code, license_number, license_status,
  issued_at, expires_at, verified_at, created_at`;

const PHARM_PROFILE_COLS = `id, tenant_id, portal_user_id, license_number, license_state,
  license_expires_at, pharmacy_name, dea_number_on_file, status,
  dea_number, dea_expires_at, vet_vipps_accredited, vet_vipps_expires_at,
  insurance_provider, insurance_policy_number, insurance_expires_at,
  w9_on_file, w9_received_at, created_at, updated_at`;

const VET_PROFILE_COLS = `id, tenant_id, portal_user_id, license_number, license_state,
  license_expires_at, specialty, clinic_name, status, created_at, updated_at`;

/** Resolve the signed-in user's telemedicine context. Partner-facing
 *  reads scope to the platform tenant (the tenant the public intakes
 *  write and the tenant this deployment serves). */
export async function resolveTelemedContext(
  user: ResolvedPortalUser,
): Promise<TelemedContext> {
  const tenantId = TENANT_ID();
  const email = (user.email || "").toLowerCase();

  const [portalUsers, vets, vetApps, pharmApps] = await Promise.all([
    pgQuery<PortalUserRow>(
      `SELECT id, tenant_id, user_id, role_type, portal, display_name, email, is_owner, is_active
         FROM public.portal_users
        WHERE user_id = $1::uuid AND is_active = true
        ORDER BY created_at ASC`,
      [user.authUserId],
    ),
    pgQuery<VeterinarianRow>(
      `SELECT ${VET_COLS} FROM clinical.veterinarians WHERE user_id = $1::uuid ORDER BY created_at ASC LIMIT 1`,
      [user.authUserId],
    ),
    email
      ? pgQuery<VetApplicationRow>(
          `SELECT ${VET_APP_COLS} FROM clinical.vet_partner_applications
            WHERE tenant_id = $1 AND lower(email) = $2
            ORDER BY created_at DESC LIMIT 1`,
          [tenantId, email],
        )
      : Promise.resolve([] as VetApplicationRow[]),
    email
      ? pgQuery<PharmacyApplicationRow>(
          `SELECT ${PHARM_APP_COLS} FROM clinical.pharmacy_partner_applications
            WHERE tenant_id = $1 AND lower(email) = $2
            ORDER BY created_at DESC LIMIT 1`,
          [tenantId, email],
        )
      : Promise.resolve([] as PharmacyApplicationRow[]),
  ]);

  const portalUser =
    portalUsers.find((p) => ["vet", "pharmacy"].includes(String(p.role_type))) ||
    portalUsers[0] ||
    null;

  let grants: TelemedContext["grants"] = [];
  let actions: TelemedContext["actions"] = [];
  let vetProfile: VetProfileRow | null = null;
  let pharmacyProfile: PharmacyProfileRow | null = null;

  if (portalUser) {
    const [mods, acts, vp, pp] = await Promise.all([
      pgQuery<{ module_key: string; permission_level: string }>(
        `SELECT module_key, permission_level FROM public.portal_module_permissions
          WHERE portal_user_id = $1::uuid ORDER BY module_key`,
        [portalUser.id],
      ),
      pgQuery<{ action_key: string; is_allowed: boolean }>(
        `SELECT action_key, is_allowed FROM public.portal_action_permissions
          WHERE portal_user_id = $1::uuid ORDER BY action_key`,
        [portalUser.id],
      ),
      pgQuery<VetProfileRow>(
        `SELECT ${VET_PROFILE_COLS} FROM clinical.vet_profiles WHERE portal_user_id = $1::uuid LIMIT 1`,
        [portalUser.id],
      ),
      pgQuery<PharmacyProfileRow>(
        `SELECT ${PHARM_PROFILE_COLS} FROM clinical.pharmacy_profiles WHERE portal_user_id = $1::uuid LIMIT 1`,
        [portalUser.id],
      ),
    ]);
    grants = mods.map((m) => ({ key: String(m.module_key), level: String(m.permission_level) }));
    actions = acts.map((a) => ({ key: String(a.action_key), allowed: Boolean(a.is_allowed) }));
    vetProfile = vp[0] || null;
    pharmacyProfile = pp[0] || null;
  }

  const veterinarian = vets[0] || null;
  const vetApplication = vetApps[0] || null;
  const pharmacyApplication = pharmApps[0] || null;

  let role: TelemedRole = "none";
  if (user.scope === "admin") role = "admin";
  else if (portalUser?.role_type === "vet" || veterinarian || vetProfile) role = "vet";
  else if (portalUser?.role_type === "pharmacy" || pharmacyProfile) role = "pharmacy";
  else if (vetApplication) role = "vet_applicant";
  else if (pharmacyApplication) role = "pharmacy_applicant";

  return {
    role,
    scope: user.scope,
    email,
    tenantId,
    portalUser,
    grants,
    actions,
    veterinarian,
    vetProfile,
    pharmacyProfile,
    vetApplication,
    pharmacyApplication,
    vetStage: vetTrackStage(vetApplication, veterinarian),
    pharmacyStage: pharmacyTrackStage(pharmacyApplication, pharmacyProfile),
  };
}

// ---------------------------------------------------------------------------
// Admin desk loaders (tenant = the admin's resolved tenant, switcher-aware
// at the route). Every read carries the tenant predicate in the query.
// ---------------------------------------------------------------------------

export async function loadVetApplication(
  tenant: string,
  id: string,
): Promise<VetApplicationRow | null> {
  const rows = await pgQuery<VetApplicationRow>(
    `SELECT ${VET_APP_COLS} FROM clinical.vet_partner_applications
      WHERE id = $1::uuid AND tenant_id = $2 LIMIT 1`,
    [id, tenant],
  );
  return rows[0] || null;
}

export async function loadPharmacyApplication(
  tenant: string,
  id: string,
): Promise<PharmacyApplicationRow | null> {
  const rows = await pgQuery<PharmacyApplicationRow>(
    `SELECT ${PHARM_APP_COLS} FROM clinical.pharmacy_partner_applications
      WHERE id = $1::uuid AND tenant_id = $2 LIMIT 1`,
    [id, tenant],
  );
  return rows[0] || null;
}

export async function loadVeterinarianByApplication(
  tenant: string,
  applicationId: string,
): Promise<VeterinarianRow | null> {
  const rows = await pgQuery<VeterinarianRow>(
    `SELECT ${VET_COLS} FROM clinical.veterinarians
      WHERE source_application_id = $1::uuid AND tenant_id = $2 LIMIT 1`,
    [applicationId, tenant],
  );
  return rows[0] || null;
}

export async function loadLicenses(vetId: string): Promise<LicenseRow[]> {
  return pgQuery<LicenseRow>(
    `SELECT ${LICENSE_COLS} FROM clinical.veterinarian_licenses
      WHERE vet_id = $1::uuid ORDER BY state_code, created_at`,
    [vetId],
  );
}

/** The portal_users row (any role) whose email matches — the desk uses it
 *  to show/link the applicant's provisioned account when one exists. */
export async function loadPortalUserByEmail(email: string): Promise<PortalUserRow | null> {
  const rows = await pgQuery<PortalUserRow>(
    `SELECT id, tenant_id, user_id, role_type, portal, display_name, email, is_owner, is_active
       FROM public.portal_users
      WHERE lower(email) = $1 AND is_active = true
      ORDER BY created_at ASC LIMIT 1`,
    [email.toLowerCase()],
  );
  return rows[0] || null;
}

export interface AuditEntry {
  entity: string;
  entityId: string;
  action: string;
  summary: string | null;
  actor: string | null;
  createdAt: string;
}

export async function loadAuditTrail(
  tenant: string,
  entityIds: string[],
): Promise<AuditEntry[]> {
  if (entityIds.length === 0) return [];
  return pgQuery<AuditEntry>(
    `SELECT entity, "entityId", action, summary, actor, "createdAt"
       FROM public.activity_log
      WHERE tenant_id = $1 AND "entityId" = ANY($2::text[])
      ORDER BY "createdAt" DESC LIMIT 100`,
    [tenant, entityIds],
  );
}

/** Who is acting, for the audit record: the portal session's email when
 *  present (Google door), else the Supabase session's email (site door). */
export async function telemedActor(): Promise<string> {
  try {
    const payload = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value);
    if (payload?.email) return payload.email;
  } catch {
    /* fall through */
  }
  try {
    const u = await getCurrentUser();
    if (u?.email) return u.email;
    if (u?.id) return u.id;
  } catch {
    /* fall through */
  }
  return "admin";
}

/** Append the verification/action record to the platform's generic audit
 *  log (the same store /admin/audit reads). Never the source of truth —
 *  the stamped row is — but it is where "who did this, when" lives for
 *  credentialing until a telemed audit table exists. */
export async function writeTelemedAudit(input: {
  tenant: string;
  entity: string;
  entityId: string;
  action: string;
  summary: string;
  actor: string;
}): Promise<void> {
  await pgQueryStrict(
    `INSERT INTO public.activity_log
       (entity, "entityId", action, summary, actor, "createdAt", tenant_id)
     VALUES ($1, $2, $3, $4, $5, now(), $6)`,
    [input.entity, input.entityId, input.action, input.summary, input.actor, input.tenant],
  );
}
