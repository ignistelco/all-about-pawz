import "server-only"
import type pg from "pg"
import {
  resolvePharmacyActor,
  resolveTelemedVet,
  type PharmacyPartner,
  type TelemedVetActor,
} from "@/lib/telemedicine/prescriptions"

export { resolvePharmacyActor, resolveTelemedVet }
export type { PharmacyPartner, TelemedVetActor }

// ============================================================================
// telemedicine/commercial.ts — Telemedicine §12: COMMERCIAL (tree §12 —
// 12.1 Data processing addendum ⚡ M11,M5 · 12.2 Professional liability
// insurance ⚡ M11 · 12.3 Termination ⚡ M11 · 12.4 Dispute resolution
// ⚡ M11,M13 · 12.5 Pharmacy agreement ★ ⚡ M5,M14 P1 · 12.6
// Non-circumvention ★ ⚡ M5,M14 P1 · 12.7 Liability allocation matrix
// ★ ⚡ M5,M13 P1 — "wrong dose / wrong dispense / cold-chain failure").
//
// CENSUS (live schema read FIRSTHAND via information_schema +
// pg_constraint, 2026-10-14 — never inferred from names):
//
//   §12 IS A DOCUMENTS SECTION. Every leaf names a commercial/legal
//   instrument — an addendum, an agreement, a clause, a matrix — not a
//   workflow. Three distinct things must not be conflated:
//     (a) the SURFACES that present the instruments to the parties —
//         this lib + its routes;
//     (b) the CONTENT of the instruments — Sunny/client-authored legal
//         text. NEVER agent-written. It lives, when authored, in the
//         platform's Document Center (public.doc_articles, written only
//         from /admin/docs);
//     (c) ACCEPTANCE records (who agreed, when) — a store question,
//         answered below: the store does not exist.
//
//   THE DOCUMENTS LIVE IN THE DOCUMENT CENTER — and today there are
//   none. doc_articles (firsthand columns: tenant_id, section_id,
//   number, title, slug, audience_slug, content_type, status, body,
//   keywords, portal_link, sort, published_at) holds exactly 2 rows
//   platform-wide at census, both published, both audience 'buyer'
//   (contact-us, website-accessibility). The audience registry
//   (public.doc_audiences) DOES carry the telemedicine audiences for
//   the master tenant — 'vet' (Veterinarian) and 'pharmacy' (Pharmacy)
//   — so the linkage the tree's M5 contracts point at is real: a §12
//   instrument authored in the Document Center under the vet or
//   pharmacy audience is exactly what the reader below surfaces.
//   Until one is authored, the reader returns an honest empty list —
//   §5.3's Vet Care Referral Terms stand in the same state (never
//   authored; nothing fabricated here either).
//
//   NO ACCEPTANCE STORE EXISTS FOR TELEMEDICINE. The only acceptance
//   stores in the database (firsthand, all schemas) are
//   public.cms_policy_acceptances and public.seller_policy_acceptances
//   — CMS and seller domains. The admin data graph's H3 row names the
//   contract ("Acceptance — seller_policy_acceptances,
//   customer_consents — Seller + Customer + Employee + Telemed; each
//   sees own acceptances") and its telemed diagram names "Vet
//   acceptances", but no telemed/vet acceptance table was ever created
//   (customer_consents likewise does not exist — §10.3's census).
//   Acceptance TRACKING for §12 is therefore NOT built: it waits on
//   Sunny's schema call, and this lib does not invent the store.
//
//   §12.2's DATA HALF EXISTS — FOR THE PHARMACY ONLY.
//   clinical.pharmacy_profiles carries (firsthand) insurance_provider,
//   insurance_policy_number, insurance_expires_at — the fulfillment
//   partner's professional liability on file, riding the §1.7
//   credentialing packet. Before this lib those columns had ZERO code
//   readers anywhere. clinical.vet_profiles carries NO insurance columns
//   (firsthand: id, tenant_id, portal_user_id, license_number,
//   license_state, license_expires_at, specialty, clinic_name, status,
//   created_at, updated_at) — the vet side of §12.2 has no store, and
//   the standing read below says so in its shape rather than
//   fabricating a record.
//
//   §12.5 IS THE SINGLE PARTNER AGREEMENT. The 2026-10-14 rulings
//   addendum: "§1.7 pharmacy onboarding, §22.1 invite-a-pharmacy,
//   §12.5 pharmacy agreement → become a single partner agreement." The
//   pharmacy-audience arm of the reader below is that agreement's
//   surface; the pharmacy partner actor is prescriptions.ts's
//   resolvePharmacyActor (the single partner record).
//
//   §12.3 / §12.4 — MECHANISMS EXIST; THE TERMS ARE DOCUMENTS.
//   Termination's lifecycle hooks are the credentialing records
//   themselves (veterinarians.status CHECK firsthand: pending |
//   active | suspended | inactive; credential_status: PENDING |
//   VERIFIED | REJECTED) administered by the module-1 credentialing
//   desk — the termination TERMS are a §12 document. Dispute
//   resolution's mechanism is the platform support desk (the tree's
//   M13 arm — one desk for every user type, built by the support
//   program); commerce_disputes / seller_disputes (firsthand) are the
//   shop and seller domains' stores, and no telemed dispute store
//   exists. Neither leaf gets a second surface here.
//
//   §12.7's EVENT SIDE IS §11.3. The matrix allocates responsibility
//   for events — wrong dose / wrong dispense / cold-chain failure —
//   whose reporting store is telemed_incidents (built, §11). The
//   MATRIX itself is a legal document: content gated, reader below.
//
//   READS ARE NOT AUDITED. This lib performs no mutation; per
//   audit.ts's line, scoped self-reads and desk reads of this shape
//   are not disclosures and write no telemed_audit_log rows.
// ============================================================================

