import "server-only"
import { repo, type CmsResource } from "./repo"
import { resolveSiteTenant } from "./site-tenant"

// Server-side data access for the public site (server components).
// Reads from the same database the admin writes to (Supabase when configured +
// schema applied, otherwise local SQLite).

export type SiteContent = {
  services: any[]
  serviceItems: any[]
  products: any[]
  gallery: any[]
  packages: any[]
  addons: any[]
  faqs: any[]
  policies: any[]
  testimonials: any[]
  settings: Record<string, string>
}

const cached: Partial<Record<CmsResource, any[]>> = {}

async function list<T = any>(r: CmsResource): Promise<T[]> {
  // Re-fetch per request; Next.js request memoization handles dedup within a
  // single render pass when called via the same async path.
  return (await repo.list(r)) as T[]
}

export async function getSiteContent(): Promise<SiteContent> {
  // S5: site settings bind to the tenant resolved from the request host
  // (master fallback — resolveSiteTenant never throws). Without this the
  // server render path served the master tenant's settings on every
  // domain while only the client chrome saw the host tenant's brand.
  const siteTenant = await resolveSiteTenant()
  const [
    services, serviceItems, products, gallery, packages, addons,
    faqs, policies, testimonials, settings,
  ] = await Promise.all([
    list("services"), list("serviceItems"), list("products"), list("gallery"), list("packages"),
    list("addons"), list("faqs"), list("policies"), list("testimonials"),
    repo.getSettings(siteTenant.id),
  ])
  return {
    services: services.filter((s: any) => s.visible),
    serviceItems: serviceItems.filter((s: any) => s.visible),
    products: products.filter((p: any) => p.visible),
    gallery: gallery.filter((g: any) => g.visible),
    packages, addons, faqs, policies,
    testimonials: testimonials.filter((t: any) => t.visible),
    settings,
  }
}

export async function getResource<T = any>(r: CmsResource): Promise<T[]> {
  return list<T>(r)
}

export async function getSettings(): Promise<Record<string, string>> {
  // S5 host binding, same as getSiteContent above.
  const siteTenant = await resolveSiteTenant()
  return repo.getSettings(siteTenant.id)
}
