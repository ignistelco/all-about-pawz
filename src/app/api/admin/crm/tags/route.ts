import { NextRequest, NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg, TENANT_ID } from "@/lib/crm/enterprise";
export async function GET(req: NextRequest) {
  const g = await requireModuleApi("customers", "read"); if (g) return g;
  return withPg(async (c) => {
    const r = await c.query("SELECT id::text, name, color, description FROM public.crm_tags WHERE tenant_id = $1 ORDER BY name", [TENANT_ID()]);
    return NextResponse.json({ tags: r.rows, total: r.rows.length });
  }).then((r) => r ?? NextResponse.json({ error: "DB unavailable" }, { status: 503 })).catch((e) => NextResponse.json({ error: e?.message }, { status: 500 }));
}
