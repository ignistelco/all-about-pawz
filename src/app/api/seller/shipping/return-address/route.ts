import { NextRequest, NextResponse } from "next/server"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { authedEmail, authedSeller } from "@/app/api/seller/returns/route"
import { getDefaultShipFrom, upsertDefaultShipFrom } from "@/lib/shipping/ship-from"
import { sellerSectionGuard } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic"

// GET/PUT /api/seller/shipping/return-address — the signed-in seller's OWN
// label return (ship-from) address. Labels for this seller's orders print
// this address as the sender; it is never the platform's or another
// seller's. The seller is resolved from the session server-side — a
// seller_id in the request body is never trusted.

async function resolveSeller(): Promise<{ tenant: string; sellerId: string } | { error: string; status: number }> {
  const email = await authedEmail()
  if (!email) return { error: "Not authenticated", status: 401 }
  const tenant = TENANT_ID()
  const sellerId = await withPg(async (c) => authedSeller(c, tenant, email))
  if (!sellerId) return { error: "Seller not found", status: 404 }
  return { tenant, sellerId }
}

export async function GET(_req: NextRequest) {
  const denied = await sellerSectionGuard("shipping");
  if (denied) return denied;
  try {
    const who = await resolveSeller()
    if ("error" in who) return NextResponse.json({ error: who.error }, { status: who.status })
    const address = await getDefaultShipFrom(who.tenant, who.sellerId)
    return NextResponse.json({ ok: true, address })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load return address" },
      { status: 500 }
    )
  }
}

export async function PUT(req: NextRequest) {
  const denied = await sellerSectionGuard("shipping");
  if (denied) return denied;
  try {
    const who = await resolveSeller()
    if ("error" in who) return NextResponse.json({ error: who.error }, { status: who.status })
    const body = (await req.json()) as Record<string, unknown>
    const str = (k: string) => (typeof body[k] === "string" ? (body[k] as string) : "")
    const saved = await upsertDefaultShipFrom(who.tenant, who.sellerId, {
      name: str("name"),
      street: str("street"),
      city: str("city"),
      state: str("state"),
      zip: str("zip"),
      phone: str("phone"),
    })
    return NextResponse.json({ ok: true, address: saved })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to save return address" },
      { status: 500 }
    )
  }
}
