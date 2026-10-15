import "server-only"
import type pg from "pg"
import {
  getPharmacyLiabilityStanding,
  type LiabilityStanding,
} from "@/lib/telemedicine/commercial"
import type { PharmacyPartner } from "@/lib/telemedicine/prescriptions"

// ============================================================================
// telemedicine/pharmacy-profile.ts — Telemedicine §15: PHARMACY
// STOREFRONT & CATALOG, CENSUS-CLOSED under Sunny's single-partner
// collapse (tree §15, quoted verbatim):
//   15.1 Pharmacy profile (licenses, service area)    ⚡ M11,M14   P1
//   15.2 Formulary / product catalog                  ⚡ M14       P2
//   15.3 Pricing & inventory sync                     ⚡ M3,M14    P2
//   15.4 Compounding capabilities                     ⚡ M11,M14   P3
//   15.5 Delivery & shipping options (incl. cold chain) ⚡ M14     P2
//   15.6 Pharmacy ratings & SLAs                      ⚡ M14       P2
//
// THE ADDENDUM GOVERNS (Sunny's rulings, 2026-10-14 06:48 CDT — "his
// words govern over the tree where they differ"):
//   "Fulfillment: ONE national fulfillment partner — the vet clicks
//    "Send to Pharmacy" and the partner ships overnight (FedEx). Not a
//    multi-pharmacy marketplace."
//   "DEFER OR DROP (per Sunny — replaced by the single-partner model):
//    §15 Pharmacy Storefront & Catalog → becomes one partner profile."
//   "pharmacy scorecards → become contract terms with the one partner"
//   "§16.1 routing rules, §16.2 queue, §16.6 backorder logic → the
//    partner owns these."
//
// THE COLLAPSE MAPPING, LEAF BY LEAF (census 2026-10-14, firsthand):
//   15.1 STANDS — as the ONE partner profile. This lib + its route are
//        the partner's own face on that record (below).
//   15.2 COLLAPSED-BY-ADDENDUM — a formulary / product catalog is a
//        storefront surface of the retired multi-pharmacy model; the
//        formulary is the partner's own system. No formulary store
//        exists either (below).
//   15.3 GATED + COLLAPSED — pricing & inventory are the partner's own
//        system and contract terms (and the leaf is M3 money-tagged).
//        NO pharmacy pricing store exists in any schema (below) — a
//        platform-side pricing record is Sunny's schema call.
//   15.4 COLLAPSED-BY-ADDENDUM — compounding capability is a fact of
//        the single partner agreement (the regulatory face is §21.3);
//        pharmacy_profiles carries no compounding columns and the
//        partner application carried none either (firsthand, below).
//   15.5 COLLAPSED-BY-ADDENDUM — delivery IS the partner's FedEx
//        overnight operation. The platform's side of delivery —
//        transmission to the partner, pharmacy_status stages, tracking
//        fields on prescriptions — was built in module 4
//        (prescriptions.ts; the §16.4 data face). No delivery-options
//        store or config exists platform-side, and none is needed.
//   15.6 COLLAPSED-BY-ADDENDUM — ratings & SLAs are the addendum's
//        "contract terms with the one partner" (scorecards, quoted
//        above). No pharmacy ratings store exists; reviews are
//        product-keyed. Not a platform surface.
//
// THE STORE (firsthand information_schema + pg_constraint, 2026-10-14):
//   clinical.pharmacy_profiles — 20 columns, PRIMARY KEY only (no CHECK,
//   no FK, no unique), RLS ENABLED with ZERO policies (deny-all to the
//   PostgREST roles; the app reads via the owner-role pool), 0 rows:
//     id, tenant_id, portal_user_id (both uuid NOT NULL — the identity
//     key resolvePharmacyActor resolves on),
//     pharmacy_name,
//     license_number, license_state, license_expires_at,
//     dea_number_on_file (bool), dea_number, dea_expires_at,
//     vet_vipps_accredited (bool), vet_vipps_expires_at,
//     insurance_provider, insurance_policy_number, insurance_expires_at,
//     w9_on_file (bool), w9_received_at,
//     status (text, default 'active' — NO CHECK; the platform-side
//     partner status the data graph contracts as "Pharmacy partner
//     status ← M11 Admin"),
//     created_at, updated_at.
//   The record is the §1.7 credentialing packet's verified half: the
//   application (clinical.pharmacy_partner_applications — 17 columns,
//   PK + a partner_type CHECK (fulfillment_center | independent), RLS
//   enabled with zero policies, 0 rows; contact + zip_codes_served
//   live THERE, pre-conversion) is applicant-supplied; conversion and
//   verification happen on the credentialing side (module 1's desk).
//   The profile
//   carries NO contact columns, NO service-area columns, NO
//   presentation fields of any kind.
//
// THE PHANTOM FORMULARY (settled firsthand, recorded so it is never
// re-chased): one information_schema.tables listing during this census
// named clinical.formulary_templates / clinical.formulary_template_items.
// Direct reads refuse them (42P01), pg_class carries NO formulary
// relation in ANY schema, and information_schema.schemata carries NO
// clinical schema — the listing was a corrupted read of the same family
// this program has caught before. The live catalog wins: no formulary
// store exists. The pricing relations that DO exist are other domains'
// (crm_pricing_rules, pricing_packages, seller_pricing_strategies,
// service_pricing — pg_class, firsthand); none is a pharmacy store.
//
// READERS BEFORE THIS LIB: the record's facts were consumed piecemeal —
// §6.2's DEA gate + the partner queue (prescriptions.ts), §12.2's
// liability standing (commercial.ts), §13's party resolution
// (support.ts) — but the partner had NO face on its own record: no way
// to see its license/DEA/VIPPS/insurance/W-9 standing as recorded.
// That read is 15.1's remainder, and it is all that remains of §15.
//
// THE FACE IS READ-ONLY — BY THE STORE'S DESIGN, NOT BY OMISSION.
// Every field on pharmacy_profiles is a verified credentialing fact
// (license, DEA, VIPPS, insurance, W-9) or platform state (status).
// There is no partner-maintainable field to write: the vet's §14.1
// presentation fields exist on the roster record; this record has
// none. A PATCH therefore refuses (route, 405) rather than letting the
// partner self-attest a credential into a new value — standing here is
// DERIVED from recorded facts, never asserted (module 1's pattern).
// Corrections route through credentialing; the partner's §13.5 support
// intake (support.ts, topic credentialing_issues) is its channel.
// Because there are no mutations, this lib writes no audit rows; and
// per audit.ts's LINE, a scoped self-read is not a disclosure and is
// not logged (commercial.ts's reads stand on the same line).
//
// STANDING DERIVATIONS (recorded facts only, expiry vs today — the
// prescriptions.ts / commercial.ts pattern):
//   license  — on file = number + state + expiry present, unexpired.
//   DEA      — verified = dea_number_on_file AND number present AND
//              unexpired (shapePartner's derivation, verbatim logic).
//              The DEA NUMBER ITSELF is never surfaced — presence and
//              expiry only, exactly as shapePartner shapes it.
//   VIPPS    — on file = accredited AND expiry present, unexpired.
//   insurance — commercial.ts's getPharmacyLiabilityStanding, reused
//              untouched, so the partner sees the identical standing
//              §12.2 shows the platform.
//   W-9      — the recorded flag + received timestamp; no expiry
//              semantics exist in the store and none are invented.
//   service area — 15.1's parenthetical names it; the record carries
//              no service-area field (the pre-conversion application
//              carried zip_codes_served). Under the addendum the single
//              partner serves nationally; the shape says recorded: null
//              rather than dressing the model up as a record field.
// ============================================================================

