// ============================================================================
// Telemedicine portal — shared vocabulary (Telemedicine Portal tree §1).
//
// ONE portal, four user types (veterinarians, pharmacies, pet owners,
// admin). Pet owners meet telemedicine inside the customer portal (§19 of
// the customer tree — not this module). This file carries the vocabulary
// the partner + admin faces share: the resolved role, the application
// stage derivation, and the Module-1 section registry the portal's
// DB-driven nav renders. Pure TypeScript — no server imports — so client
// pages and API routes read the same definitions.
// ============================================================================

export type TelemedRole =
  | "admin"
  | "vet"
  | "pharmacy"
  | "vet_applicant"
  | "pharmacy_applicant"
  | "none";

/** Application lifecycle on vet_partner_applications.status /
 *  pharmacy_partner_applications.status (free-text column, no CHECK —
 *  this is the code-level vocabulary; the public intakes write 'new'). */
export const APPLICATION_STATUSES = [
  "new",
  "in_review",
  "credentialing",
  "approved",
  "rejected",
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/** The join-track stages a partner sees (§1.2): submitted → in review →
 *  credentialing → active. Derived from real rows only — see below. */
export type TrackStage =
  | "not_started"
  | "submitted"
  | "in_review"
  | "credentialing"
  | "credentialed"
  | "active"
  | "rejected";

export const TRACK_STAGE_LABELS: Record<TrackStage, string> = {
  not_started: "Not started",
  submitted: "Submitted",
  in_review: "In review",
  credentialing: "Credentialing",
  credentialed: "Credentialed — awaiting activation",
  active: "Active",
  rejected: "Not approved",
};

export const TRACK_STAGE_ORDER: TrackStage[] = [
  "submitted",
  "in_review",
  "credentialing",
  "credentialed",
  "active",
];

export interface VetApplicationRow {
  id: string;
  tenant_id: string;
  practice_name: string;
  contact_name: string;
  email: string;
  phone: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  zip_codes_served: string | null;
  license_number: string | null;
  license_state: string | null;
  partner_type: "lead_only" | "telemedicine" | string;
  status: string;
  notes: string | null;
  created_at: string;
}

export interface PharmacyApplicationRow {
  id: string;
  tenant_id: string;
  pharmacy_name: string;
  pharmacist_name: string;
  email: string;
  phone: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  zip_codes_served: string | null;
  license_number: string | null;
  license_state: string | null;
  partner_type: "fulfillment_center" | "independent" | string;
  status: string;
  notes: string | null;
  created_at: string;
  // No §1.7 packet fields here: under Sunny's single-partner ruling the
  // packet lives on pharmacy_profiles only (migration 20261053). This
  // table is the public intake record.
}

export interface VeterinarianRow {
  id: string;
  tenant_id: string;
  user_id: string | null;
  first_name: string;
  last_name: string;
  display_name: string | null;
  specialties: string[];
  credential_status: "PENDING" | "VERIFIED" | "REJECTED" | string;
  credential_verified_at: string | null;
  malpractice_policy_number: string | null;
  malpractice_expires_at: string | null;
  status: string;
  source_application_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface LicenseRow {
  id: string;
  vet_id: string;
  tenant_id: string | null;
  state_code: string;
  license_number: string;
  license_status: "ACTIVE" | "SUSPENDED" | "EXPIRED" | "REVOKED" | "PENDING" | string;
  issued_at: string | null;
  expires_at: string;
  verified_at: string | null;
  created_at: string;
}

export interface PharmacyProfileRow {
  id: string;
  tenant_id: string;
  portal_user_id: string;
  license_number: string | null;
  license_state: string | null;
  license_expires_at: string | null;
  pharmacy_name: string | null;
  dea_number_on_file: boolean;
  status: string;
  dea_number: string | null;
  dea_expires_at: string | null;
  vet_vipps_accredited: boolean;
  vet_vipps_expires_at: string | null;
  insurance_provider: string | null;
  insurance_policy_number: string | null;
  insurance_expires_at: string | null;
  w9_on_file: boolean;
  w9_received_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface VetProfileRow {
  id: string;
  tenant_id: string;
  portal_user_id: string;
  license_number: string | null;
  license_state: string | null;
  license_expires_at: string | null;
  specialty: string | null;
  clinic_name: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

/** §1.7 packet completeness for the pharmacy partner profile — the one
 *  record that carries the packet (migration 20261053). Each item is a
 *  fact read off the row; nothing is inferred. */
export interface PacketItem {
  key: string;
  label: string;
  present: boolean;
  detail: string | null;
}

export function pharmacyPacket(r: {
  license_number: string | null;
  license_state: string | null;
  dea_number: string | null;
  dea_expires_at: string | null;
  vet_vipps_accredited: boolean;
  vet_vipps_expires_at: string | null;
  insurance_provider: string | null;
  insurance_policy_number: string | null;
  insurance_expires_at: string | null;
  w9_on_file: boolean;
  w9_received_at: string | null;
}): PacketItem[] {
  return [
    {
      key: "state_license",
      label: "State pharmacy license",
      present: Boolean(r.license_number),
      detail: r.license_number
        ? `${r.license_number}${r.license_state ? ` (${r.license_state})` : ""}`
        : null,
    },
    {
      key: "dea",
      label: "DEA registration",
      present: Boolean(r.dea_number),
      detail: r.dea_number
        ? `${r.dea_number}${r.dea_expires_at ? ` — expires ${r.dea_expires_at}` : ""}`
        : null,
    },
    {
      key: "vet_vipps",
      label: "Vet-VIPPS accreditation",
      present: r.vet_vipps_accredited === true,
      detail: r.vet_vipps_accredited
        ? r.vet_vipps_expires_at
          ? `Accredited — expires ${r.vet_vipps_expires_at}`
          : "Accredited"
        : null,
    },
    {
      key: "insurance",
      label: "Insurance",
      present: Boolean(r.insurance_policy_number),
      detail: r.insurance_policy_number
        ? `${r.insurance_provider || "Policy"} ${r.insurance_policy_number}${
            r.insurance_expires_at ? ` — expires ${r.insurance_expires_at}` : ""
          }`
        : null,
    },
    {
      key: "w9",
      label: "W-9 on file",
      present: r.w9_on_file === true,
      detail: r.w9_on_file
        ? r.w9_received_at
          ? `Received ${String(r.w9_received_at).slice(0, 10)}`
          : "On file"
        : null,
    },
  ];
}

export function packetComplete(items: PacketItem[]): boolean {
  return items.every((i) => i.present);
}

/** The vet join-track stage, derived from the application row plus the
 *  linked roster record (§1.2.1). lead_only vets are referral partners —
 *  approval completes their track; they never enter credentialing. */
export function vetTrackStage(
  app: Pick<VetApplicationRow, "status" | "partner_type"> | null,
  vet: Pick<VeterinarianRow, "credential_status" | "status"> | null,
): TrackStage {
  if (!app) return "not_started";
  if (app.status === "rejected") return "rejected";
  // A vet converted at the VCPR sign-up gate stands as a referral
  // partner (signup-gate.ts §5.1) — conversion completes their track,
  // exactly like approval completes a lead-only partner's; they never
  // enter credentialing.
  if (app.status === "converted_referral") return "active";
  if (app.status === "approved") {
    if (app.partner_type !== "telemedicine") return "active";
    if (vet?.status === "active" && vet?.credential_status === "VERIFIED") return "active";
    if (vet?.credential_status === "VERIFIED") return "credentialed";
    return "credentialing";
  }
  if (app.status === "credentialing") return "credentialing";
  if (app.status === "in_review") return "in_review";
  return "submitted";
}

/** The pharmacy join-track stage (§1.2.2). An approved application with a
 *  pharmacy_profiles record is the active partner; approval alone is the
 *  last step before the profile is provisioned. */
export function pharmacyTrackStage(
  app: Pick<PharmacyApplicationRow, "status"> | null,
  profile: Pick<PharmacyProfileRow, "status"> | null,
): TrackStage {
  if (profile) return "active";
  if (!app) return "not_started";
  if (app.status === "rejected") return "rejected";
  if (app.status === "approved") return "credentialed";
  if (app.status === "in_review" || app.status === "credentialing") return "in_review";
  return "submitted";
}

export interface TelemedSection {
  key: string;
  label: string;
  href: string;
}

/** Module-1 sections. Later telemedicine modules append their sections
 *  here as their surfaces are built — the rail renders only what exists. */
export function telemedSections(role: TelemedRole): TelemedSection[] {
  const base: TelemedSection[] = [
    { key: "overview", label: "Overview", href: "/telemed" },
    { key: "join", label: "Join the Network", href: "/telemed/join" },
    { key: "scope", label: "Scope of Practice", href: "/telemed/scope-of-practice" },
  ];
  if (role === "admin") {
    base.push({ key: "desk", label: "Credentialing Desk", href: "/admin/telemed" });
  }
  return base;
}
