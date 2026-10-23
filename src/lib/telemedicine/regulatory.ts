import type pg from "pg"
import {
  writeTelemedAudit,
  requestIp,
  requestUserAgent,
} from "@/lib/telemedicine/audit"

// ============================================================================
// Telemedicine §21 REGULATORY & COMPLIANCE — census + the one admin
// read the section was missing. The READ writes nothing and appends
// no audit row (an aggregate regulatory read materializes no
// patient's record — audit.ts's THE LINE). The module's one WRITE is
// the legal-review desk (BL-14, setStateVcprRuleLegalReview below):
// the stamp on clinical.state_vcpr_rules is a governance act, and it
// IS audited (vcpr_rule.legal_reviewed / _cleared).
//
// The tree (§21, verbatim):
//   "21.1 Multi-state operations ⚡ M11,M5 P1
//        (state rules table, non-resident pharmacy licenses)
//    21.2 Telehealth & VCPR by state ⚡ M11,M5 P1
//    21.3 Compounding & extra-label (FDA guidance) ⚡ M11,M5 P3
//    21.4 Payments compliance ⚡ M3,M5 P1
//        (PCI, money transmission, sales tax)"
//
// CENSUS (firsthand, 2026-10-14 — foreground information_schema /
// pg_constraint reads + live counts + firsthand code reads on this
// lineage; nothing below rests on a delivered summary):
//
// 21.2 — WIRED, evidenced. clinical.state_vcpr_rules: 51 rows, 16
//   columns, NO tenant_id (tenant-less reference data). Live posture:
//   virtual VCPR allowed in 11 states, barred in 40;
//   requires_synchronous_video true in all 51; day-supply caps
//   (max_non_antimicrobial_days / max_antimicrobial_days /
//   max_flea_tick_days) carried per state; legal_reviewed was
//   stamped on 0 of 51 rows at census with NO surface able to stamp
//   it — the legal-review desk (BL-14, below) is that surface now;
//   the read's summary reports the live count. Enforcement/consumption
//   points, each read firsthand:
//   * the §19 booking gate (api/customer/telemedicine/consults) —
//     refuses a new consult 422 VCPR_NOT_ALLOWED_IN_STATE where the
//     rule bars virtual establishment, unless an active virtual_vcprs
//     record stands (follow-ups ride it, with that record's vet);
//   * the VCPR records writer (vcprs.ts) — a virtual-method
//     establishment is refused at write time where the rule bars it;
//   * single-state rule reads (customer.ts getVcprRule →
//     GET /api/customer/telemedicine/vcpr and the booking page);
//   * the Rx gate display (prescriptions.ts gateFacts — the rule row,
//     incl. its controlled-substances flag, returned as DATA);
//   * the §20.7 aggregate posture (health.ts vcprPosture).
//   The full-table reader is module 1's scope-of-practice page
//   (telemed-onboarding-credentialing lineage — a separate ship-batch
//   branch; it converges at assembly, so it is cross-referenced
//   here, not duplicated).
//   §6.2's STATE FLAG: the tree's §6.2 text is one sentence —
//   "Controlled substances (gated, DEA-verified pharmacies only)" —
//   and the gate it states (the partner record's DEA packet:
//   dea_number_on_file AND a dea_number present AND unexpired) IS
//   enforced at transmission in prescriptions.ts. The state flag
//   (state_vcpr_rules.allows_controlled_substances) was display-only
//   at census; under the owner's 2026-10-23 ruling (nothing in the
//   document is reserved — every item is a build item) it is now
//   ENFORCED at transmission too (BL-14): a seeded rule row that
//   forbids controlled substances refuses the send, and the sibling
//   compounding / extra-label allowances gate at authoring. This
//   read reports the enforcement as the fact it now is.
//
// 21.1 — the state rules table half is 21.2's store (above). The
//   licensure half: veterinarian_licenses is the per-state license
//   record BY DESIGN (vet_id + state_code + license_number +
//   license_status + issued/expires + verified_at; 0 rows — its
//   writers/readers are module 1's credentialing, separate branch).
//   NON-RESIDENT PHARMACY LICENSES HAVE NO REPRESENTATION:
//   pharmacy_profiles carries ONE license_number + ONE license_state
//   + expiry (the partner's home-state license, §15 census) and no
//   multi-state licensure list exists in any store. Under Sunny's
//   single-partner addendum, national licensure coverage is a
//   partner-agreement fact (§12.5 collapsed into the one partner
//   agreement); a licensure-coverage record is a SCHEMA CALL if he
//   wants it tracked in-product. Named on this read's shape, not
//   invented. What WAS missing and is built here: an admin
//   per-state regulatory read — §20.7 carries only aggregates, and
//   no admin face on this lineage serves the rules table itself.
//
// 21.3 — P3 CLOSE, per the tree's own tag. The regulatory DATA layer
//   exists: state_vcpr_rules.allows_compounding (true in exactly 1
//   state — CA) and allows_extra_label_use (true in 0 states), both
//   surfaced as data by getVcprRule; the Rx record carries the
//   vet-asserted flags is_compounded / is_extra_label_use
//   (prescriptions columns, written at authoring, read back on the
//   Rx and fulfillment reads). NO enforcement compares the flags to
//   the state rule (authoring is the vet's clinical act under the
//   consult's VCPR — the same posture §6.2 takes toward everything
//   except its one stated gate), and §15.4 established there are no
//   compounding operations on the partner side (partner-agreement
//   fact). The P3 phase builds nothing further; the practice-side
//   build, if it ever leaves P3, starts from these recorded facts.
//
// 21.4 — CENSUS. The money model is DECIDED (Sunny, 2026-10-14):
//   agency model — the platform is Merchant of Record under a
//   Master-ToS agency appointment; Stripe Connect Express with
//   destination charges; the platform strips its fee and the net
//   passes to the connected account on a payout delay; "Stripe
//   holds the transactional compliance liability" (his words) —
//   which is the money-transmission answer the tree's parenthetical
//   asks for, and PCI rides the processor (no card data touches
//   this platform's stores — consultation_payments carries only
//   Stripe ids). The telemed payment RECORD is
//   clinical.consultation_payments, read firsthand: id, tenant_id,
//   session_id (FK → consultation_sessions, UNIQUE — one payment
//   record per consult), amount_cents, currency,
//   vet_payout_cents + platform_fee_cents (the decided split,
//   recorded as facts), stripe_payment_intent_id,
//   stripe_transfer_id, status CHECK (pending | succeeded |
//   refunded | failed), paid_at, refunded_at, created_at. 0 rows,
//   and ZERO code references on this lineage — its first writer is
//   the §8 money build (the track's final program, in the decided
//   architecture); §19 takes no payment today. No telemed
//   sales-tax record exists: tax codes live in the platform
//   accounting family (acct_tax_codes) and §17.4 is their telemed
//   application — a money-section build, not this one. The Connect
//   payload library itself lives on the admin lineage
//   (admin-connect-trust-center @ 1f0b993 — payloads + Trust Center
//   controls, no live calls); this read reports the telemed side's
//   recorded state only. Execution is production-side.
// ============================================================================

