import { NextRequest, NextResponse } from "next/server"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { sessionUserFromRequest } from "../../_lib"
import {
  completeSelfServeSeller,
  createSellerPayoutLink,
  getOnboardingCase,
  getSelfServeProfileByUser,
  listSellerCategoryChoices,
  syncSellerConnect,
  type SelfServeSellerInput,
} from "@/lib/onboarding/self-serve-seller"

// /api/onboarding/self-serve/seller — the self-serve seller door's API
// (owner ruling 2026-10-22). The typed door (/onboarding?type=…) creates
// the case bound to the signed-in person, exactly as before; this route
// serves the self-serve flow on that case:
//
//   GET  ?caseId=…        flow state: the case, whether completion
//                         already ran (and its outcome), the category
//                         choices, and live payout state.
//   POST { caseId, … }    completion — provisions the seller with NO
//                         admin action (sellers row + slug, portal
//                         assignment, capabilities, Stripe Connect
//                         account, identity grant, desk ticket).
//   POST { action: "payout_link", caseId }
//                         a fresh Stripe hosted-onboarding link for
//                         the completed seller's payout account.
//
// Ownership is enforced here, never trusted from the client: the case's
// user_id must equal the session's user.

export const dynamic = "force-dynamic"

const SELLER_TYPES = new Set(["individual_seller", "business_seller"])

async function ownCase(req: NextRequest, caseId: string) {
  const session = sessionUserFromRequest(req)
  if (!session) return { error: "Sign in first — your application starts once you're signed in.", status: 401 as const }
  if (!caseId) return { error: "Missing case", status: 400 as const }
  const kase = await getOnboardingCase(caseId)
  if (!kase) return { error: "Application not found", status: 404 as const }
  if (String(kase.user_id) !== session.id) {
    return { error: "This application belongs to a different account.", status: 403 as const }
  }
  if (!SELLER_TYPES.has(String(kase.type))) {
    return { error: "This application isn't a seller application.", status: 400 as const }
  }
  return { session, kase }
}

export async function GET(req: NextRequest) {
  const caseId = req.nextUrl.searchParams.get("caseId") || ""
  const gate = await ownCase(req, caseId)
  if ("error" in gate) return NextResponse.json({ error: gate.error }, { status: gate.status })
  const { session, kase } = gate
  const tenant = TENANT_ID()

  const profile = await getSelfServeProfileByUser(session.id)
  const mine = profile && String(profile.case_id || "") === caseId ? profile : null
  let payout: unknown = null
  if (mine?.seller_id) {
    payout = await syncSellerConnect(String(mine.seller_id)).catch(() => null)
  }
  const categories = await listSellerCategoryChoices(tenant)
  return NextResponse.json({
    ok: true,
    case: { id: kase.id, type: kase.type, email: session.email, name: session.name },
    categories,
    completed: mine
      ? {
          sellerId: String(mine.seller_id),
          slug: mine.seller_slug,
          ticketRef: mine.completion_ticket_ref,
          stripeAccountId: mine.stripe_account_id,
          taxFormStatus: mine.tax_form_status,
        }
      : null,
    payout,
  })
}

