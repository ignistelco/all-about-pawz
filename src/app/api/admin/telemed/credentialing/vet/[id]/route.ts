import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import {
  loadAuditTrail,
  loadLicenses,
  loadPortalUserByEmail,
  loadVetApplication,
  loadVeterinarianByApplication,
  telemedActor,
  writeTelemedAudit,
} from "@/lib/telemed/server";
import { vetTrackStage, type VeterinarianRow } from "@/lib/telemed/shared";
import { pgQueryStrict } from "@/lib/pg";
import { listPartnerDocuments, type PartnerDocument } from "@/lib/partner-wizard/vet-documents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// /api/admin/telemed/credentialing/vet/[id] — one vet applicant, whole
// record (§1.3 credentialing + §1.4 licensure verification, admin face).
//
// GET assembles the review packet from real rows: the application, the
// linked veterinarians roster record (source_application_id), its
// veterinarian_licenses rows, the applicant's portal_users / vet_profiles
// records when provisioned, and the audit trail for all of them.
//
// POST actions stamp the real columns — nothing is simulated:
//   begin_review         application.status new → in_review
//   begin_credentialing  application.status in_review → credentialing
//                        (telemedicine track only; lead_only vets are
//                        referral partners and skip credentialing)
//   create_veterinarian  the roster record, created from the application
//                        (name from the contact of record; user_id linked
//                        from the portal_users row with the same email
//                        when one exists) — licenses hang off this row
//   add_license          a veterinarian_licenses row (status PENDING)
//   verify_license       §1.4: the row's verified_at stamp (+ PENDING →
//                        ACTIVE). Verification is a manual admin
//                        attestation recorded on the row — no external
//                        verification service exists and none is implied.
//   set_malpractice      malpractice policy number / expiry on the record
//   verify_credential    credential_status PENDING → VERIFIED +
//                        credential_verified_at. Requires at least one
//                        verified license (§1.4 feeds §1.3) — else 422.
//   reject_credential    credential_status → REJECTED
//   activate             requires VERIFIED: veterinarians.status →
//                        active and application.status → approved —
//                        AND mints the sign-in (§1.2.1/§1.3's last
//                        mile, closed 2026-10-23): when the roster
//                        record carries no user_id, activation runs
//                        the onboarding provisioner's steps (auth
//                        user/invite → portal_users seat → vet
//                        identity grant → roster link → vet_profiles
//                        row) so approval → first login is one act,
//                        not a staff hand operation. The outcome
//                        rides the response as activationProvisioning
//                        and the audit trail either way; a
//                        provisioning failure never un-activates the
//                        vet — it is named, not silent.
//   approve_application  lead_only track: application.status → approved
//   reject_application   application.status → rejected
// Every action writes an activity_log audit row naming the actor.
// ============================================================================

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function detail(tenant: string, id: string) {
  const application = await loadVetApplication(tenant, id);
  if (!application) return null;
  // Wizard packet + documents: the vet wizard files its steps into
  // wizard_steps and its uploads into partner_application_documents
  // (kind 'vet'). Both arrive with migration 20261123; reads are
  // tolerant — while unapplied the desk answers exactly as before.
  // wizardSteps feeds both the top-level fields and wizardPacket;
  // documents carries the desk dialect (step/docType/filename) with a
  // signed download URL per row; wizardDocuments is the vet-dialect
  // list the wizardPacket carries. The attestation already rides
  // loadVetApplication (vcpr_* columns).
  let wizardSteps: Record<string, unknown> = {};
  try {
    const w = await pgQueryStrict<{ wizard_steps: Record<string, unknown> }>(
      `SELECT wizard_steps FROM clinical.vet_partner_applications WHERE id = $1::uuid AND tenant_id = $2 LIMIT 1`,
      [id, tenant],
    );
    wizardSteps = w[0]?.wizard_steps ?? {};
  } catch { /* wizard column not applied yet */ }
  const { listPartnerDocumentsSoft, signedPartnerDocumentUrl } = await import(
    "@/lib/partner-wizard/groomer-documents"
  );
  const rawDocs = await listPartnerDocumentsSoft("vet", id);
  const documents = await Promise.all(
    rawDocs.map(async (d) => ({
      ...d,
      downloadUrl: await signedPartnerDocumentUrl(d.id).catch(() => null),
    })),
  );
  let wizardDocuments: PartnerDocument[] = [];
  try {
    wizardDocuments = await listPartnerDocuments("vet", id);
  } catch { wizardDocuments = []; }
  const veterinarian = await loadVeterinarianByApplication(tenant, id);
  const licenses = veterinarian ? await loadLicenses(veterinarian.id) : [];
  const portalUser = await loadPortalUserByEmail(application.email);
  const audit = await loadAuditTrail(
    tenant,
    [application.id, ...(veterinarian ? [veterinarian.id] : [])],
  );
  return {
    application,
    wizardSteps,
    documents,
    stage: vetTrackStage(application, veterinarian),
    veterinarian,
    licenses,
    wizardPacket: { steps: wizardSteps, documents: wizardDocuments, attestation: application.vcpr_attestations ?? null, attestationVersion: application.vcpr_attestation_version ?? null, attestedByName: application.vcpr_attested_by_name ?? null },
    portalUser: portalUser
      ? {
          id: portalUser.id,
          roleType: portalUser.role_type,
          displayName: portalUser.display_name,
          userId: portalUser.user_id,
        }
      : null,
    audit,
  };
}

