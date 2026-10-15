import { NextRequest, NextResponse } from "next/server"
import { sessionForSiteFlow } from "@/lib/portal-session-scope"
import { searchAlgoliaProducts } from "@/lib/algolia"
import { getCatalogStockByIds } from "@/lib/enterprise/catalog"
import { petContext } from "@/app/api/pawzly/chat/route"

// POST /api/pawzly/recommendations
//   Proactive product picks for the moment the chat drawer opens — the chat
//   should recommend products on open, not wait for the first question.
//   Personalizes on the signed-in customer's pets (registrations + bookings);
//   guests get popular picks. Never throws: an empty list is a valid answer.

export const dynamic = "force-dynamic"

export async function POST(req: NextRequest) {
  try {
    let body: any = {}
    try {
      body = await req.json()
    } catch { /* no body = guest, no pet */ }

    const { user } = await sessionForSiteFlow().catch(() => ({ user: null as any }))

    // Pet names for personalization — prefer the frontend's active pet,
    // fall back to the database (dogs + bookings) for signed-in users.
    let petNames: string[] = []
    const activePet = body?.activePet
    if (activePet?.name) {
      petNames = [String(activePet.name)]
    } else if (user) {
      const ctx = await petContext(user)
      petNames = ctx
        .split(";")
        .map((s) => s.split("(")[0].trim())
        .filter(Boolean)
        .slice(0, 2)
    }

    const query = petNames.length ? "dog treats toys" : "dog treats"
    const hits = await searchAlgoliaProducts(query, 4).catch(() => [])
    // Join the catalog's stock truth by item id (Algolia carries no
    // availability) so a sold-out pick renders Sold Out in chat, matching
    // its shop card. Unresolvable ids stay undefined — unknown is not
    // sold out. Failure here must never cost the picks themselves.
    const stock = await getCatalogStockByIds(hits.map((p: any) => p.id)).catch(() => new Map<string, boolean>())
    const products = hits.map((p: any) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      brand: p.brand || "",
      short_description: "",
      price: p.priceCents,
      image: p.image || "",
      reason: petNames.length ? `Picked for ${petNames[0]}` : "Popular right now",
      inStock: stock.get(p.id),
    }))

    const greeting = petNames.length
      ? `Welcome back! Here are some picks for ${petNames.join(" and ")} to get you started — ask me anything about care, feeding, or training.`
      : "Welcome! Here are some popular picks to get you started — ask me anything about care, feeding, or training."

    return NextResponse.json({ greeting, products })
  } catch {
    return NextResponse.json({ greeting: "", products: [] })
  }
}
