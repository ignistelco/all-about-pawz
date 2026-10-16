import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { getStripe } from "@/lib/stripe"
import { rxSessionUser } from "@/lib/telemedicine/prescriptions"
import { resolveTelemedVet } from "@/lib/telemedicine/billing"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import {
  syncVetConnectStatus,
  VetConnectError,
} from "@/lib/telemedicine/connect"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/telemed/payout-setup/sync — refresh the signed-in vet's
// Connect state from Stripe (accounts.retrieve) and persist the flags
// to both recorded seats (telemedicine/connect.ts). The same sync runs
// on Stripe's account.updated webhook; this face exists so a vet
// returning from hosted onboarding sees their true state immediately
// instead of waiting on the webhook. Sync never creates an account.
// ============================================================================

export async function POST() {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
  }
  const stripe = getStripe()
  try {
    const out = await withPg(async (client) => {
      const vet = await resolveTelemedVet(client, user.authUserId)
      if (!vet) return { notVet: true as const }
      const connect = await syncVetConnectStatus(
        client,
        stripe,
        MASTER_TENANT(),
        vet.id,
      )
      return { connect }
    }).catch((e) => {
      if (e instanceof VetConnectError) throw e
      return null
    })
    if (!out) {
      return NextResponse.json(
        { ok: false, error: "db_unavailable" },
        { status: 503 },
      )
    }
    if ("notVet" in out) {
      return NextResponse.json(
        {
          ok: false,
          error: "not_a_vet",
          message: "Only veterinarians hold telemedicine payout setup.",
        },
        { status: 403 },
      )
    }
    return NextResponse.json({ ok: true, connect: out.connect })
  } catch (e) {
    if (e instanceof VetConnectError) {
      const status = e.code === "STRIPE_UNCONFIGURED" ? 503 : 502
      return NextResponse.json(
        { ok: false, error: e.code.toLowerCase(), message: e.message },
        { status },
      )
    }
    return NextResponse.json(
      { ok: false, error: "db_unavailable" },
      { status: 503 },
    )
  }
}
