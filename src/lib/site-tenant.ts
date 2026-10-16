// ---------------------------------------------------------------------------
// Site tenant resolution — S5 keystone of the franchise authoring spec
// (~/workspace/your_files/aapawz-docs/franchise-authoring-spec.md).
//
// Until now the public site was single-tenant by construction: src/lib/repo.ts
// binds one hardcoded TENANT_ID constant and nothing anywhere read the
// tenants table's domain columns (custom_domain / primary_domain) or its
// brand columns (logo_url, primary_color, brand_font, …). This module is the
// first reader of both:
//
//   host ──► tenants.custom_domain / primary_domain ──► SiteTenant
//   unknown / unconfigured host ──► the master tenant (never an error)
//
// Resolution is request-scoped and cached in process for 60s (the same TTL
// discipline as the repo's chrome read cache). If the database is
// unreachable, resolution degrades to a synthetic master descriptor with
// null brand fields so the site still stands on its built-in defaults —
// a marketing page must never need the database to render.
//
// Server-only: it reads tenants with the service-role key via PostgREST,
// the same access path src/lib/repo.ts uses for the public site.
// ---------------------------------------------------------------------------

import { headers } from "next/headers"
import { cached } from "@/lib/cache"
import { supabaseConfig, supabaseReady } from "@/lib/repo"

export const MASTER_TENANT_ID = "b2a3b20c-9816-5518-92db-f9395c063acd"
export const MASTER_TENANT_SLUG = "all-about-pawz"

export type SiteTenant = {
  id: string
  name: string
  slug: string
  tenantType: string | null
  isMaster: boolean
  // Brand columns (tenants.*) — null when the tenant has not set them; the
  // site shell falls back to its built-in master brand presentation.
  logoUrl: string | null
  logoDarkUrl: string | null
  faviconUrl: string | null
  primaryColor: string | null
  secondaryColor: string | null
  accentColor: string | null
  brandFont: string | null
  supportEmail: string | null
  supportPhone: string | null
  websiteUrl: string | null
  customDomain: string | null
  primaryDomain: string | null
  socialLinks: Record<string, string> | null
  /** Website template assignment (tenants.template_key, migration
   * 20261080). Null = the default template. */
  templateKey: string | null
}

const TENANT_COLUMNS =
  "id,name,slug,tenant_type,status,logo_url,logo_dark_url,favicon_url," +
  "primary_color,secondary_color,accent_color,brand_font,support_email," +
  "support_phone,website_url,custom_domain,primary_domain,social_links"

function syntheticMaster(): SiteTenant {
  return {
    id: MASTER_TENANT_ID,
    name: "All About Pawz",
    slug: MASTER_TENANT_SLUG,
    tenantType: "master",
    isMaster: true,
    logoUrl: null,
    logoDarkUrl: null,
    faviconUrl: null,
    primaryColor: null,
    secondaryColor: null,
    accentColor: null,
    brandFont: null,
    supportEmail: null,
    supportPhone: null,
    websiteUrl: null,
    customDomain: null,
    primaryDomain: null,
    socialLinks: null,
    templateKey: null,
  }
}

function rowToTenant(r: Record<string, any>): SiteTenant {
  const social =
    r.social_links && typeof r.social_links === "object" && !Array.isArray(r.social_links)
      ? (r.social_links as Record<string, string>)
      : null
  return {
    id: String(r.id),
    name: String(r.name || "All About Pawz"),
    slug: String(r.slug || ""),
    tenantType: r.tenant_type ?? null,
    isMaster: String(r.id) === MASTER_TENANT_ID,
    logoUrl: r.logo_url || null,
    logoDarkUrl: r.logo_dark_url || null,
    faviconUrl: r.favicon_url || null,
    primaryColor: r.primary_color || null,
    secondaryColor: r.secondary_color || null,
    accentColor: r.accent_color || null,
    brandFont: r.brand_font || null,
    supportEmail: r.support_email || null,
    supportPhone: r.support_phone || null,
    websiteUrl: r.website_url || null,
    customDomain: r.custom_domain || null,
    primaryDomain: r.primary_domain || null,
    socialLinks: social,
    templateKey: r.template_key || null,
  }
}

