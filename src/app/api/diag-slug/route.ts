import { NextResponse } from "next/server"
import { resolveSiteTenant } from "@/lib/site-tenant"
import { resolveTenantTemplatePage } from "@/lib/site-templates-db"
import { footerDestination } from "@/lib/footer-destinations"
import { searchEnterpriseProducts } from "@/lib/enterprise/catalog"
import { loadSoldByForItems } from "@/lib/sellers/sold-by"

// TEMPORARY diagnostic (2026-10-23): stages the (site)/[slug] unknown-slug
// path in a plain route handler to find which stage hangs/throws in
// production. Remove with the fix.
export const dynamic = "force-dynamic"

async function stage<T>(name: string, fn: () => Promise<T>) {
  const t0 = Date.now()
  try {
    const v = await fn()
    return { name, ms: Date.now() - t0, ok: true, value: v }
  } catch (e: any) {
    return {
      name,
      ms: Date.now() - t0,
      ok: false,
      error: String(e?.message || e),
      stack: String(e?.stack || "").split("\n").slice(0, 4).join(" | "),
    }
  }
}

export async function GET() {
  const out: any[] = []
  const tenantStage: any = await stage("resolveSiteTenant", () => resolveSiteTenant())
  out.push({ ...tenantStage, value: tenantStage.ok ? { id: tenantStage.value.id, isMaster: tenantStage.value.isMaster, type: tenantStage.value.tenantType, mode: tenantStage.value.websiteMode } : undefined })
  const tenant = tenantStage.ok ? tenantStage.value : null
  out.push(await stage("resolveTenantTemplatePage", async () => {
    if (!tenant) throw new Error("no tenant")
    const p = await resolveTenantTemplatePage(tenant, "foo")
    return p ? "page" : null
  }))
  out.push(await stage("footerDestination", async () => footerDestination("foo") ?? null))
  const search: any = await stage("searchEnterpriseProducts", () => searchEnterpriseProducts({ q: "foo", page: 1, perPage: 24, sort: "", brands: [] }))
  out.push({ ...search, value: search.ok ? { total: search.value.total, items: search.value.items.length } : undefined })
  out.push(await stage("loadSoldByForItems", async () => {
    const ids = search.ok ? search.value.items.map((p: any) => p.id) : []
    const m = await loadSoldByForItems(ids)
    return m ? "map" : null
  }))
  return NextResponse.json({ stages: out })
}
