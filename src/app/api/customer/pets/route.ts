import { NextRequest, NextResponse } from "next/server"
import { repo, ilikeLiteral } from "@/lib/repo"
import { resolveTenantId } from "@/lib/admin-api"
import { sessionForSiteFlow } from "@/lib/portal-session-scope"
import { sizeTierFromWeight } from "@/lib/booking/pricing"
import { getBreedRecordById } from "@/lib/pets/breeds"

// ============================================================================
// /api/customer/pets — the customer's own pet registry (the CRM's dogs table).
//
//   GET    → their dogs (the salon's records for their family)
//   POST   → add a pet (name, breed, birthday, weight in pounds)
//   PATCH  → edit a pet (the full pet form — spec §8.3)
//   DELETE → remove a pet (spec §8.3 Remove)
//
// Session-scoped to the signed-in email/userId — the caller can only touch
// the dogs of their OWN customer record. Door-free (site-flow session): the
// booking wizard's Pet step reads and saves pets mid-flow, before checkout,
// and a public flow must never bounce a signed-in identity. Every write is
// the same `dogs` table the groomers and the admin CRM read — one registry,
// no copies, so an edit here shows up everywhere.
// ============================================================================

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status })
  res.headers.set("Cache-Control", "no-store, max-age=0")
  return res
}

// Scoped at the QUERY (2026-10-14 security fix): the session's identity
// AND the active tenant are WHERE predicates — never a whole-table list
// filtered in memory. The tenant arm is (active tenant OR unstamped):
// most live customers/dogs rows predate tenant stamping (tenant_id NULL),
// so a strict eq would hide the customer's own records; a row stamped to
// a DIFFERENT tenant can never match.
async function resolveCustomer(user: any, tenant: string) {
  const email = String(user.email || "").toLowerCase()
  const customers = (await repo
    .listWhere(
      "customers",
      `and=(or(email.ilike.${ilikeLiteral(email)},userId.eq.${encodeURIComponent(String(user.authUserId || ""))}),or(tenant_id.eq.${tenant},tenant_id.is.null))&limit=5`,
    )
    .catch(() => [])) as any[]
  const scoped = customers.find(
    (c) => String(c.email || "").toLowerCase() === email || c.userId === user.authUserId,
  )
  if (scoped) return scoped
  // Identity is the email — it is UNIQUE across the platform
  // (customers_email_key). If the scoped lookup came back empty (its
  // error is swallowed above by design, a tenant stamp predates the
  // scoping, the session carries a switched tenant), an account with
  // this session's own email is still the account: the pet JOINS it.
  // Falling through to "create a new customer" here is how a signed-in
  // owner adding a dog got a duplicate-key 409 — the account existed
  // the whole time. The fallback can only match the row whose email
  // equals the verified session email, so it opens nothing to anyone
  // else's records.
  if (!email) return undefined
  const byEmail = (await repo
    .listWhere("customers", `email.ilike.${ilikeLiteral(email)}&limit=5`)
    .catch(() => [])) as any[]
  return byEmail.find((c) => String(c.email || "").toLowerCase() === email)
}

function humanError(err: any, fallback: string): string {
  const msg = String(err?.message || "")
  // Raw store errors (PostgREST bodies, constraint names, SQL states)
  // never reach the customer. The detail stays in the server log; the
  // answer on screen is a sentence a person can act on.
  if (/supabase|constraint|duplicate key|23505|postgrest/i.test(msg)) return fallback
  return msg || fallback
}

/**
 * An honest HTTP status for a store failure — not a blanket 500. A
 * duplicate is a conflict (409); a value the store rejects outright is
 * a bad request (400); only a genuine store failure is a 500. The
 * message is always a plain sentence (humanError discipline).
 */
function storeError(err: any, fallback: string): { status: number; error: string } {
  const code = String(err?.code || "")
  const msg = String(err?.message || "")
  if (code === "23505" || /duplicate key|unique constraint/i.test(msg)) {
    return { status: 409, error: "That's already saved — no need to add it twice." }
  }
  if (
    ["23503", "23502", "23514", "22P02"].includes(code) ||
    /violates .* constraint|invalid input syntax/i.test(msg)
  ) {
    return { status: 400, error: "Some of those details couldn't be accepted — check them and try again." }
  }
  return { status: 500, error: humanError(err, fallback) }
}