export interface LicenseStanding {
  number: string | null
  state: string | null
  expiresAt: string | null
  /** Number + state + expiry all present and unexpired. */
  onFile: boolean
  expired: boolean
}

export interface DeaStanding {
  /** The pharmacy_profiles.dea_number_on_file flag, as recorded. */
  onFileFlag: boolean
  /** A DEA number is recorded (the number itself is never surfaced). */
  numberPresent: boolean
  expiresAt: string | null
  expired: boolean
  /** onFileFlag AND number present AND unexpired (§6.2's gate facts). */
  verified: boolean
}

export interface VippsStanding {
  accredited: boolean
  expiresAt: string | null
  /** Accredited with an expiry on record, unexpired. */
  onFile: boolean
  expired: boolean
}

export interface W9Standing {
  onFile: boolean
  receivedAt: string | null
}

export interface PartnerProfile {
  id: string
  pharmacyName: string
  /** Platform-side partner status, as recorded (no CHECK in the store). */
  status: string
  license: LicenseStanding
  dea: DeaStanding
  vipps: VippsStanding
  insurance: LiabilityStanding
  w9: W9Standing
  serviceArea: {
    /** No service-area field exists on the record (see header). */
    recorded: null
    /** The addendum's model: one national fulfillment partner. */
    model: "single_national_partner"
  }
  createdAt: string
  updatedAt: string
}