export interface RegulatoryCount {
  key: string
  count: number
}

export interface StateVcprRuleRow {
  stateCode: string
  stateName: string
  virtualVcprAllowed: boolean
  requiresSynchronousVideo: boolean
  maxNonAntimicrobialDays: number | null
  maxAntimicrobialDays: number | null
  maxFleaTickDays: number | null
  allowsControlledSubstances: boolean
  allowsCompounding: boolean
  allowsExtraLabelUse: boolean
  notes: string | null
  legalReviewed: boolean
  legalReviewedAt: string | null
  legalReviewedBy: string | null
}

export interface TelemedRegulatory {
  tenantId: string
  stateRules: {
    source: "state_vcpr_rules"
    summary: {
      states: number
      virtualAllowed: number
      virtualBarred: number
      requiresSynchronousVideo: number
      controlledSubstancesAllowed: number
      compoundingAllowed: number
      extraLabelAllowed: number
      legalReviewed: number
    }
    states: StateVcprRuleRow[]
  }
  licensure: {
    vetLicenses: {
      source: "veterinarian_licenses"
      total: number
      vetsCovered: number
      byState: RegulatoryCount[]
    }
    partnerPharmacy: {
      source: "pharmacy_profiles"
      profiles: number
      licenseStates: RegulatoryCount[]
      nonResidentLicenses: { represented: false }
    }
  }
  controlledSubstances: {
    source: "state_vcpr_rules + prescriptions.ts §6.2 gate"
    deaGateEnforcedAt: "transmission"
    stateFlagEnforcement: "transmission"
    statesAllowing: number
  }
  paymentsCompliance: {
    source: "consultation_payments"
    chargeModel: "destination_charge"
    platformRole: "merchant_of_record"
    payments: { total: number; byStatus: RegulatoryCount[] }
  }
}