function dogsQuery(customerId: string, tenant: string): string {
  return `customerId=eq.${encodeURIComponent(String(customerId))}&or=(tenant_id.eq.${tenant},tenant_id.is.null)`
}

// Breed references resolve against the catalogue (lib/pets/breeds):
// a breedId that names a real catalogue breed (public.breeds, or the
// legacy dog_breeds it superseded) is stored with the catalogue's own
// name — the record's truth, not client-typed text — so the pet's breed
// record follows it into every care context. An id that resolves
// nowhere is not persisted as a dangling reference: the pet keeps the
// typed breed name with no id (the free-text path, e.g. a rescue mix).
async function resolveBreedForWrite(
  breedId: string | null,
  breedName: string,
): Promise<{ breedId: string | null; breedName: string }> {
  if (!breedId) return { breedId: null, breedName }
  const rec = await getBreedRecordById(breedId).catch(() => null)
  if (!rec) return { breedId: null, breedName }
  return { breedId: rec.id, breedName: rec.name }
}

function petShape(d: any) {
  const rawVax = d.vaccinationPhotoUrls
  const vaxArr = Array.isArray(rawVax)
    ? rawVax
    : (() => { try { const v = JSON.parse(String(rawVax)); return Array.isArray(v) ? v : [] } catch { return [] } })()
  return {
    id: d.id,
    name: d.name,
    breed: d.breedName || d.breed || null,
    breedId: d.breedId || null,
    birthDate: d.birthDate || null,
    weightLbs: d.weightLbs || null,
    size: d.size || null,
    photoUrl: d.photoUrl || null,
    vaccinationNotes: d.vaccinationNotes || null,
    vaccinationPhotoUrls: vaxArr.filter((u: unknown) => typeof u === "string"),
    createdAt: d.createdAt,
  }
}

