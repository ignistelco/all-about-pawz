// ---------------------------------------------------------------------------
// Website template registry — S6 of the franchise authoring spec
// (~/workspace/your_files/aapawz-docs/franchise-authoring-spec.md §1.5 / S6).
//
// Templates are CODE, not data. A template is a registered set of layout
// compositions (storefront home, shop landing, booking landing) that
// renders complete from the tenant's brand columns (tenants.* via
// src/lib/site-tenant.ts) plus built-in defaults — with ZERO CMS rows.
// CMS rows may enrich a page where a surface already reads them, but no
// template composition may depend on a CMS row to stand up: a tenant with
// no settings rows and no content still gets a complete, honest page.
//
// Assignment lives on the tenant (tenants.template_key, migration
// 20261099; null = the default template). This module is the registry
// only — it holds no tenant state and reads no database. Other crews
// import SITE_TEMPLATES and getSiteTemplate from "@/lib/site-templates".
//
// 2026-10-17 (Template Builder, Franchise Management Portal): the two
// entries below remain the CODE templates with bespoke compositions.
// Admin-authored templates are DATA (public.site_templates, migration
// 20261143) composed from the block vocabulary below; they resolve
// through src/lib/site-templates-db.ts, which merges them with this
// registry. A SiteTemplate with `blocks` set is a custom template and
// renders through the generic composition renderer; one without is a
// code template with its own page compositions.
// ---------------------------------------------------------------------------

/** One content block of a custom (admin-authored) template. The
 *  optional fields are content overrides in the house CMS idiom —
 *  plain key/value copy the block renders instead of its defaults. */
export type TemplateBlock = {
  block: TemplateBlockType
  eyebrow?: string
  heading?: string
  body?: string
}

/** The section vocabulary a custom template composes from — the
 *  site's existing islands/sections, minus commerce (the shop is a
 *  master-tenant offering; franchise sites never carry it). */
export const TEMPLATE_BLOCK_TYPES = [
  "hero",
  "services",
  "difference",
  "testimonial",
  "pawzsly",
  "gallery",
  "booking",
  "contact",
  "cta",
] as const
export type TemplateBlockType = (typeof TEMPLATE_BLOCK_TYPES)[number]

export function isTemplateBlockType(v: unknown): v is TemplateBlockType {
  return typeof v === "string" && (TEMPLATE_BLOCK_TYPES as readonly string[]).includes(v)
}

/** Validate + normalize an untrusted blocks payload (builder API). */
export function normalizeTemplateBlocks(raw: unknown): TemplateBlock[] | null {
  if (!Array.isArray(raw)) return null
  const out: TemplateBlock[] = []
  for (const item of raw) {
    if (!item || typeof item !== "object") return null
    const b = item as Record<string, unknown>
    if (!isTemplateBlockType(b.block)) return null
    const block: TemplateBlock = { block: b.block }
    for (const k of ["eyebrow", "heading", "body"] as const) {
      if (b[k] !== undefined && b[k] !== null && b[k] !== "") {
        if (typeof b[k] !== "string") return null
        block[k] = (b[k] as string).slice(0, 2000)
      }
    }
    out.push(block)
    if (out.length > 24) return null
  }
  return out
}

export type SiteTemplate = {
  key: string
  name: string
  description: string
  /** The public surfaces this template provides a composition for. */
  surfaces: string[]
  /** Where the template comes from: 'code' = bespoke compositions in
   *  the page components; 'custom' = admin-authored in the Template
   *  Builder, rendered from `blocks`. */
  source?: "code" | "custom"
  /** Ordered composition blocks (custom templates only). */
  blocks?: TemplateBlock[]
  /** Builder lifecycle (custom templates only). */
  status?: "draft" | "published"
  /** Row id (custom templates only). */
  id?: string
}

export const SITE_TEMPLATES: SiteTemplate[] = [
  {
    key: "house",
    name: "House",
    description:
      "The current master design: split hero with the photo filling the right column, black services band, Pawzitive Difference split, shop bento, and the three-part closing band on the home page; promo hero, category orbit, and top sellers on the shop landing; interleaved step bands and entry cards on the booking landing.",
    surfaces: ["home", "shop", "book"],
    source: "code",
  },
  {
    key: "salon",
    name: "Salon",
    description:
      "A complete alternate arrangement of the same islands and the same data: a centered, brand-tinted hero with a full-width photo strip on the home and booking landings, shop and Pawzsly sections ahead of the services band at home, shop-by-pet ahead of the promo hero in the shop, and both booking entry cards together ahead of the step bands. Styled from the tenant's brand columns (primary color, brand font, business name) with the house palette as the built-in fallback.",
    surfaces: ["home", "shop", "book"],
    source: "code",
  },
]

export const DEFAULT_TEMPLATE_KEY = "house"

const HOUSE_TEMPLATE: SiteTemplate =
  SITE_TEMPLATES.find((t) => t.key === DEFAULT_TEMPLATE_KEY) ?? SITE_TEMPLATES[0]

/** True when `key` names a registered template. */
export function isTemplateKey(key: unknown): key is string {
  return typeof key === "string" && SITE_TEMPLATES.some((t) => t.key === key)
}

/**
 * Resolve a tenant's stored template_key to its registry entry.
 * Null, undefined, empty, and unknown keys all resolve to the default
 * (house) template — a bad or missing assignment must never break a
 * tenant's site.
 */
export function getSiteTemplate(key?: string | null): SiteTemplate {
  if (!key) return HOUSE_TEMPLATE
  return SITE_TEMPLATES.find((t) => t.key === key) ?? HOUSE_TEMPLATE
}