// ---------------------------------------------------------------------------
// §1.2.1 / §1.3 — activation's last mile: mint the sign-in. The desk's
// create_veterinarian links veterinarians.user_id from a portal_users
// row with the same email WHEN ONE EXISTS; when none does, the roster
// record's user_id stayed NULL and the approved vet could never sign
// in (approval → first login was a staff hand operation). This runs
// the onboarding provisioner's own steps (api/admin/onboarding/
// _provision.ts — the module whose header names this exact defect):
// auth user first (invite by email), the portal_users seat WITH
// user_id (id := the auth user id, the provisioner's convention), the
// vet identity grant (grants are grants-first — a seat without a
// grant is invisible to a holder of any other grant), the roster
// link, and the vet_profiles row the onboarding path writes.
// Idempotent: an already-linked roster returns at the first check,
// and every step below is find-or-create.
// ---------------------------------------------------------------------------

type ActivationProvisioning = {
  accountLinked: boolean;
  invited?: boolean;
  note: string;
};

async function provisionVetSignIn(opts: {
  tenant: string;
  application: { email: string; contact_name: string; practice_name: string };
  vet: VeterinarianRow;
  actor: string;
}): Promise<ActivationProvisioning> {
  const { tenant, application, vet, actor } = opts;
  if (vet.user_id) {
    return {
      accountLinked: true,
      note: "The roster record was already linked to a sign-in account — nothing to mint.",
    };
  }
  const { ensureAuthUser, upsertPortalUser, issueIdentityGrant } = await import(
    "@/app/api/admin/onboarding/_provision"
  );
  const auth = await ensureAuthUser(application.email, application.contact_name);
  // The provisioner's helpers take a pg-client-shaped object; the desk
  // runs on pgQueryStrict, so adapt it — same queries, same order.
  const client = {
    query: async (text: string, params?: unknown[]) => {
      const rows = await pgQueryStrict<Record<string, unknown>>(text, params as unknown[]);
      return { rows, rowCount: rows.length };
    },
  };
  const portalUserId = await upsertPortalUser(client, {
    tenantId: tenant,
    userId: auth.userId,
    roleType: "vet",
    portal: "vet",
    displayName: application.contact_name,
    email: application.email,
    phone: null,
    isOwner: false,
    actor,
  });
  await issueIdentityGrant(client, {
    userId: auth.userId,
    tenantId: tenant,
    displayName: application.contact_name,
    scope: "vet",
    role: "vet",
    membershipRole: "vet",
  });
  await pgQueryStrict(
    `UPDATE clinical.veterinarians SET user_id = $2::uuid, updated_at = now()
      WHERE id = $1::uuid AND tenant_id = $3 AND user_id IS NULL`,
    [vet.id, auth.userId, tenant],
  );
  // Vet-portal profile parity with the onboarding path: vet_profiles
  // is read by portal_users.id, which the upsert sets equal to the
  // auth user id. License facts come from the vet's own license rows;
  // the practice name is the application's.
  const licenses = await loadLicenses(vet.id);
  const lic = licenses[0];
  await pgQueryStrict(
    `INSERT INTO clinical.vet_profiles
       (tenant_id, portal_user_id, license_number, license_state,
        license_expires_at, specialty, clinic_name, status)
     VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, 'active')
     ON CONFLICT (tenant_id, portal_user_id)
     DO UPDATE SET license_number = EXCLUDED.license_number,
                   license_state = EXCLUDED.license_state,
                   license_expires_at = EXCLUDED.license_expires_at,
                   clinic_name = EXCLUDED.clinic_name,
                   status = 'active', updated_at = now()`,
    [
      tenant,
      portalUserId,
      lic?.license_number ?? null,
      lic?.state_code ?? null,
      lic?.expires_at ?? null,
      vet.specialties?.[0] ?? null,
      application.practice_name || null,
    ],
  );
  return {
    accountLinked: true,
    invited: auth.invited,
    note: auth.invited
      ? "Sign-in minted at activation: an invite was emailed to the vet, and the portal seat, vet grant, roster link, and vet profile were written — approval to first login is now one act."
      : "Sign-in linked at activation: the vet already held an auth account; the portal seat, vet grant, roster link, and vet profile were written.",
  };
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await requireModuleApi("telemed", "read");
  if (denied) return denied;
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Invalid application id." }, { status: 400 });
  const tenant = resolveTenantId(req);
  try {
    const d = await detail(tenant, id);
    if (!d) return NextResponse.json({ error: "Application not found." }, { status: 404 });
    return NextResponse.json(d);
  } catch (e) {
    console.error("[admin/telemed/credentialing/vet GET]", e);
    return NextResponse.json({ error: "Failed to load the application." }, { status: 500 });
  }
}