async function fetchTenantRows(path: string): Promise<Record<string, any>[] | null> {
  const { url, key } = supabaseConfig
  if (!url || !key) return null
  try {
    const res = await fetch(`${url}/rest/v1/${path}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    })
    if (!res.ok) return null
    const rows = await res.json().catch(() => null)
    return Array.isArray(rows) ? rows : null
  } catch {
    return null
  }
}

/** One tenants read. Retries without template_key when the column does not
 * exist yet (pre-migration tolerance — code must not depend on the
 * migration having been applied). */
async function readTenant(filter: string): Promise<SiteTenant | null> {
  const withKey = await fetchTenantRows(`tenants?select=${TENANT_COLUMNS},template_key&${filter}&limit=1`)
  if (withKey && withKey[0]) return rowToTenant(withKey[0])
  if (withKey) return null // query worked; no such tenant
  const plain = await fetchTenantRows(`tenants?select=${TENANT_COLUMNS}&${filter}&limit=1`)
  if (plain && plain[0]) return rowToTenant(plain[0])
  return null
}

/** Lowercase, strip port / trailing dot / scheme residue. */
export function normalizeHost(raw: string | null | undefined): string {
  if (!raw) return ""
  return raw.trim().toLowerCase().split(":")[0].replace(/\.$/, "")
}

/** The host spellings a stored domain should match: the host itself plus
 * its www- twin in whichever direction applies. */
function hostCandidates(host: string): string[] {
  const out = [host]
  if (host.startsWith("www.")) out.push(host.slice(4))
  else out.push(`www.${host}`)
  return out
}

async function resolveUncached(host: string): Promise<SiteTenant> {
  if (host) {
    const candidates = hostCandidates(host)
    const orFilter = candidates
      .map((h) => `custom_domain.eq.${encodeURIComponent(h)},primary_domain.eq.${encodeURIComponent(h)}`)
      .join(",")
    const byDomain = await readTenant(`or=(${orFilter})&status=eq.active`)
    if (byDomain) return byDomain
  }
  const master = await readTenant(`id=eq.${MASTER_TENANT_ID}`)
  return master || syntheticMaster()
}

/**
 * Resolve the tenant serving `host` (defaults to the current request's
 * Host header). Unknown hosts, the master domain, localhost, and any
 * database failure all resolve to the master tenant — never to an error.
 */
export async function resolveSiteTenant(host?: string | null): Promise<SiteTenant> {
  if (!supabaseReady) return syntheticMaster()
  let h = normalizeHost(host)
  if (!h) {
    try {
      const hdrs = await headers()
      h = normalizeHost(hdrs.get("x-forwarded-host") || hdrs.get("host"))
    } catch {
      h = ""
    }
  }
  return cached(`site:tenant:${h || "master"}`, 60 * 1000, () => resolveUncached(h))
}

/** Convenience: just the resolved tenant id for read binding. */
export async function getSiteTenantId(): Promise<string> {
  return (await resolveSiteTenant()).id
}

/**
 * The tenant descriptor safe to hand to the client chrome: brand +
 * identity + template only — never internal columns.
 */
export function publicTenantView(t: SiteTenant) {
  return {
    id: t.id,
    name: t.name,
    slug: t.slug,
    isMaster: t.isMaster,
    logoUrl: t.logoUrl,
    logoDarkUrl: t.logoDarkUrl,
    faviconUrl: t.faviconUrl,
    primaryColor: t.primaryColor,
    secondaryColor: t.secondaryColor,
    accentColor: t.accentColor,
    brandFont: t.brandFont,
    supportEmail: t.supportEmail,
    supportPhone: t.supportPhone,
    websiteUrl: t.websiteUrl,
    socialLinks: t.socialLinks,
    templateKey: t.templateKey,
  }
}

export type PublicSiteTenant = ReturnType<typeof publicTenantView>
