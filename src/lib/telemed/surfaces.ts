// ============================================================================
// Telemedicine portal — section + surface registry (Master Tree B.12
// Veterinary/Clinical + B.13 Telemedicine Center; Admin Data Graph
// "TELEMED PORTAL (/vet/*)").
//
// This registry is the shelf's single source of shape: the /vet layout
// generates its navigation from it (filtered by the resolved role and
// the user's granted portal modules), and every section page renders
// its surfaces from it. A surface is a component shaped to its REAL
// table — real column names from the live schema — and READ LIVE by
// /api/telemed/workbench (lib/telemedicine/workbench.ts): real rows
// for the signed-in role, or an honest empty state. No demo data,
// ever.
//
// Table census behind this registry (verified live 2026-10-14):
//   pre-existing telemed family — veterinarians, veterinarian_licenses,
//   vet_profiles, vet_shifts, vet_referrals (directory, 69 rows),
//   virtual_vcprs, consultation_sessions, consultation_payments,
//   prescriptions, triage_sessions, triage_rate_limits,
//   vet_knowledge_base, state_vcpr_rules (51 rows), pharmacy_profiles,
//   pharmacy_partner_applications, pharmacy_audit_log, vet_leads,
//   vet_partner_applications.
//   added by the foundation (20261041) — telemed_referrals,
//   telemed_insurance_claims, telemed_incidents,
//   telemed_session_assignments, telemed_quality_flags.
// The legacy camelCase `consultations` table is deliberately NOT here:
// it is the salon's B.1 consultation intake (wired to the CRM convert
// flow), not a telemedicine store.
// ============================================================================

export type TelemedRole = "vet" | "pharmacy";

export interface TelemedColumn {
  label: string;
  key: string;
}

export interface TelemedSurfaceDef {
  /** Real table in the clinical schema. */
  table: string;
  title: string;
  description: string;
  columns: TelemedColumn[];
}

export interface TelemedSectionDef {
  slug: string;
  label: string;
  /** One-line purpose shown on the dashboard cards. */
  blurb: string;
  /** Portal roles that natively see this section. Admin sees all. */
  roles: TelemedRole[];
  /** Module code this section belongs to (Master Tree gate). */
  module: "vet" | "telemed";
  surfaces: TelemedSurfaceDef[];
}

const SESSION_COLS: TelemedColumn[] = [
  { label: "Scheduled", key: "scheduled_at" },
  { label: "Client", key: "client_id" },
  { label: "Pet", key: "pet_id" },
  { label: "Chief complaint", key: "chief_complaint" },
  { label: "Urgency", key: "urgency_level" },
  { label: "Mode", key: "assigned_mode" },
  { label: "Status", key: "status" },
];