export async function GET(req: NextRequest) {
  try {
    const { user } = await sessionForSiteFlow()
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401)

    const tenant = resolveTenantId(req)
    const customer = await resolveCustomer(user, tenant)
    if (!customer) return noStore({ pets: [] })

    const dogs = (await repo.listWhere("dogs", dogsQuery(customer.id, tenant)).catch(() => [])) as any[]
    const pets = dogs
      .filter((d) => d.customerId === customer.id)
      .map(petShape)
      .sort((a, b) => String(a.name).localeCompare(String(b.name)))
    return noStore({ pets })
  } catch (err: any) {
    console.error("[GET /api/customer/pets]", err)
    const s = storeError(err, "Failed to load pets")
    return NextResponse.json({ error: s.error }, { status: s.status })
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await sessionForSiteFlow()
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401)
    const email = String(user.email || "").toLowerCase()
    const body = await req.json()

    const name = String(body.name || "").trim()
    const typedBreedName = String(body.breedName || "").trim()
    const birthDate = body.birthDate ? String(body.birthDate) : null
    const weight = parseFloat(String(body.weightLbs || ""))

    if (!name) return NextResponse.json({ error: "Pet name is required." }, { status: 400 })
    if (!typedBreedName) return NextResponse.json({ error: "Breed is required." }, { status: 400 })
    if (!Number.isFinite(weight) || weight <= 0 || weight > 300) {
      return NextResponse.json({ error: "Enter a weight in pounds." }, { status: 400 })
    }
    const { breedId, breedName } = await resolveBreedForWrite(
      body.breedId ? String(body.breedId) : null,
      typedBreedName,
    )

    // Find-or-create the customer row: the Pet step may save a pet BEFORE the
    // first checkout creates the record — the registry must never dead-end.
    let customer = await resolveCustomer(user, resolveTenantId(req))
    if (!customer) {
      const ownerName = String(user.name || email.split("@")[0])
      try {
        customer = await repo.create("customers", {
          firstName: ownerName.split(" ")[0] || "",
          lastName: ownerName.split(" ").slice(1).join(" ") || "",
          email,
          customerStatus: "PENDING",
          userId: user.authUserId,
        })
      } catch (createErr) {
        // The account already exists (the email is unique) — a first
        // save raced this one, or the lookups above missed it. Join
        // the existing account instead of failing the pet save.
        customer = await resolveCustomer(user, resolveTenantId(req))
        if (!customer) throw createErr
      }
    }

    const dog = await repo.create("dogs", {
      customerId: customer.id,
      name,
      breedName,
      breedId,
      birthDate,
      weightLbs: String(weight),
      size: sizeTierFromWeight(weight),
    })

    return noStore({ ok: true, pet: petShape(dog) }, 201)
  } catch (err: any) {
    console.error("[POST /api/customer/pets]", err)
    const s = storeError(err, "We couldn't add your pet just now — please try again.")
    return NextResponse.json({ error: s.error }, { status: s.status })
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { user } = await sessionForSiteFlow()
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401)

    const body = await req.json()
    const petId = String(body.id || "")
    if (!petId) return NextResponse.json({ error: "Pet id is required." }, { status: 400 })

    const customer = await resolveCustomer(user, resolveTenantId(req))
    if (!customer) return NextResponse.json({ error: "Customer record not found." }, { status: 404 })

    // Ownership: the pet must belong to THIS customer — never trust a bare
    // id. Fetched by id-predicate query (not a whole-table list), then the
    // owner is verified on the single returned row.
    const dog = (await repo.get("dogs", petId).catch(() => null)) as any
    if (!dog || dog.customerId !== customer.id) {
      return NextResponse.json({ error: "Pet not found." }, { status: 404 })
    }

    const updates: Record<string, string> = {}
    if (body.name !== undefined) {
      const name = String(body.name || "").trim()
      if (!name) return NextResponse.json({ error: "Pet name is required." }, { status: 400 })
      updates.name = name
    }
    if (body.breedName !== undefined || body.breedId !== undefined) {
      // Name and reference move together: resolve the pair against the
      // catalogue so a picked breed stores the catalogue's name + id,
      // and a retyped name drops a stale reference.
      const nextName = body.breedName !== undefined ? String(body.breedName || "").trim() : String(dog.breedName || dog.breed || "")
      if (!nextName) return NextResponse.json({ error: "Breed is required." }, { status: 400 })
      // When the caller sends a NEW name without an id, the stored
      // reference is stale: keeping it would make resolveBreedForWrite
      // overwrite the new name with the old catalogue name. The stored
      // id only survives a name-only PATCH when the name is unchanged.
      const storedName = String(dog.breedName || dog.breed || "")
      const nextId = body.breedId !== undefined
        ? (body.breedId ? String(body.breedId) : null)
        : (nextName === storedName && dog.breedId ? String(dog.breedId) : null)
      const resolved = await resolveBreedForWrite(nextId, nextName)
      updates.breedName = resolved.breedName
      updates.breedId = resolved.breedId as any
    }
    if (body.birthDate !== undefined) updates.birthDate = body.birthDate ? String(body.birthDate) : null as any
    if (body.weightLbs !== undefined) {
      const weight = parseFloat(String(body.weightLbs || ""))
      if (!Number.isFinite(weight) || weight <= 0 || weight > 300) {
        return NextResponse.json({ error: "Enter a weight in pounds." }, { status: 400 })
      }
      updates.weightLbs = String(weight)
      updates.size = sizeTierFromWeight(weight)
    }
    if (body.vaccinationNotes !== undefined) {
      updates.vaccinationNotes = String(body.vaccinationNotes || "").trim() || null as any
    }

    const updated = await repo.update("dogs", petId, updates)
    return noStore({ ok: true, pet: petShape(updated || { ...dog, ...updates }) })
  } catch (err: any) {
    console.error("[PATCH /api/customer/pets]", err)
    const s = storeError(err, "We couldn't update your pet just now — please try again.")
    return NextResponse.json({ error: s.error }, { status: s.status })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { user } = await sessionForSiteFlow()
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401)

    const petId = new URL(req.url).searchParams.get("id") || ""
    if (!petId) return NextResponse.json({ error: "Pet id is required." }, { status: 400 })

    const customer = await resolveCustomer(user, resolveTenantId(req))
    if (!customer) return NextResponse.json({ error: "Customer record not found." }, { status: 404 })

    const dog = (await repo.get("dogs", petId).catch(() => null)) as any
    if (!dog || dog.customerId !== customer.id) {
      return NextResponse.json({ error: "Pet not found." }, { status: 404 })
    }

    await repo.remove("dogs", petId)
    return noStore({ ok: true })
  } catch (err: any) {
    console.error("[DELETE /api/customer/pets]", err)
    const s = storeError(err, "We couldn't remove your pet just now — please try again.")
    return NextResponse.json({ error: s.error }, { status: s.status })
  }
}
