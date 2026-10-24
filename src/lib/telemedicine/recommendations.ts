import "server-only"
import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import type { TelemedVetActor } from "@/lib/telemedicine/prescriptions"

// ============================================================================
// telemedicine/recommendations.ts — Telemedicine §22.3: vet-recommended
// OTC & diet products (clinical.vet_product_recommendations, migration
// 20261177).
//
// The older census found NO vet-keyed recommendation record anywhere:
// crm_product_recommendations is the grooming-CRM staff mechanism and
// cannot carry a §22 leaf. This store is the vet's own record: during
// or after a patient's care, the attending vet recommends a real
// sellable marketplace product (a commerce_catalog_items row) for a
// specific pet, with a note. The owner reads the same rows on their
// side ("Recommended by your vet") and buys through the ordinary shop
// PDP — the recommendation attaches to the catalog, never to a second
// cart. §8.5's product-orders face reads the resulting orders back off
// the commerce spine (product-orders.ts).
//
// WRITES are relationship-gated at the route (patients.ts
// getGatedPatient — the same §3.3 predicate as medications and
// allergies); the SQL here scopes by vet + pet as the second wall.
// The audit row is the route's (auditPatientRecordEdit, the §3.3
// write-side discipline medications and allergies follow).
// Product facts (name, brand, slug, price) are read live from the
// commerce tables at read time — the recommendation stores the item
// id and the note, never a copied price that could go stale.
// ============================================================================

export interface CatalogSearchHit {
  id: string
  name: string
  brand: string | null
  slug: string | null
  priceCents: number | null
}

const RETAIL_PRICE_JOIN = `LEFT JOIN public.commerce_prices cp
    ON cp.catalog_item_id = ci.id
   AND cp.price_list_id = (
     SELECT id FROM public.commerce_price_lists
      WHERE tenant_id = ci.tenant_id AND code = 'RETAIL' AND active = true
      LIMIT 1)
   AND (cp.valid_to IS NULL OR cp.valid_to >= now())`

/** The vet's product picker: sellable ecommerce items by name. */
export async function searchSellableCatalog(
  client: pg.Client,
  query: string,
): Promise<CatalogSearchHit[]> {
  const q = query.trim()
  if (q.length < 2) return []
  const res = await client.query(
    `SELECT ci.id, ci.name, ci.brand, ci.metadata->>'slug' AS slug,
            ROUND(cp.price * 100)::int AS price_cents
       FROM public.commerce_catalog_items ci
       ${RETAIL_PRICE_JOIN}
      WHERE ci.tenant_id = $1 AND ci.active = true AND ci.sellable = true
        AND ci.ecommerce_enabled = true AND ci.name ILIKE $2
      ORDER BY ci.name ASC LIMIT 20`,
    [MASTER_TENANT(), `%${q}%`],
  )
  return res.rows.map((r: any) => ({
    id: r.id,
    name: r.name,
    brand: r.brand ?? null,
    slug: r.slug ?? null,
    priceCents: r.price_cents == null ? null : Number(r.price_cents),
  }))
}

/** One sellable item by id — the create path's existence check. */
export async function getSellableCatalogItem(
  client: pg.Client,
  catalogItemId: string,
): Promise<CatalogSearchHit | null> {
  const res = await client.query(
    `SELECT ci.id, ci.name, ci.brand, ci.metadata->>'slug' AS slug,
            ROUND(cp.price * 100)::int AS price_cents
       FROM public.commerce_catalog_items ci
       ${RETAIL_PRICE_JOIN}
      WHERE ci.tenant_id = $1 AND ci.id = $2::uuid AND ci.active = true
        AND ci.sellable = true AND ci.ecommerce_enabled = true
      LIMIT 1`,
    [MASTER_TENANT(), catalogItemId],
  )
  const r = res.rows[0]
  if (!r) return null
  return {
    id: r.id,
    name: r.name,
    brand: r.brand ?? null,
    slug: r.slug ?? null,
    priceCents: r.price_cents == null ? null : Number(r.price_cents),
  }
}

export interface VetRecommendation {
  id: string
  petId: string
  petName: string | null
  vetId: string
  vetName: string | null
  catalogItemId: string
  productName: string
  brand: string | null
  slug: string | null
  priceCents: number | null
  note: string | null
  sessionId: string | null
  createdAt: string
}