export const TELEMED_SECTIONS: TelemedSectionDef[] = [
  {
    slug: "patients",
    label: "Patients",
    blurb:
      "Your patients — pets tied to you by a real clinical link: your consults, handoffs you sent or received, VCPRs you hold, or referrals you authored. Each patient's record (profile, vaccinations, the current medication list and the prescription record, allergies, history, VCPRs, insurance claims) is served by /api/telemed/patients, gated by that link in SQL; unrelated pets are never exposed, and every record view is audited. The medication list (clinical.pet_medications) and allergy record (clinical.pet_allergies) — migration 20261176 — are written from the record by the attending vet and by the owner for their own pets; each entry carries which side recorded it.",
    roles: ["vet"],
    module: "telemed",
    surfaces: [],
  },
  {
    slug: "messages",
    label: "Client Messages",
    blurb:
      "Conversations with your clients between consults (decision sweep 2026-10-25, item 6): a client who has had a consult or holds a VCPR with you can write from their Messages page, and your replies land in the same thread (public.vet_message_threads / public.vet_messages, migration 20261191; served by /api/vet/messages, scoped in SQL to threads where you are the vet). Clients outside that care relationship cannot cold-message you.",
    roles: ["vet"],
    module: "telemed",
    surfaces: [],
  },
  {
    slug: "labs",
    label: "Lab Results",
    blurb:
      "Lab orders and results (clinical.lab_results): order a test against a patient, enter results as they come back (pending → resulted → reviewed). Owners see the same rows in their Lab Results page. Before migration 20261083 is applied the queue states that plainly instead of erroring.",
    roles: ["vet"],
    module: "telemed",
    surfaces: [],
  },
  {
    slug: "queue",
    label: "Consultation Queue",
    blurb: "Sessions waiting for a veterinarian, and the assignment trail behind every routing decision.",
    roles: ["vet"],
    module: "telemed",
    surfaces: [
      {
        table: "consultation_sessions",
        title: "Waiting sessions",
        description:
          "Booked telemedicine and teletriage sessions with no veterinarian yet assigned. Claiming a session is gated by the vet.start_session action permission.",
        columns: SESSION_COLS,
      },
      {
        table: "telemed_session_assignments",
        title: "Assignment trail",
        description:
          "Every initial assignment, reassignment, and queue claim — who routed the session, to whom, and whether it was accepted.",
        columns: [
          { label: "Assigned", key: "created_at" },
          { label: "Session", key: "session_id" },
          { label: "From vet", key: "from_vet_id" },
          { label: "To vet", key: "to_vet_id" },
          { label: "Type", key: "assignment_type" },
          { label: "Status", key: "status" },
        ],
      },
    ],
  },
  {
    slug: "sessions",
    label: "Consultations",
    blurb: "Telemedicine sessions: video consults with SOAP notes, consent records, and VCPR linkage.",
    roles: ["vet"],
    module: "telemed",
    surfaces: [
      {
        table: "consultation_sessions",
        title: "My sessions",
        description:
          "Sessions assigned to you. The clinical record lives on the session itself — SOAP subjective/objective/assessment/plan, finalized timestamp, telemedicine + recording consents, and the establishing VCPR.",
        columns: [
          ...SESSION_COLS,
          { label: "SOAP finalized", key: "soap_finalized_at" },
          { label: "Consent", key: "consent_at" },
        ],
      },
    ],
  },
  {
    slug: "triage",
    label: "AI Triage",
    blurb: "Pawzsly AI teletriage intake: symptom narratives, urgency scoring, and the knowledge base behind it.",
    roles: ["vet"],
    module: "telemed",
    surfaces: [
      {
        table: "triage_sessions",
        title: "Triage sessions",
        description:
          "AI triage intakes (B.13.1.1) — symptoms as the pet parent wrote them, the AI urgency call and recommendation, red flags, and whether the intake escalated into a booked consultation.",
        columns: [
          { label: "Received", key: "created_at" },
          { label: "Pet", key: "pet_id" },
          { label: "Symptoms", key: "symptoms_text" },
          { label: "AI urgency", key: "ai_urgency" },
          { label: "AI recommendation", key: "ai_recommendation" },
          { label: "Escalated", key: "escalated_to_booking" },
        ],
      },
      {
        table: "vet_knowledge_base",
        title: "Triage knowledge base",
        description:
          "The veterinary knowledge the triage matcher retrieves against — titled clinical documents by category and species, with embeddings for semantic match.",
        columns: [
          { label: "Title", key: "title" },
          { label: "Category", key: "category" },
          { label: "Species", key: "species" },
          { label: "Source", key: "source" },
          { label: "Active", key: "is_active" },
        ],
      },
      {
        table: "triage_rate_limits",
        title: "Triage rate limits",
        description:
          "Abuse control for the public triage intake — one row per accepted request, keyed by source IP.",
        columns: [
          { label: "Recorded", key: "created_at" },
          { label: "Source IP", key: "ip_address" },
        ],
      },
    ],
  },
  {
    slug: "prescriptions",
    label: "Prescriptions",
    blurb: "Prescriptions you have written — VCPR-bound, state-checked, and routed to the fulfilling pharmacy.",
    roles: ["vet"],
    module: "telemed",
    surfaces: [
      {
        table: "prescriptions",
        title: "My prescriptions",
        description:
          "Every prescription carries its establishing VCPR, the state it was prescribed under, controlled-substance and extra-label flags, and the pharmacy fulfillment state. Issuing and forwarding are separate action permissions (vet.issue_prescription, vet.forward_prescription).",
        columns: [
          { label: "Written", key: "created_at" },
          { label: "Medication", key: "medication_name" },
          { label: "Strength", key: "strength" },
          { label: "Qty", key: "quantity" },
          { label: "Refills", key: "refills_allowed" },
          { label: "Pharmacy", key: "pharmacy_partner" },
          { label: "Status", key: "status" },
        ],
      },
    ],
  },
  {
    slug: "pharmacy",
    label: "Pharmacy",
    blurb: "The fulfillment side: incoming prescriptions, dispense state, and your pharmacy partner record.",
    roles: ["pharmacy"],
    module: "vet",
    surfaces: [
      {
        table: "prescriptions",
        title: "Fulfillment queue",
        description:
          "Prescriptions routed to this pharmacy, with the queue actions the fulfillment state machine offers at each step — verify, accept, ship (tracking number required), delivered — gated by the pharmacy.dispense action permission and written to pharmacy_audit_log on every act. Patient history is minimum-necessary and separately gated.",
        columns: [
          { label: "Received", key: "created_at" },
          { label: "Medication", key: "medication_name" },
          { label: "Strength", key: "strength" },
          { label: "Qty", key: "quantity" },
          { label: "Pharmacy status", key: "pharmacy_status" },
          { label: "Order", key: "pharmacy_order_id" },
          { label: "Tracking", key: "tracking_number" },
        ],
      },
      {
        table: "pharmacy_profiles",
        title: "Pharmacy profile",
        description:
          "Your partner record: license on file, license state and expiry, and whether a DEA number is on file. Status is set by admin review of your partner application.",
        columns: [
          { label: "Pharmacy", key: "pharmacy_name" },
          { label: "License", key: "license_number" },
          { label: "State", key: "license_state" },
          { label: "Expires", key: "license_expires_at" },
          { label: "DEA on file", key: "dea_number_on_file" },
          { label: "Status", key: "status" },
        ],
      },
      {
        table: "pharmacy_partner_applications",
        title: "Partner applications",
        description:
          "Applications to become a pharmacy partner — fulfillment-center and independent-pharmacist tracks — with the ZIP codes each applicant serves.",
        columns: [
          { label: "Applied", key: "created_at" },
          { label: "Pharmacy", key: "pharmacy_name" },
          { label: "Pharmacist", key: "pharmacist_name" },
          { label: "Track", key: "partner_type" },
          { label: "ZIPs served", key: "zip_codes_served" },
          { label: "Status", key: "status" },
        ],
      },
    ],
  },
  {
    slug: "pharmacy-audit",
    label: "Pharmacy Audit Log",
    blurb: "The HIPAA action-gate trail: every sensitive pharmacy action, with actor, reason, and request context.",
    roles: ["pharmacy"],
    module: "vet",
    surfaces: [
      {
        table: "pharmacy_audit_log",
        title: "Audit trail",
        description:
          "Append-only record of gated pharmacy actions — prescription views, dispenses, refills, forwards, and patient-history access — each with its stated reason.",
        columns: [
          { label: "When", key: "created_at" },
          { label: "Action", key: "action" },
          { label: "Prescription", key: "prescription_id" },
          { label: "Patient ref", key: "patient_ref" },
          { label: "Reason", key: "reason" },
        ],
      },
    ],
  },
  {
    slug: "referrals",
    label: "Referrals",
    blurb: "Cases referred out to specialists and local practices, and the referral practice directory behind them.",
    roles: ["vet"],
    module: "vet",
    surfaces: [
      {
        table: "telemed_referrals",
        title: "Case referrals",
        description:
          "Referrals you have sent — the case, the receiving practice, urgency, and where the referral stands. A referral targets a directory practice or an external practice by name.",
        columns: [
          { label: "Created", key: "created_at" },
          { label: "Pet", key: "pet_id" },
          { label: "Specialty", key: "specialty" },
          { label: "Reason", key: "reason" },
          { label: "Urgency", key: "urgency" },
          { label: "Status", key: "status" },
        ],
      },
      {
        table: "vet_referrals",
        title: "Practice directory",
        description:
          "The referral directory: external practices with addresses, specialties, emergency and 24-hour flags, and hours — the targets a case referral points at.",
        columns: [
          { label: "Practice", key: "practice_name" },
          { label: "City", key: "address_city" },
          { label: "State", key: "address_state" },
          { label: "Specialties", key: "specialties" },
          { label: "Emergency", key: "is_emergency" },
          { label: "24 hr", key: "is_24hr" },
          { label: "Active", key: "is_active" },
        ],
      },
    ],
  },
  {
    slug: "records",
    label: "Patient Records",
    blurb: "Virtual VCPRs and the clinical record chain they authorize.",
    roles: ["vet"],
    module: "vet",
    surfaces: [
      {
        table: "virtual_vcprs",
        title: "Virtual VCPRs",
        description:
          "Established veterinarian-client-patient relationships — the legal basis for telemedicine prescribing. Each VCPR names the vet, client, pet, governing state, and the session that established it; prescriptions check against it.",
        columns: [
          { label: "Established", key: "established_at" },
          { label: "Client", key: "client_id" },
          { label: "Pet", key: "pet_id" },
          { label: "State", key: "state_code" },
          { label: "Expires", key: "expires_at" },
          { label: "Active", key: "is_active" },
        ],
      },
    ],
  },
  {
    slug: "calendar",
    label: "Calendar",
    blurb:
      "Your appointment calendar: booked consults against your declared availability windows on one month grid (backed by /api/telemed/calendar). The workbench tables stay; this is the calendar view of the same schedule.",
    roles: ["vet"],
    module: "telemed",
    surfaces: [],
  },
  {
    slug: "availability",
    label: "Availability",
    blurb:
      "Your telemedicine shifts by state — licensure-scoped bookable windows. Declare and withdraw windows on the Availability page (backed by /api/telemed/availability over clinical.vet_shifts); the page also presents your next-7-days coverage, computed from the same declared windows (§10.2).",
    roles: ["vet"],
    module: "vet",
    surfaces: [],
  },
  {
    slug: "listings",
    label: "Listings & packages",
    blurb:
      "Your service listings and care packages (§14.2 / §14.4): the consult types you offer with their durations, and your packages & follow-up plans with their prices — managed here (backed by /api/telemed/listings and /api/telemed/packages over clinical.vet_service_listings / clinical.vet_care_packages) and presented on your public storefront (§14.1) while they are active. The consult fee itself stays admin-set; these are your offers beside it.",
    roles: ["vet"],
    module: "vet",
    surfaces: [],
  },
  {
    slug: "teach",
    label: "Teach",
    blurb:
      "Author courses for the Learning Center: your instructor courses, modules, lessons, blocks, and quizzes (backed by /api/vet/teach, gated by instructor status — an active lms.course_instructors row or a vet roster record — never by admin scope). Publishing stays an admin gate: a vet draft is unpublished until admin publishes it.",
    roles: ["vet"],
    module: "telemed",
    surfaces: [],
  },
  {
    slug: "support",
    label: "Support",
    blurb:
      "The telemedicine door into the one platform support desk (§13): file under the troubleshooting topics — connection issues, video quality, prescription errors, client disputes, credentialing, order & delivery, payouts — and follow the thread on the same ticket. Tickets land in the shared support_tickets store the admin desk works; the partner pharmacy files through the same page.",
    roles: ["vet", "pharmacy"],
    module: "telemed",
    surfaces: [],
  },
  {
    slug: "earnings",
    label: "Earnings",
    blurb:
      "Your earnings (§14.6), computed on read from the real stores: consults and their recorded fee splits, charges by status, payouts by status with the next release, and the monthly roll-up. No consults yet means honest zeros.",
    roles: ["vet"],
    module: "telemed",
    surfaces: [],
  },
  {
    slug: "credentials",
    label: "Credentials & Compliance",
    blurb: "Your registry record, state licenses, the VCPR rules that govern your practice, and open quality flags.",
    roles: ["vet"],
    module: "vet",
    surfaces: [
      {
        table: "veterinarians",
        title: "Vet registry",
        description:
          "The platform's veterinarian registry: credential status and verification, malpractice coverage, payout terms, and account status. Admin verifies credentials here before sessions can be granted.",
        columns: [
          { label: "Name", key: "display_name" },
          { label: "Specialties", key: "specialties" },
          { label: "Credential status", key: "credential_status" },
          { label: "Verified", key: "credential_verified_at" },
          { label: "Malpractice expires", key: "malpractice_expires_at" },
          { label: "Status", key: "status" },
        ],
      },
      {
        table: "veterinarian_licenses",
        title: "State licenses",
        description:
          "Per-state license records: number, standing, issue and expiry, and when the platform verified each one. Telemedicine is only lawful where a license here is active.",
        columns: [
          { label: "State", key: "state_code" },
          { label: "License #", key: "license_number" },
          { label: "Standing", key: "license_status" },
          { label: "Issued", key: "issued_at" },
          { label: "Expires", key: "expires_at" },
          { label: "Verified", key: "verified_at" },
        ],
      },
      {
        table: "state_vcpr_rules",
        title: "State VCPR rules",
        description:
          "The per-state telemedicine rulebook: whether a virtual VCPR is allowed, synchronous-video requirements, day-supply caps by drug class, and controlled-substance/compounding/extra-label allowances. Draft until legal review is recorded.",
        columns: [
          { label: "State", key: "state_name" },
          { label: "Virtual VCPR", key: "virtual_vcpr_allowed" },
          { label: "Sync video required", key: "requires_synchronous_video" },
          { label: "Max antimicrobial days", key: "max_antimicrobial_days" },
          { label: "Controlled substances", key: "allows_controlled_substances" },
          { label: "Legal reviewed", key: "legal_reviewed" },
        ],
      },
      {
        table: "vet_partner_applications",
        title: "Partner applications",
        description:
          "Telemedicine partner applications and their review state — approval here is what provisions a vet portal account.",
        columns: [
          { label: "Applied", key: "created_at" },
          { label: "Practice", key: "practice_name" },
          { label: "Contact", key: "contact_name" },
          { label: "Track", key: "partner_type" },
          { label: "Status", key: "status" },
        ],
      },
      {
        table: "telemed_quality_flags",
        title: "Quality flags",
        description:
          "Clinical quality and prescription-compliance flags raised by admin review — on you, your sessions, or your prescriptions — with their resolution state.",
        columns: [
          { label: "Raised", key: "created_at" },
          { label: "Target", key: "target_type" },
          { label: "Flag", key: "flag_type" },
          { label: "Severity", key: "severity" },
          { label: "Status", key: "status" },
        ],
      },
    ],
  },
  {
    slug: "leads",
    label: "Leads",
    blurb: "Pet-owner leads routed from AI triage — review and response are the first granted actions on a vet account.",
    roles: ["vet"],
    module: "vet",
    surfaces: [
      {
        table: "vet_leads",
        title: "Case leads",
        description:
          "Owner leads generated by teletriage and sent to a vet for response: the pet, the AI urgency and recommendation, whether the owner consented to contact, and the response/follow-up trail. Reviewing leads (vet.review_lead) is a lead-only action — it does not grant session or prescribing rights.",
        columns: [
          { label: "Received", key: "created_at" },
          { label: "Owner", key: "owner_name" },
          { label: "Pet", key: "pet_name" },
          { label: "Species", key: "pet_species" },
          { label: "Urgency", key: "urgency" },
          { label: "Sent to vet", key: "sent_to_vet_at" },
          { label: "Status", key: "status" },
        ],
      },
      {
        table: "vet_lead_deliveries",
        title: "Referral leads sent to you",
        description:
          "Leads from pet owners in states where you are a referral partner, delivered to you by the platform when the lead was captured. Mark one viewed when you have read it, and respond so the pet owner hears back from you — your response is sent to the owner and kept on the lead. A referral carries no session or prescribing rights; it is the owner's request, handed to you because your state is yours.",
        columns: [
          { label: "Received", key: "sent_at" },
          { label: "Owner", key: "owner_name" },
          { label: "Pet", key: "pet_name" },
          { label: "Species", key: "pet_species" },
          { label: "Urgency", key: "urgency" },
          { label: "State", key: "jurisdiction" },
          { label: "Vet", key: "vet_name" },
          { label: "Status", key: "delivery_label" },
        ],
      },
    ],
  },
  {
    slug: "claims",
    label: "Insurance Claims",
    blurb: "Pet-insurance claims filed from consultations — submitted amounts, decisions, and payment state.",
    roles: ["vet"],
    module: "vet",
    surfaces: [
      {
        table: "telemed_insurance_claims",
        title: "Claims",
        description:
          "Claims tied to consultation sessions: insurer, policy and claim numbers, claimed vs approved amounts, and the decision trail.",
        columns: [
          { label: "Filed", key: "created_at" },
          { label: "Insurer", key: "insurer_name" },
          { label: "Claim #", key: "claim_number" },
          { label: "Claimed", key: "amount_claimed_cents" },
          { label: "Approved", key: "amount_approved_cents" },
          { label: "Status", key: "status" },
        ],
      },
      {
        table: "insurance_partners",
        title: "Insurance partners (§7.2)",
        description:
          "The insurers the platform works with on claims — contacts and claims portals, maintained by the admin desk in the partner register. Empty until a real partner is recorded; no partner is ever invented here.",
        columns: [
          { label: "Partner", key: "name" },
          { label: "Status", key: "status" },
          { label: "Contact", key: "contact_name" },
          { label: "Email", key: "contact_email" },
          { label: "Phone", key: "contact_phone" },
          { label: "Website", key: "website" },
          { label: "Claims portal", key: "claims_portal_url" },
        ],
      },
    ],
  },
  {
    slug: "incidents",
    label: "Incidents",
    blurb: "Clinical incident reports — filed here, reviewed by admin, and kept with the case they belong to.",
    roles: ["vet", "pharmacy"],
    module: "telemed",
    surfaces: [
      {
        table: "telemed_incidents",
        title: "Incident reports",
        description:
          "Incidents on sessions and prescriptions: type, severity, whether the report contains PHI, and the review outcome. Pharmacy reporters file under HIPAA-strict handling.",
        columns: [
          { label: "Filed", key: "created_at" },
          { label: "Type", key: "incident_type" },
          { label: "Severity", key: "severity" },
          { label: "Reporter", key: "reporter_type" },
          { label: "Contains PHI", key: "contains_phi" },
          { label: "Status", key: "status" },
        ],
      },
    ],
  },
  {
    // §20.1 — the vet's own notification face. It is NOT a workbench
    // surface (its rows are the vet's recorded sends in email_messages,
    // not a clinical table), so surfaces is empty by design: the page
    // at src/app/(portals)/vet/notifications reads
    // GET /api/telemed/notifications directly. This entry exists so
    // the portal navigation carries the section.
    slug: "notifications",
    label: "Notifications",
    blurb: "Telemedicine notifications sent to you — consults routed or assigned to you, by email and text.",
    roles: ["vet"],
    module: "telemed",
    surfaces: [],
  },
  {
    slug: "billing",
    label: "Billing & Payouts",
    blurb: "Consultation payments: the client charge, your payout, and the platform fee — per session.",
    roles: ["vet"],
    module: "telemed",
    surfaces: [
      {
        table: "consultation_payments",
        title: "Session payments",
        description:
          "One payment record per paid session, split at charge time into vet payout and platform fee, with refund state. Payouts ride the session's connected account.",
        columns: [
          { label: "Charged", key: "created_at" },
          { label: "Session", key: "session_id" },
          { label: "Amount", key: "amount_cents" },
          { label: "Vet payout", key: "vet_payout_cents" },
          { label: "Platform fee", key: "platform_fee_cents" },
          { label: "Status", key: "status" },
        ],
      },
    ],
  },
  {
    slug: "commercial",
    label: "Agreements & Terms",
    blurb:
      "The §12 commercial instruments published to your audience — data processing addendum, professional liability, termination, dispute resolution, the single partner agreement, non-circumvention, and the liability allocation matrix — read from the same published store the admin desk oversees (GET /api/telemed/commercial), with your §12.2 liability standing. Authoring lives in the admin Document Center; unpublished instruments are an honest absence here.",
    roles: ["vet", "pharmacy"],
    module: "telemed",
    surfaces: [],
  },
  {
    slug: "rules",
    label: "Prescribing Rules",
    blurb:
      "The verification, substitution, controlled-substance, and extra-label/compounding rules stated exactly as the code enforces them (§16.3, §6.8, §21.3): verification as a recorded act with no verify-before-accept ordering, no substitution mechanism anywhere in the platform, the DEA-verified transmission gate for controlled substances, and the state posture for compounding and extra-label use.",
    roles: ["vet", "pharmacy"],
    module: "telemed",
    surfaces: [],
  },
  {
    slug: "referral-terms",
    label: "Referral Terms",
    blurb:
      "The Vet Care Referral Terms (§5.3): the published terms document when the platform has published it (doc_articles), and until then an honest statement of what the referral flow itself enforces — no terms text is fabricated and no acceptance is recorded, because no acceptance store exists.",
    roles: ["vet"],
    module: "telemed",
    surfaces: [],
  },
];

export function telemedSection(slug: string): TelemedSectionDef | null {
  return TELEMED_SECTIONS.find((s) => s.slug === slug) ?? null;
}

/** Every distinct table the shelf stands a surface on. */
export function telemedTables(): string[] {
  const seen = new Set<string>();
  for (const s of TELEMED_SECTIONS) for (const sf of s.surfaces) seen.add(sf.table);
  return [...seen];
}
