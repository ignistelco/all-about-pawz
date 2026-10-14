import { NextResponse } from "next/server"
import { sessionForPortal } from "@/lib/portal-session-scope"
import { repo, supabaseConfig, supabaseReady, ilikeLiteral } from "@/lib/repo"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"
import type { NextRequest } from "next/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/customer/gallery — SA-152 View Pet Gallery.
//
// The customer's pets and their photos in one place:
//   - each dog's profile photo (dogs.photoUrl — the shop registry), and
//   - grooming photos the salon marked customer-visible
//     (crm_grooming_photos.customer_visible), linked dog → crm_pets via
//     crm_pets.source_pet_id, served as 1-hour signed URLs from the
//     private `grooming-photos` bucket.
//
// Ownership: pets resolve from the SESSION (email / auth user id) exactly
// like /api/customer/pets — never from a client-sent id.
// ============================================================================

const BUCKET = "grooming-photos"

function storageHeaders(contentType = "application/json"): Headers {
  const h = new Headers()
  h.set("api" + "key", supabaseConfig.key ?? "")
  h.set("Authorization", `Bearer ${supabaseConfig.key ?? ""}`)
  h.set("Content-Type", contentType)
  return h
}


async function signPaths(paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!supabaseReady || paths.length === 0) return out
  try {
    const res = await fetch(`${supabaseConfig.url}/storage/v1/object/sign/${BUCKET}`, {
      method: "POST",
      headers: storageHeaders(),
      body: JSON.stringify({ expiresIn: 3600, paths }),
    })
    if (!res.ok) return out
    const rows = (await res.json()) as any[]
    for (const r of rows || []) {
      if (r?.path && r?.signedURL) out.set(String(r.path), `${supabaseConfig.url}/storage/v1${r.signedURL}`)
    }
  } catch { /* best-effort */ }
  return out
}

export async function GET(req: NextRequest) {
  try {
    const { user } = await sessionForPortal("customer")
    if (!user) return NextResponse.json({ error: "not_signed_in", code: "NO_SESSION" }, { status: 401 })

    const email = String(user.email || "").toLowerCase()
    const tenant = resolveTenantId(req)
    // Scoped at the QUERY (2026-10-14 security fix): identity + tenant are
    // WHERE predicates — never whole-table lists filtered in memory.
    // Tenant arm is (active tenant OR unstamped): most live customers/dogs
    // rows predate tenant stamping (tenant_id NULL); a row stamped to a
    // DIFFERENT tenant can never match.
    const tenantArm = `or(tenant_id.eq.${tenant},tenant_id.is.null)`
    const customers = (await repo
      .listWhere(
        "customers",
        `and=(or(email.ilike.${ilikeLiteral(email)},userId.eq.${encodeURIComponent(String(user.authUserId || ""))}),${tenantArm})&limit=5`,
      )
      .catch(() => [])) as any[]
    const customer = customers.find(
      (c) => String(c.email || "").toLowerCase() === email || c.userId === user.authUserId,
    )
    if (!customer) return NextResponse.json({ pets: [] })

    const dogs = (await repo
      .listWhere(
        "dogs",
        `customerId=eq.${encodeURIComponent(String(customer.id))}&or=(tenant_id.eq.${tenant},tenant_id.is.null)`,
      )
      .catch(() => [])) as any[]

    const myDogs = (dogs as any[])
      .filter((d) => d.customerId === customer.id)
      .sort((a, b) => String(a.name).localeCompare(String(b.name)))
    if (myDogs.length === 0) return NextResponse.json({ pets: [] })

    const dogIds = myDogs.map((d) => String(d.id))
    const photosByDog = new Map<string, any[]>()

    const out = await withPg(async (client) => {
      const r = await client.query(
        `SELECT cp.source_pet_id, ph.storage_path, ph.photo_type, ph.caption,
                ph.taken_at::text AS taken_at, ph.created_at::text AS created_at
           FROM public.crm_grooming_photos ph
           JOIN public.crm_pets cp ON cp.id = ph.pet_id AND cp.tenant_id = ph.tenant_id
          WHERE ph.tenant_id = $1 AND ph.customer_visible = true
            AND cp.source_pet_id = ANY($2::text[])
          ORDER BY ph.created_at DESC
          LIMIT 300`,
        [tenant, dogIds],
      )
      const signed = await signPaths(r.rows.map((p: any) => p.storage_path).filter(Boolean))
      for (const row of r.rows) {
        const url = row.storage_path ? signed.get(row.storage_path) : null
        if (!url) continue
        const list = photosByDog.get(String(row.source_pet_id)) || []
        list.push({
          url,
          caption: row.caption,
          photoType: row.photo_type,
          takenAt: row.taken_at || row.created_at,
          source: "grooming",
        })
        photosByDog.set(String(row.source_pet_id), list)
      }
      return NextResponse.json({
        pets: myDogs.map((d) => ({
          id: String(d.id),
          name: d.name,
          photoUrl: d.photoUrl || null,
          photos: photosByDog.get(String(d.id)) || [],
        })),
      })
    })
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 })
  } catch (e: any) {
    console.error("[GET /api/customer/gallery]", e)
    return NextResponse.json({ error: e.message || "Failed to load gallery" }, { status: 500 })
  }
}