const str = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s ? s.slice(0, max) : null;
};

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await requireModuleApi("telemed", "write");
  if (denied) return denied;
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Invalid application id." }, { status: 400 });
  const tenant = resolveTenantId(req);
  const b = await req.json().catch(() => null);
  const action = typeof b?.action === "string" ? b.action : "";
  if (!action) return NextResponse.json({ error: "action is required." }, { status: 400 });

  try {
    const application = await loadVetApplication(tenant, id);
    if (!application) return NextResponse.json({ error: "Application not found." }, { status: 404 });
    const actor = await telemedActor();
    const veterinarian = await loadVeterinarianByApplication(tenant, id);
    let activationProvisioning: ActivationProvisioning | null = null;

    const setAppStatus = async (status: string, auditAction: string, summary: string) => {
      await pgQueryStrict(
        `UPDATE clinical.vet_partner_applications SET status = $2
          WHERE id = $1::uuid AND tenant_id = $3`,
        [id, status, tenant],
      );
      await writeTelemedAudit({
        tenant,
        entity: "vet_partner_application",
        entityId: id,
        action: auditAction,
        summary,
        actor,
      });
    };

    const requireVet = (): VeterinarianRow => {
      if (!veterinarian) {
        throw Object.assign(new Error("No veterinarian record is linked to this application yet."), {
          status: 409,
        });
      }
      return veterinarian;
    };

    switch (action) {
      case "begin_review": {
        if (application.status !== "new") {
          return NextResponse.json({ error: `Cannot begin review from status "${application.status}".` }, { status: 409 });
        }
        await setAppStatus("in_review", "telemed.application_in_review", `Review begun for ${application.practice_name} (${application.contact_name}).`);
        break;
      }
      case "begin_credentialing": {
        if (application.partner_type !== "telemedicine") {
          return NextResponse.json({ error: "Lead-only (referral) vets do not enter credentialing." }, { status: 422 });
        }
        if (application.status !== "in_review") {
          return NextResponse.json({ error: `Credentialing starts from "in_review", not "${application.status}".` }, { status: 409 });
        }
        await setAppStatus("credentialing", "telemed.application_credentialing", `Credentialing begun for ${application.contact_name}.`);
        break;
      }
      case "create_veterinarian": {
        if (application.partner_type !== "telemedicine") {
          return NextResponse.json({ error: "Lead-only (referral) vets do not get a telemedicine roster record." }, { status: 422 });
        }
        if (veterinarian) {
          return NextResponse.json({ error: "A veterinarian record is already linked to this application." }, { status: 409 });
        }
        const name = application.contact_name.trim();
        const splitAt = name.indexOf(" ");
        const firstName = splitAt > 0 ? name.slice(0, splitAt) : name;
        const lastName = splitAt > 0 ? name.slice(splitAt + 1) : "";
        const portalUser = await loadPortalUserByEmail(application.email);
        // display_name is a GENERATED column (first_name || ' ' ||
        // last_name) — inserting into it is rejected by Postgres, so the
        // roster record is created from the name parts only. The
        // application's VCPR attestation (migration 20261080) is copied
        // onto the roster record — the attestation the platform routes
        // on is the one the vet signed at onboarding. If the migration
        // is unapplied on this database, the copy is skipped with a log
        // line (the roster creation itself must not fail for it).
        let rows: { id: string }[];
        try {
          rows = await pgQueryStrict<{ id: string }>(
            `INSERT INTO clinical.veterinarians
               (tenant_id, user_id, first_name, last_name, source_application_id,
                vcpr_attestations, vcpr_attestation_version, vcpr_attested_at,
                vcpr_attested_by_name)
             VALUES ($1, $2, $3, $4, $5::uuid, $6::jsonb, $7, $8, $9)
             RETURNING id`,
            [
              tenant,
              portalUser?.user_id ?? null,
              firstName,
              lastName,
              id,
              application.vcpr_attestations
                ? JSON.stringify(application.vcpr_attestations)
                : null,
              application.vcpr_attestation_version ?? null,
              application.vcpr_attested_at ?? null,
              application.vcpr_attested_by_name ?? null,
            ],
          );
        } catch (e) {
          if ((e as { code?: string })?.code !== "42703") throw e;
          console.error(
            "[admin/telemed/credentialing/vet] vcpr attestation columns missing (migration 20261080 unapplied) — creating roster record without the attestation copy",
            e,
          );
          rows = await pgQueryStrict<{ id: string }>(
            `INSERT INTO clinical.veterinarians
               (tenant_id, user_id, first_name, last_name, source_application_id)
             VALUES ($1, $2, $3, $4, $5::uuid)
             RETURNING id`,
            [tenant, portalUser?.user_id ?? null, firstName, lastName, id],
          );
        }
        await writeTelemedAudit({
          tenant,
          entity: "veterinarian",
          entityId: rows[0].id,
          action: "telemed.veterinarian_created",
          summary: `Roster record created from application for ${name}${portalUser ? " (account linked)" : " (no portal account yet — user_id unlinked)"}.`,
          actor,
        });
        break;
      }
      case "add_license": {
        const vet = requireVet();
        const stateCode = str(b.state_code, 2)?.toUpperCase();
        const licenseNumber = str(b.license_number, 80);
        const expiresAt = str(b.expires_at, 10);
        const issuedAt = str(b.issued_at, 10);
        if (!stateCode || !/^[A-Z]{2}$/.test(stateCode)) {
          return NextResponse.json({ error: "state_code must be a 2-letter state code." }, { status: 400 });
        }
        if (!licenseNumber) return NextResponse.json({ error: "license_number is required." }, { status: 400 });
        if (!expiresAt || !/^\d{4}-\d{2}-\d{2}$/.test(expiresAt)) {
          return NextResponse.json({ error: "expires_at (YYYY-MM-DD) is required — the license row cannot exist without it." }, { status: 400 });
        }
        if (issuedAt && !/^\d{4}-\d{2}-\d{2}$/.test(issuedAt)) {
          return NextResponse.json({ error: "issued_at must be YYYY-MM-DD." }, { status: 400 });
        }
        const rows = await pgQueryStrict<{ id: string }>(
          `INSERT INTO clinical.veterinarian_licenses
             (vet_id, tenant_id, state_code, license_number, license_status, issued_at, expires_at)
           VALUES ($1::uuid, $2, $3, $4, 'PENDING', $5::date, $6::date)
           RETURNING id`,
          [vet.id, tenant, stateCode, licenseNumber, issuedAt, expiresAt],
        );
        await writeTelemedAudit({
          tenant,
          entity: "veterinarian",
          entityId: vet.id,
          action: "telemed.license_added",
          summary: `License ${licenseNumber} (${stateCode}) added as PENDING (row ${rows[0].id}).`,
          actor,
        });
        break;
      }
      case "verify_license": {
        const vet = requireVet();
        const licenseId = str(b.license_id, 36);
        if (!licenseId || !UUID_RE.test(licenseId)) {
          return NextResponse.json({ error: "license_id is required." }, { status: 400 });
        }
        const rows = await pgQueryStrict<{ id: string; license_status: string }>(
          `UPDATE clinical.veterinarian_licenses
              SET verified_at = now(),
                  license_status = CASE WHEN license_status = 'PENDING' THEN 'ACTIVE' ELSE license_status END
            WHERE id = $1::uuid AND vet_id = $2::uuid
            RETURNING id, license_status`,
          [licenseId, vet.id],
        );
        if (rows.length === 0) return NextResponse.json({ error: "License not found on this record." }, { status: 404 });
        await writeTelemedAudit({
          tenant,
          entity: "veterinarian",
          entityId: vet.id,
          action: "telemed.license_verified",
          summary: `License row ${licenseId} verified by manual admin attestation; status now ${rows[0].license_status}.`,
          actor,
        });
        break;
      }
      case "set_malpractice": {
        const vet = requireVet();
        const policy = str(b.malpractice_policy_number, 80);
        const expires = str(b.malpractice_expires_at, 10);
        if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) {
          return NextResponse.json({ error: "malpractice_expires_at must be YYYY-MM-DD." }, { status: 400 });
        }
        await pgQueryStrict(
          `UPDATE clinical.veterinarians
              SET malpractice_policy_number = $2, malpractice_expires_at = $3::date, updated_at = now()
            WHERE id = $1::uuid AND tenant_id = $4`,
          [vet.id, policy, expires, tenant],
        );
        await writeTelemedAudit({
          tenant,
          entity: "veterinarian",
          entityId: vet.id,
          action: "telemed.malpractice_recorded",
          summary: `Malpractice policy ${policy || "—"} recorded (expires ${expires || "—"}).`,
          actor,
        });
        break;
      }
      case "verify_credential": {
        const vet = requireVet();
        if (vet.credential_status === "VERIFIED") {
          return NextResponse.json({ error: "This credential is already verified." }, { status: 409 });
        }
        const licenses = await loadLicenses(vet.id);
        if (!licenses.some((l) => l.verified_at)) {
          return NextResponse.json(
            { error: "Verify at least one state license first — licensure verification (§1.4) feeds credentialing (§1.3)." },
            { status: 422 },
          );
        }
        await pgQueryStrict(
          `UPDATE clinical.veterinarians
              SET credential_status = 'VERIFIED', credential_verified_at = now(), updated_at = now()
            WHERE id = $1::uuid AND tenant_id = $2`,
          [vet.id, tenant],
        );
        await writeTelemedAudit({
          tenant,
          entity: "veterinarian",
          entityId: vet.id,
          action: "telemed.credential_verified",
          summary: `Credential VERIFIED for ${vet.display_name || `${vet.first_name} ${vet.last_name}`} on the strength of ${licenses.filter((l) => l.verified_at).length} verified license(s).`,
          actor,
        });
        break;
      }
      case "reject_credential": {
        const vet = requireVet();
        await pgQueryStrict(
          `UPDATE clinical.veterinarians
              SET credential_status = 'REJECTED', credential_verified_at = NULL, updated_at = now()
            WHERE id = $1::uuid AND tenant_id = $2`,
          [vet.id, tenant],
        );
        await writeTelemedAudit({
          tenant,
          entity: "veterinarian",
          entityId: vet.id,
          action: "telemed.credential_rejected",
          summary: `Credential REJECTED for ${vet.display_name || `${vet.first_name} ${vet.last_name}`}.`,
          actor,
        });
        break;
      }
      case "activate": {
        const vet = requireVet();
        if (vet.credential_status !== "VERIFIED") {
          return NextResponse.json({ error: "Activation requires a VERIFIED credential." }, { status: 422 });
        }
        await pgQueryStrict(
          `UPDATE clinical.veterinarians SET status = 'active', updated_at = now()
            WHERE id = $1::uuid AND tenant_id = $2`,
          [vet.id, tenant],
        );
        await setAppStatus("approved", "telemed.vet_activated", `${application.contact_name} activated as a telemedicine veterinarian.`);
        // §1.2.1/§1.3 last mile: mint the sign-in in the same act.
        // A provisioning failure never un-activates the vet — the
        // outcome is named on the response and in the audit trail.
        try {
          activationProvisioning = await provisionVetSignIn({
            tenant,
            application,
            vet,
            actor,
          });
          await writeTelemedAudit({
            tenant,
            entity: "vet_partner_application",
            entityId: id,
            action: "telemed.vet_signin_provisioned",
            summary: activationProvisioning.note,
            actor,
          });
        } catch (e) {
          activationProvisioning = {
            accountLinked: false,
            note: `Activation stands, but the sign-in was NOT provisioned: ${e instanceof Error ? e.message : "provisioning failed"}. The vet cannot sign in until provisioning is re-run (re-activation is idempotent) or the account is minted from the onboarding console.`,
          };
          await writeTelemedAudit({
            tenant,
            entity: "vet_partner_application",
            entityId: id,
            action: "telemed.vet_signin_provision_failed",
            summary: activationProvisioning.note,
            actor,
          }).catch(() => undefined);
        }
        break;
      }
      case "approve_application": {
        if (application.partner_type === "telemedicine") {
          return NextResponse.json(
            { error: "Telemedicine vets are approved by activation, after credential verification." },
            { status: 422 },
          );
        }
        await setAppStatus("approved", "telemed.application_approved", `Referral (lead-only) application approved for ${application.practice_name}.`);
        break;
      }
      case "reject_application": {
        if (application.status === "approved") {
          return NextResponse.json({ error: "An approved application cannot be rejected here." }, { status: 409 });
        }
        await setAppStatus("rejected", "telemed.application_rejected", `Application rejected for ${application.practice_name} (${application.contact_name}).`);
        break;
      }
      default:
        return NextResponse.json({ error: `Unknown action "${action}".` }, { status: 400 });
    }

    const d = await detail(tenant, id);
    return NextResponse.json({
      ok: true,
      ...d,
      ...(activationProvisioning ? { activationProvisioning } : {}),
    });
  } catch (e) {
    const status = (e as { status?: number })?.status;
    if (status === 409) {
      return NextResponse.json({ error: (e as Error).message }, { status: 409 });
    }
    console.error("[admin/telemed/credentialing/vet POST]", e);
    return NextResponse.json({ error: "The action could not be completed." }, { status: 500 });
  }
}