/** The Document Center audiences this portal's parties read under. */
export const TELEMED_AUDIENCES = ["vet", "pharmacy"] as const
export type TelemedAudience = (typeof TELEMED_AUDIENCES)[number]

export interface CommercialDocument {
  id: string
  number: string | null
  title: string
  slug: string
  audience: string
  contentType: string
  body: string | null
  portalLink: string | null
  publishedAt: string | null
}

function shapeDocument(r: any): CommercialDocument {
  return {
    id: r.id,
    number: r.number ?? null,
    title: r.title,
    slug: r.slug,
    audience: r.audience_slug,
    contentType: r.content_type,
    body: r.body ?? null,
    portalLink: r.portal_link ?? null,
    publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
  }
}

const DOC_COLS = `id, number, title, slug, audience_slug, content_type,
  body, portal_link, published_at`

/**
 * The published §12 instruments for one telemed audience, read from the
 * Document Center's own store — the same rows /admin/docs authors and
 * the Help Center publishes, filtered to this party's audience. Drafts
 * never surface. Honest empty list until an instrument is authored.
 */
export async function listCommercialDocuments(
  client: pg.Client,
  tenantId: string,
  audience: TelemedAudience,
): Promise<CommercialDocument[]> {
  const res = await client.query(
    `SELECT ${DOC_COLS} FROM public.doc_articles
      WHERE tenant_id = $1 AND audience_slug = $2 AND status = 'published'
      ORDER BY sort ASC, title ASC`,
    [tenantId, audience],
  )
  return res.rows.map(shapeDocument)
}

export interface LiabilityStanding {
  /** The store the standing was read from; null when none exists. */
  source: "pharmacy_profiles" | null
  /** Provider + policy number + expiry all present and unexpired. */
  onFile: boolean
  provider: string | null
  policyNumber: string | null
  expiresAt: string | null
  expired: boolean
}

/**
 * §12.2 — the fulfillment partner's professional liability standing,
 * read from the partner's own pharmacy_profiles record (the §1.7
 * packet's insurance fields; this store's first reader). Derived
 * exactly as prescriptions.ts derives DEA standing: recorded facts
 * only, expiry computed against today, nothing asserted beyond them.
 */
export async function getPharmacyLiabilityStanding(
  client: pg.Client,
  tenantId: string,
  partner: PharmacyPartner,
): Promise<LiabilityStanding> {
  const res = await client.query(
    `SELECT insurance_provider, insurance_policy_number, insurance_expires_at
       FROM clinical.pharmacy_profiles
      WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
    [tenantId, partner.id],
  )
  const r = res.rows[0]
  if (!r) {
    return {
      source: null,
      onFile: false,
      provider: null,
      policyNumber: null,
      expiresAt: null,
      expired: false,
    }
  }
  const provider = r.insurance_provider ? String(r.insurance_provider) : null
  const policyNumber = r.insurance_policy_number
    ? String(r.insurance_policy_number)
    : null
  const expiresAt = r.insurance_expires_at
    ? new Date(r.insurance_expires_at).toISOString().slice(0, 10)
    : null
  const expired = r.insurance_expires_at
    ? new Date(r.insurance_expires_at).getTime() < Date.now()
    : false
  return {
    source: "pharmacy_profiles",
    onFile: Boolean(provider && policyNumber && expiresAt) && !expired,
    provider,
    policyNumber,
    expiresAt,
    expired,
  }
}

/**
 * §12.2 — the tenant's fulfillment partner standing for the admin
 * oversight read: the same single-partner record
 * (prescriptions.ts's getFulfillmentPartner selection — earliest
 * pharmacy_profiles row), read in the caller's resolved tenant.
 * Null when the tenant has no partner record.
 */
export async function getTenantPartnerLiability(
  client: pg.Client,
  tenantId: string,
): Promise<{ pharmacyName: string; liability: LiabilityStanding } | null> {
  const res = await client.query(
    `SELECT id, pharmacy_name FROM clinical.pharmacy_profiles
      WHERE tenant_id = $1 ORDER BY created_at ASC LIMIT 1`,
    [tenantId],
  )
  const r = res.rows[0]
  if (!r) return null
  const liability = await getPharmacyLiabilityStanding(client, tenantId, {
    id: r.id,
  } as PharmacyPartner)
  return { pharmacyName: r.pharmacy_name || "Fulfillment partner", liability }
}

/**
 * §12.2 — the vet side has NO liability store: vet_profiles carries no
 * insurance columns (firsthand census in this file's header). The
 * standing is returned in the same shape with source null so a caller
 * renders "not recorded" — never a fabricated policy.
 */
export function vetLiabilityStanding(): LiabilityStanding {
  return {
    source: null,
    onFile: false,
    provider: null,
    policyNumber: null,
    expiresAt: null,
    expired: false,
  }
}
