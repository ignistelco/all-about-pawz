import { NextResponse } from "next/server"
import { publicTenantView, resolveSiteTenant } from "@/lib/site-tenant"

export const dynamic = "force-dynamic"

// GET /api/site/tenant — the public descriptor of the tenant serving this
// host (S5): brand columns + identity + template assignment, resolved
// from the Host header. Unknown hosts and any database failure resolve to
// the master tenant. Only publicTenantView fields leave the server —
// never internal tenant columns.
export async function GET() {
  const tenant = await resolveSiteTenant()
  return NextResponse.json({ data: publicTenantView(tenant) })
}
