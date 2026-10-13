import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"

export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("gift_cards_credits", "read")
  if (gate) return gate
  const data = await withPg(async (c) => {
    const cards = await c.query(
      `SELECT gc.id, gc.card_number, gc.initial_value, gc.balance, gc.status, gc.card_format,
              gc.recipient_name, gc.recipient_email, gc.sender_name, gc.issued_at, gc.last_used_at,
              d.name AS design_name
         FROM public.commerce_gift_cards gc
         LEFT JOIN public.commerce_gift_card_designs d ON d.id = gc.design_id
        WHERE gc.tenant_id = $1
        ORDER BY gc.issued_at DESC
        LIMIT 300`,
      [resolveTenantId(req)],
    )
    const kpi = await c.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status IN ('active','partially_redeemed'))::int AS active,
              COALESCE(SUM(balance) FILTER (WHERE status IN ('active','partially_redeemed')),0)::float AS liability,
              COALESCE(SUM(initial_value),0)::float AS sold
         FROM public.commerce_gift_cards WHERE tenant_id = $1`,
      [resolveTenantId(req)],
    )
    return { cards: cards.rows, kpi: kpi.rows[0] }
  })
  return NextResponse.json(data || { cards: [], kpi: { total: 0, active: 0, liability: 0, sold: 0 } })
}
