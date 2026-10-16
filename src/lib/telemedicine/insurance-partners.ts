import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import { CareStoreMissingError } from "@/lib/telemedicine/care-stores"

// ============================================================================
// Telemedicine §7.2 — insurance partners (clinical.insurance_partners,
// migration 20261085). The claims machinery (§7.1) always existed; the
// insurers themselves had no store. This is a plain reference store:
// the admin desk records real partners (name, status, contacts, claims
// portal) and the care team reads the active list. Nothing here
// invents a partner — the store ships empty. Fail-soft on 42P01 via
// CareStoreMissingError, like the other late clinical stores.
// ============================================================================

export interface InsurancePartner {
  id: string
  name: string
  status: "active" | "inactive"
  contactName: string | null
  contactEmail: string | null
  contactPhone: string | null
  website: string | null
  claimsPortalUrl: string | null
  notes: string | null
  createdAt: string
}

function row(r: any): InsurancePartner {
  return {
    id: r.id,
    name: r.name,
    status: r.status === "inactive" ? "inactive" : "active",
    contactName: r.contact_name ?? null,
    contactEmail: r.contact_email ?? null,
    contactPhone: r.contact_phone ?? null,
    website: r.website ?? null,
    claimsPortalUrl: r.claims_portal_url ?? null,
    notes: r.notes ?? null,
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  }
}

function rethrow(err: unknown): never {
  if ((err as { code?: string } | null)?.code === "42P01") {
    throw new CareStoreMissingError("insurance_partners")
  }
  throw err
}

export async function listInsurancePartners(
  client: pg.Client,
  opts: { activeOnly?: boolean } = {},
): Promise<InsurancePartner[]> {
  try {
    const res = await client.query(
      `SELECT id, name, status, contact_name, contact_email, contact_phone,
              website, claims_portal_url, notes, created_at
         FROM clinical.insurance_partners
        WHERE tenant_id = $1 ${opts.activeOnly ? "AND status = 'active'" : ""}
        ORDER BY (status = 'active') DESC, name ASC
        LIMIT 200`,
      [MASTER_TENANT()],
    )
    return res.rows.map(row)
  } catch (err) {
    rethrow(err)
  }
}

export interface InsurancePartnerInput {
  name: string
  contactName?: string | null
  contactEmail?: string | null
  contactPhone?: string | null
  website?: string | null
  claimsPortalUrl?: string | null
  notes?: string | null
}

export async function createInsurancePartner(
  client: pg.Client,
  input: InsurancePartnerInput,
): Promise<InsurancePartner> {
  try {
    const res = await client.query(
      `INSERT INTO clinical.insurance_partners
         (tenant_id, name, contact_name, contact_email, contact_phone,
          website, claims_portal_url, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [
        MASTER_TENANT(),
        input.name,
        input.contactName ?? null,
        input.contactEmail ?? null,
        input.contactPhone ?? null,
        input.website ?? null,
        input.claimsPortalUrl ?? null,
        input.notes ?? null,
      ],
    )
    const all = await listInsurancePartners(client)
    const created = all.find((p) => p.id === res.rows[0].id)
    if (!created) throw new Error("partner insert returned no row")
    return created
  } catch (err) {
    rethrow(err)
  }
}

export async function updateInsurancePartner(
  client: pg.Client,
  partnerId: string,
  patch: Partial<InsurancePartnerInput> & { status?: "active" | "inactive" },
): Promise<InsurancePartner | null> {
  const sets: string[] = []
  const values: unknown[] = [MASTER_TENANT(), partnerId]
  const add = (col: string, val: unknown) => {
    values.push(val)
    sets.push(`${col} = $${values.length}`)
  }
  if (patch.name !== undefined) add("name", patch.name)
  if (patch.contactName !== undefined) add("contact_name", patch.contactName)
  if (patch.contactEmail !== undefined) add("contact_email", patch.contactEmail)
  if (patch.contactPhone !== undefined) add("contact_phone", patch.contactPhone)
  if (patch.website !== undefined) add("website", patch.website)
  if (patch.claimsPortalUrl !== undefined) add("claims_portal_url", patch.claimsPortalUrl)
  if (patch.notes !== undefined) add("notes", patch.notes)
  if (patch.status !== undefined) add("status", patch.status)
  if (sets.length === 0) return null
  try {
    const res = await client.query(
      `UPDATE clinical.insurance_partners SET ${sets.join(", ")}, updated_at = now()
        WHERE tenant_id = $1 AND id = $2::uuid
        RETURNING id`,
      values,
    )
    if (res.rowCount === 0) return null
    const all = await listInsurancePartners(client)
    return all.find((p) => p.id === partnerId) ?? null
  } catch (err) {
    rethrow(err)
  }
}
