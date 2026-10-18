// ---------------------------------------------------------------------------
// Custom (admin-authored) website templates — the data side of the
// Template Builder (Franchise Management Portal, 2026-10-17).
//
// Server-only: reads public.site_templates (migration 20261143) with
// the service-role key via PostgREST, the same pattern as
// src/lib/site-tenant.ts, with the same short cache. The code registry
// (src/lib/site-templates.ts) stays the sync fallback: if the table is
// unreachable or a key is unknown, resolution degrades to the code
// templates exactly as before this module existed.
//
// A custom template is APPLIABLE only while published — drafts are the
// admin's workbench. Assignment validation therefore accepts code keys
// + published custom keys.
// ---------------------------------------------------------------------------

import { supabaseConfig, supabaseReady } from "@/lib/repo"
import {
  SITE_TEMPLATES,
  getSiteTemplate,
  isTemplateKey,
  normalizeTemplateBlocks,
  type SiteTemplate,
} from "@/lib/site-templates"
import type { SiteTenant } from "@/lib/site-tenant-shared"

const CACHE_MS = 60_000
let cache: { at: number; rows: SiteTemplate[] } | null = null

function rowToTemplate(r: Record<string, any>): SiteTemplate {
  return {
    id: String(r.id),
    key: String(r.key),
    name: String(r.name || r.key),
    description: String(r.description || ""),
    surfaces: ["home", "book"],
    source: "custom",
    status: r.status === "published" ? "published" : "draft",
    blocks: normalizeTemplateBlocks(r.blocks) ?? [],
  }
}

async function fetchCustomRows(): Promise<SiteTemplate[]> {
  if (!supabaseReady) return []
  const { url, key } = supabaseConfig
  if (!url || !key) return []
  try {
    const res = await fetch(
      `${url}/rest/v1/site_templates?select=id,key,name,description,blocks,status&order=created_at.asc`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } },
    )
    if (!res.ok) return []
    const rows = await res.json().catch(() => null)
    if (!Array.isArray(rows)) return []
    return rows.map(rowToTemplate)
  } catch {
    return []
  }
}

/** All custom templates (drafts included), 60s-cached. */
export async function loadCustomTemplates(): Promise<SiteTemplate[]> {
  const now = Date.now()
  if (cache && now - cache.at < CACHE_MS) return cache.rows
  const rows = await fetchCustomRows()
  cache = { at: now, rows }
  return rows
}

/** Drop the cache (builder writes call this so edits show at once in
 *  the same process; other processes converge within the TTL). */
export function invalidateCustomTemplateCache() {
  cache = null
}

/** Published custom templates — the appliable set. */
export async function loadPublishedCustomTemplates(): Promise<SiteTemplate[]> {
  return (await loadCustomTemplates()).filter((t) => t.status === "published")
}

/** The full template library for pickers: code templates first, then
 *  published custom templates. */
export async function loadTemplateLibrary(): Promise<SiteTemplate[]> {
  return [...SITE_TEMPLATES, ...(await loadPublishedCustomTemplates())]
}

/** True when `key` names an appliable template: a code template or a
 *  PUBLISHED custom template. The DB-aware replacement for the sync
 *  isTemplateKey in assignment paths. */
export async function isKnownTemplateKey(key: unknown): Promise<boolean> {
  if (isTemplateKey(key)) return true
  if (typeof key !== "string" || !key) return false
  return (await loadPublishedCustomTemplates()).some((t) => t.key === key)
}

export type ResolvedTemplate =
  | { kind: "code"; template: SiteTemplate }
  | { kind: "custom"; template: SiteTemplate }

/**
 * Resolve a tenant's assignment for rendering: a published custom
 * template renders from its blocks; anything else (null, code keys,
 * unknown keys, a custom key whose template was drafted/deleted)
 * resolves through the code registry with its house fallback — a bad
 * or stale assignment never breaks a tenant's site.
 */
export async function resolveSiteTemplate(tenant: SiteTenant): Promise<ResolvedTemplate> {
  const key = tenant.templateKey
  if (key && !isTemplateKey(key)) {
    const custom = (await loadPublishedCustomTemplates()).find((t) => t.key === key)
    if (custom) return { kind: "custom", template: custom }
  }
  return { kind: "code", template: getSiteTemplate(key) }
}