async function groupCount(
  client: pg.Client,
  sql: string,
  params: unknown[],
): Promise<RegulatoryCount[]> {
  const res = await client.query(sql, params)
  return res.rows.map((r: any) => ({
    key: String(r.key ?? "—"),
    count: Number(r.count) || 0,
  }))
}

export async function getTelemedRegulatory(
  client: pg.Client,
  tenantId: string,
): Promise<TelemedRegulatory> {
  // state_vcpr_rules is tenant-less reference data (no tenant_id
  // column — read firsthand); every other store is tenant-scoped.
  const rules = await client.query(
    `SELECT state_code, state_name, virtual_vcpr_allowed,
            requires_synchronous_video, max_non_antimicrobial_days,
            max_antimicrobial_days, max_flea_tick_days,
            allows_controlled_substances, allows_compounding,
            allows_extra_label_use, notes, legal_reviewed,
            legal_reviewed_at, legal_reviewed_by
       FROM clinical.state_vcpr_rules
      ORDER BY state_code ASC`,
  )
  const states: StateVcprRuleRow[] = rules.rows.map(shapeStateVcprRuleRow)
  const countWhere = (fn: (s: StateVcprRuleRow) => boolean) =>
    states.filter(fn).length

  const lic = await client.query(
    `SELECT count(*)::int AS total,
            count(DISTINCT vet_id)::int AS vets
       FROM clinical.veterinarian_licenses WHERE tenant_id = $1`,
    [tenantId],
  )
  const licByState = await groupCount(
    client,
    `SELECT state_code AS key, count(*)::int AS count
       FROM clinical.veterinarian_licenses
      WHERE tenant_id = $1 AND state_code IS NOT NULL
      GROUP BY state_code ORDER BY count DESC, state_code ASC`,
    [tenantId],
  )

  const pharm = await client.query(
    `SELECT count(*)::int AS total FROM clinical.pharmacy_profiles
      WHERE tenant_id = $1`,
    [tenantId],
  )
  const pharmStates = await groupCount(
    client,
    `SELECT license_state AS key, count(*)::int AS count
       FROM clinical.pharmacy_profiles
      WHERE tenant_id = $1 AND license_state IS NOT NULL
      GROUP BY license_state ORDER BY count DESC, license_state ASC`,
    [tenantId],
  )

  const payByStatus = await groupCount(
    client,
    `SELECT status AS key, count(*)::int AS count
       FROM clinical.consultation_payments
      WHERE tenant_id = $1 AND status IS NOT NULL
      GROUP BY status ORDER BY count DESC, status ASC`,
    [tenantId],
  )
  const payTotal = payByStatus.reduce((a, c) => a + c.count, 0)

  const csAllowed = countWhere((s) => s.allowsControlledSubstances)

  return {
    tenantId,
    stateRules: {
      source: "state_vcpr_rules",
      summary: {
        states: states.length,
        virtualAllowed: countWhere((s) => s.virtualVcprAllowed),
        virtualBarred: countWhere((s) => !s.virtualVcprAllowed),
        requiresSynchronousVideo: countWhere((s) => s.requiresSynchronousVideo),
        controlledSubstancesAllowed: csAllowed,
        compoundingAllowed: countWhere((s) => s.allowsCompounding),
        extraLabelAllowed: countWhere((s) => s.allowsExtraLabelUse),
        legalReviewed: countWhere((s) => s.legalReviewed),
      },
      states,
    },
    licensure: {
      vetLicenses: {
        source: "veterinarian_licenses",
        total: Number(lic.rows[0]?.total) || 0,
        vetsCovered: Number(lic.rows[0]?.vets) || 0,
        byState: licByState,
      },
      partnerPharmacy: {
        source: "pharmacy_profiles",
        profiles: Number(pharm.rows[0]?.total) || 0,
        licenseStates: pharmStates,
        nonResidentLicenses: { represented: false },
      },
    },
    controlledSubstances: {
      source: "state_vcpr_rules + prescriptions.ts §6.2 gate",
      deaGateEnforcedAt: "transmission",
      stateFlagEnforcement: "transmission",
      statesAllowing: csAllowed,
    },
    paymentsCompliance: {
      source: "consultation_payments",
      chargeModel: "destination_charge",
      platformRole: "merchant_of_record",
      payments: { total: payTotal, byStatus: payByStatus },
    },
  }
}

