import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { SESSION_COOKIE_NAME, verifySessionToken, sessionFromPayload } from "@/lib/pawz-auth"
import { getCustomerByEmail } from "@/lib/enterprise/customer"
import {
  PAWZSLY_CAPABILITIES,
  getGovernorState,
  setCapability,
} from "@/lib/pawzly/governor"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/customer/pawzly/preferences — the customer's Pawzsly Manage governor.
//
//   GET → the capability list + the customer's allow/prevent state
//         (stored rows in public.pawzly_ai_preferences merged over the
//         default-on doctrine: Pawzsly may help unless prevented here).
//   PUT → set ONE capability: { capability, allowed }.
//
// Auth: pawz_session cookie → account (the /api/customer/* pattern). The
// governor is keyed by the account's auth user id + the customer's tenant.
// Errors are plain JSON — never a raw error or stack.
// ============================================================================

async function sessionUser() {
  const cookieStore = await cookies()
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value)
  if (payload) return sessionFromPayload(payload)
  return null
}

const KNOWN_KEYS = new Set(PAWZSLY_CAPABILITIES.map((c) => c.key))

export async function GET() {
  try {
    const user = await sessionUser()
    if (!user?.email) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
    const crm = await getCustomerByEmail(user.email)
    if (!crm) return NextResponse.json({ error: "No customer profile found for this account." }, { status: 404 })

    const preferences = await getGovernorState(user.authUserId, crm.tenantId)
    return NextResponse.json({ capabilities: PAWZSLY_CAPABILITIES, preferences })
  } catch {
    return NextResponse.json({ error: "Could not load your Pawzsly settings." }, { status: 500 })
  }
}

export async function PUT(req: NextRequest) {
  try {
    const user = await sessionUser()
    if (!user?.email) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
    const crm = await getCustomerByEmail(user.email)
    if (!crm) return NextResponse.json({ error: "No customer profile found for this account." }, { status: 404 })

    const body = (await req.json().catch(() => null)) as
      | { capability?: unknown; allowed?: unknown }
      | null
    const capability = typeof body?.capability === "string" ? body.capability : ""
    if (!KNOWN_KEYS.has(capability)) {
      return NextResponse.json({ error: "That Pawzsly setting isn't available." }, { status: 400 })
    }
    if (typeof body?.allowed !== "boolean") {
      return NextResponse.json({ error: "Choose allow or prevent for this setting." }, { status: 400 })
    }

    await setCapability(user.authUserId, crm.tenantId, capability, body.allowed)
    const preferences = await getGovernorState(user.authUserId, crm.tenantId)
    return NextResponse.json({ capabilities: PAWZSLY_CAPABILITIES, preferences })
  } catch {
    return NextResponse.json({ error: "Could not save your Pawzsly setting. Please try again." }, { status: 500 })
  }
}
