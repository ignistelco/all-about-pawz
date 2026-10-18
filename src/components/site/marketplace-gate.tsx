import { redirect } from "next/navigation"
import { resolveSiteTenant } from "@/lib/site-tenant"
import { tenantHasMarketplace } from "@/lib/site-tenant-shared"

// Marketplace gate (owner tier rule, 2026-10-17): the shop is a
// master-tenant offering. A franchise tenant's site is its template
// (or its WordPress) — commerce surfaces do not exist on its domain.
// Wraps the /shop and /shop-filtered route trees via their layouts:
// on a non-master tenant host, every commerce URL lands on the
// tenant's own home page instead of rendering the master's catalog
// under the franchise's brand.
export default async function MarketplaceGate({
  children,
}: {
  children: React.ReactNode
}) {
  const tenant = await resolveSiteTenant()
  if (!tenantHasMarketplace(tenant)) redirect("/")
  return <>{children}</>
}