function shapeStateVcprRuleRow(r: any): StateVcprRuleRow {
  return {
    stateCode: String(r.state_code),
    stateName: String(r.state_name),
    virtualVcprAllowed: r.virtual_vcpr_allowed === true,
    requiresSynchronousVideo: r.requires_synchronous_video === true,
    maxNonAntimicrobialDays:
      r.max_non_antimicrobial_days == null ? null : Number(r.max_non_antimicrobial_days),
    maxAntimicrobialDays:
      r.max_antimicrobial_days == null ? null : Number(r.max_antimicrobial_days),
    maxFleaTickDays: r.max_flea_tick_days == null ? null : Number(r.max_flea_tick_days),
    allowsControlledSubstances: r.allows_controlled_substances === true,
    allowsCompounding: r.allows_compounding === true,
    allowsExtraLabelUse: r.allows_extra_label_use === true,
    notes: r.notes ?? null,
    legalReviewed: r.legal_reviewed === true,
    legalReviewedAt: r.legal_reviewed_at
      ? new Date(r.legal_reviewed_at).toISOString()
      : null,
    legalReviewedBy: r.legal_reviewed_by ?? null,
  }
}

// ----------------------------------------------------------------------------
// §21.1 / BL-14 — THE LEGAL-REVIEW DESK: the in-product seat where a
// state rule gets marked legally reviewed. state_vcpr_rules carried
// legal_reviewed / legal_reviewed_at / legal_reviewed_by from its
// first migration and NO surface could stamp them (0 of 51 rows
// reviewed at census, with accreditation vets coming — the review
// had no home). The desk stamps the row and writes the audit trail;
// clearing a stamp clears all three fields (an unreviewed rule must
// not keep a reviewer's name). The rules table is tenant-less
// reference data — the audit row rides the acting admin's tenant,
// exactly as the read's shape carries it.
// ----------------------------------------------------------------------------

export type SetLegalReviewResult =
  | { ok: true; state: StateVcprRuleRow }
  | { ok: false; error: "state_not_found" }

export async function setStateVcprRuleLegalReview(
  client: pg.Client,
  input: {
    tenantId: string
    stateCode: string
    reviewed: boolean
    actorAuthUserId: string | null
    /** The stamp recorded in legal_reviewed_by (the reviewer's seat). */
    reviewerLabel: string
    req: Request
  },
): Promise<SetLegalReviewResult> {
  const code = input.stateCode.trim().toUpperCase()
  const upd = await client.query(
    `UPDATE clinical.state_vcpr_rules
        SET legal_reviewed = $2,
            legal_reviewed_at = CASE WHEN $2 THEN now() ELSE NULL END,
            legal_reviewed_by = CASE WHEN $2 THEN $3 ELSE NULL END
      WHERE state_code = $1
      RETURNING state_code`,
    [code, input.reviewed, input.reviewerLabel],
  )
  if (!upd.rows[0]) return { ok: false, error: "state_not_found" }
  await writeTelemedAudit(client, {
    tenantId: input.tenantId,
    actorId: input.actorAuthUserId,
    actorType: "admin",
    action: input.reviewed
      ? "vcpr_rule.legal_reviewed"
      : "vcpr_rule.legal_review_cleared",
    reason: input.reviewed
      ? `state VCPR rule ${code} marked legally reviewed (legal-review desk) — stamp: ${input.reviewerLabel}`
      : `legal review stamp cleared for state VCPR rule ${code} (legal-review desk)`,
    details: {
      stateCode: code,
      legalReviewed: input.reviewed,
      legalReviewedBy: input.reviewed ? input.reviewerLabel : null,
    },
    ipAddress: requestIp(input.req),
    userAgent: requestUserAgent(input.req),
  })
  const reread = await client.query(
    `SELECT state_code, state_name, virtual_vcpr_allowed,
            requires_synchronous_video, max_non_antimicrobial_days,
            max_antimicrobial_days, max_flea_tick_days,
            allows_controlled_substances, allows_compounding,
            allows_extra_label_use, notes, legal_reviewed,
            legal_reviewed_at, legal_reviewed_by
       FROM clinical.state_vcpr_rules
      WHERE state_code = $1`,
    [code],
  )
  if (!reread.rows[0]) return { ok: false, error: "state_not_found" }
  return { ok: true, state: shapeStateVcprRuleRow(reread.rows[0]) }
}