function recommendationRow(r: any): VetRecommendation {
  return {
    id: r.id,
    petId: r.pet_id,
    petName: r.pet_name ?? null,
    vetId: r.vet_id,
    vetName: r.vet_name ?? null,
    catalogItemId: r.catalog_item_id,
    productName: r.product_name,
    brand: r.brand ?? null,
    slug: r.slug ?? null,
    priceCents: r.price_cents == null ? null : Number(r.price_cents),
    note: r.note ?? null,
    sessionId: r.session_id ?? null,
    createdAt:
      r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  }
}

const REC_COLS = `rec.id, rec.pet_id, p.name AS pet_name, rec.vet_id,
  v.display_name AS vet_name, rec.catalog_item_id,
  ci.name AS product_name, ci.brand, ci.metadata->>'slug' AS slug,
  ROUND(cp.price * 100)::int AS price_cents,
  rec.note, rec.session_id, rec.created_at`

const REC_FROM = `FROM clinical.vet_product_recommendations rec
  JOIN public.commerce_catalog_items ci
    ON ci.id = rec.catalog_item_id AND ci.tenant_id = rec.tenant_id
  ${RETAIL_PRICE_JOIN}
  LEFT JOIN public.crm_pets p ON p.id = rec.pet_id AND p.tenant_id = rec.tenant_id
  LEFT JOIN clinical.veterinarians v ON v.id = rec.vet_id AND v.tenant_id = rec.tenant_id`

/** Every active recommendation recorded for one pet, newest first.
 *  The caller enforces who may see the pet (relationship / ownership). */
export async function listRecommendationsForPet(
  client: pg.Client,
  petId: string,
): Promise<VetRecommendation[]> {
  const res = await client.query(
    `SELECT ${REC_COLS} ${REC_FROM}
      WHERE rec.tenant_id = $1 AND rec.pet_id = $2::uuid AND rec.is_active = true
      ORDER BY rec.created_at DESC LIMIT 200`,
    [MASTER_TENANT(), petId],
  )
  return res.rows.map(recommendationRow)
}

/** The owner's recommendations across all their pets, newest first. */
export async function listRecommendationsForOwner(
  client: pg.Client,
  crmCustomerId: string,
): Promise<VetRecommendation[]> {
  const res = await client.query(
    `SELECT ${REC_COLS} ${REC_FROM}
      WHERE rec.tenant_id = $1 AND rec.client_id = $2::uuid AND rec.is_active = true
      ORDER BY rec.created_at DESC LIMIT 200`,
    [MASTER_TENANT(), crmCustomerId],
  )
  return res.rows.map(recommendationRow)
}

export type CreateRecommendationResult =
  | { ok: true; recommendation: VetRecommendation }
  | { ok: false; error: "item_not_sellable" }

export async function createRecommendation(
  client: pg.Client,
  vet: TelemedVetActor,
  input: {
    petId: string
    clientId: string
    catalogItemId: string
    sessionId?: string | null
    note?: string | null
  },
): Promise<CreateRecommendationResult> {
  const item = await getSellableCatalogItem(client, input.catalogItemId)
  if (!item) return { ok: false, error: "item_not_sellable" }
  const res = await client.query(
    `INSERT INTO clinical.vet_product_recommendations
       (tenant_id, vet_id, pet_id, client_id, catalog_item_id, session_id, note)
     VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7)
     RETURNING id`,
    [
      MASTER_TENANT(),
      vet.id,
      input.petId,
      input.clientId,
      input.catalogItemId,
      input.sessionId ?? null,
      input.note ?? null,
    ],
  )
  const list = await listRecommendationsForPet(client, input.petId)
  const created = list.find((r) => r.id === res.rows[0].id)
  if (!created) throw new Error("recommendation insert returned no row")
  return { ok: true, recommendation: created }
}

export async function removeRecommendation(
  client: pg.Client,
  vet: TelemedVetActor,
  petId: string,
  recommendationId: string,
): Promise<boolean> {
  const res = await client.query(
    `UPDATE clinical.vet_product_recommendations
        SET is_active = false, updated_at = now()
      WHERE tenant_id = $1 AND vet_id = $2::uuid AND pet_id = $3::uuid
        AND id = $4::uuid AND is_active = true
      RETURNING id`,
    [MASTER_TENANT(), vet.id, petId, recommendationId],
  )
  return Boolean(res.rows[0])
}