function str(v: unknown, max = 200): string {
  return typeof v === "string" ? v.trim().slice(0, max) : ""
}
function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null)
  if (!b) return NextResponse.json({ error: "Invalid request" }, { status: 400 })
  const caseId = str(b.caseId, 60)
  const gate = await ownCase(req, caseId)
  if ("error" in gate) return NextResponse.json({ error: gate.error }, { status: gate.status })
  const { session, kase } = gate
  const applicantType = String(kase.type) as "individual_seller" | "business_seller"

  // ---- payout link (post-completion) --------------------------------
  if (b.action === "payout_link") {
    const profile = await getSelfServeProfileByUser(session.id)
    if (!profile?.seller_id) {
      return NextResponse.json({ error: "Complete your seller setup first." }, { status: 400 })
    }
    const link = await createSellerPayoutLink(String(profile.seller_id), req.nextUrl.origin)
    if ("error" in link) return NextResponse.json({ error: link.error }, { status: 502 })
    return NextResponse.json({ ok: true, url: link.url })
  }

  // ---- completion ----------------------------------------------------
  const legalName = str(b.legalName, 160)
  const govIdType = str(b.govIdType, 40)
  const govIdLast4 = str(b.govIdLast4, 8)
  const taxIdType = str(b.taxIdType, 10)
  const taxIdLast4 = str(b.taxIdLast4, 8)
  if (!legalName) return NextResponse.json({ error: "Enter your legal name." }, { status: 400 })
  if (!govIdType || govIdLast4.replace(/\D/g, "").length < 4) {
    return NextResponse.json({ error: "Enter your government ID type and its last 4 digits." }, { status: 400 })
  }
  if (!["ssn", "itin", "ein"].includes(taxIdType) || taxIdLast4.replace(/\D/g, "").length < 4) {
    return NextResponse.json({ error: "Enter your Tax ID type and its last 4 digits." }, { status: 400 })
  }
  if (applicantType === "business_seller" && taxIdType !== "ein") {
    return NextResponse.json({ error: "A business sells under its EIN — enter the business EIN." }, { status: 400 })
  }
  if (applicantType === "individual_seller" && taxIdType === "ein") {
    return NextResponse.json(
      { error: "Individuals sell under their SSN or ITIN — enter one of those." },
      { status: 400 },
    )
  }

  const owners = (Array.isArray(b.owners) ? b.owners : [])
    .map((o: any) => ({
      name: str(o?.name, 160),
      ownershipPct: num(o?.ownershipPct) ?? 0,
      taxIdLast4: str(o?.taxIdLast4, 8) || null,
    }))
    .filter((o: any) => o.name)
  if (applicantType === "business_seller") {
    const disclosed = owners.filter((o: any) => o.ownershipPct >= 25)
    if (disclosed.length === 0) {
      return NextResponse.json(
        { error: "List every owner with 25% or more of the business (name and ownership %). TikTok and Stripe both require it." },
        { status: 400 },
      )
    }
  }

  const categories = (Array.isArray(b.categories) ? b.categories : [])
    .map((c: any) => ({ id: str(c?.id, 60), name: str(c?.name, 120) }))
    .filter((c: any) => c.name)
  if (categories.length === 0) {
    return NextResponse.json({ error: "Pick at least one category you'll sell in." }, { status: 400 })
  }

  const addr = (raw: any) => ({
    name: str(raw?.name, 160),
    contact: str(raw?.contact, 160),
    phone: str(raw?.phone, 40),
    line1: str(raw?.line1, 200),
    line2: str(raw?.line2, 200) || null,
    city: str(raw?.city, 120),
    state: str(raw?.state, 60),
    postalCode: str(raw?.postalCode, 20),
  })
  const warehouse = addr(b.warehouse)
  const returnAddress = b.returnSameAsWarehouse ? warehouse : addr(b.returnAddress)
  for (const [label, a] of [["warehouse", warehouse], ["return address", returnAddress]] as const) {
    if (!a.line1 || !a.city || !a.state || !a.postalCode) {
      return NextResponse.json({ error: `Complete the ${label} address (street, city, state, ZIP).` }, { status: 400 })
    }
  }

  const flatFee = num(b.shippingTemplate?.flatFeeDollars)
  const handlingDays = num(b.shippingTemplate?.handlingDays)
  if (flatFee === null || flatFee < 0 || handlingDays === null || handlingDays < 0) {
    return NextResponse.json(
      { error: "Set your shipping-fee template — a flat shipping fee and your handling time. It's required before your first listing." },
      { status: 400 },
    )
  }

  const input: SelfServeSellerInput = {
    legalName,
    displayName: str(b.displayName, 160) || null,
    phone: str(b.phone, 40) || null,
    govIdType,
    govIdLast4,
    taxIdType: taxIdType as SelfServeSellerInput["taxIdType"],
    taxIdLast4,
    owners,
    categories,
    warehouse,
    returnAddress,
    shippingTemplate: {
      flatFeeDollars: flatFee,
      freeOverDollars: num(b.shippingTemplate?.freeOverDollars),
      handlingDays: Math.round(handlingDays),
    },
  }

  try {
    const result = await completeSelfServeSeller({
      caseId,
      userId: session.id,
      email: session.email,
      applicantType,
      input,
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (e) {
    console.error("[self-serve/seller POST]", e)
    return NextResponse.json(
      { error: "We couldn't finish your setup. Your answers are saved on this application — try again in a moment." },
      { status: 500 },
    )
  }
}