const toDate = (v: unknown): string | null =>
  v ? new Date(v as string).toISOString().slice(0, 10) : null

const isExpired = (v: unknown): boolean =>
  v ? new Date(v as string).getTime() < Date.now() : false

/**
 * §15.1 — the partner's own profile: its pharmacy_profiles record with
 * every standing derived from the recorded facts. Identity-keyed on the
 * resolved partner (portal_user_id = the caller's auth id, via
 * resolvePharmacyActor) and tenant-scoped; a partner reads ONLY its own
 * record. Null when the record cannot be found for that partner.
 */
export async function getPartnerProfile(
  client: pg.Client,
  tenantId: string,
  partner: PharmacyPartner,
): Promise<PartnerProfile | null> {
  const res = await client.query(
    `SELECT id, pharmacy_name, status,
            license_number, license_state, license_expires_at,
            dea_number_on_file, dea_number, dea_expires_at,
            vet_vipps_accredited, vet_vipps_expires_at,
            w9_on_file, w9_received_at, created_at, updated_at
       FROM clinical.pharmacy_profiles
      WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
    [tenantId, partner.id],
  )
  const r = res.rows[0]
  if (!r) return null

  const licenseNumber = r.license_number ? String(r.license_number) : null
  const licenseState = r.license_state ? String(r.license_state) : null
  const licenseExpired = isExpired(r.license_expires_at)

  const deaOnFileFlag = r.dea_number_on_file === true
  const deaNumberPresent = Boolean(String(r.dea_number || "").trim())
  const deaExpired = isExpired(r.dea_expires_at)

  const vippsAccredited = r.vet_vipps_accredited === true
  const vippsExpired = isExpired(r.vet_vipps_expires_at)

  const insurance = await getPharmacyLiabilityStanding(client, tenantId, partner)

  return {
    id: r.id,
    pharmacyName: r.pharmacy_name || "Fulfillment partner",
    status: String(r.status),
    license: {
      number: licenseNumber,
      state: licenseState,
      expiresAt: toDate(r.license_expires_at),
      onFile: Boolean(licenseNumber && licenseState && r.license_expires_at) && !licenseExpired,
      expired: licenseExpired,
    },
    dea: {
      onFileFlag: deaOnFileFlag,
      numberPresent: deaNumberPresent,
      expiresAt: toDate(r.dea_expires_at),
      expired: deaExpired,
      verified: deaOnFileFlag && deaNumberPresent && !deaExpired,
    },
    vipps: {
      accredited: vippsAccredited,
      expiresAt: toDate(r.vet_vipps_expires_at),
      onFile: vippsAccredited && Boolean(r.vet_vipps_expires_at) && !vippsExpired,
      expired: vippsExpired,
    },
    insurance,
    w9: {
      onFile: r.w9_on_file === true,
      receivedAt: r.w9_received_at ? new Date(r.w9_received_at).toISOString() : null,
    },
    serviceArea: { recorded: null, model: "single_national_partner" },
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  }
}
