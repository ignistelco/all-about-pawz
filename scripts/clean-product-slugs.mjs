// ---------------------------------------------------------------------------
// clean-product-slugs.mjs — ONE-TIME (idempotent) data migration for the
// "mangled feed" disease (owner directive 2026-10-21).
//
// The supplier importers stored each listing's name with the variant title
// flattened onto it, and the variant title itself repeats the product name:
//   name: "Pet Clothes … Cashmere - Pet Clothes … Cashmere Vest Yellow M"
// The slug and the media alt_text were derived from that string and carry
// the same duplicated segment.
//
// This script fixes the SOURCE fields additively — nothing destructive:
//   1. metadata.slug_clean — the clean URL slug (name + variant ONCE) for
//      every row whose name carries the echo. The stored metadata.slug is
//      LEFT UNTOUCHED so every legacy URL keeps resolving; readers prefer
//      slug_clean and fall back to slug.
//      Collisions (against any other clean slug OR any stored slug) get a
//      -2/-3… suffix so /products/<slug> always resolves to ONE item.
//   2. commerce_product_media.alt_text — rewritten to the clean alt
//      ("Base - Variant" at most once) for the media of mangled rows only.
//
// Run: bun scripts/clean-product-slugs.mjs
// Safe to re-run: rows whose slug_clean/alt already match are skipped.
// ---------------------------------------------------------------------------
import pg from "pg"
import { readFileSync } from "fs"

// ---- env (mirrors scripts/dbq.mjs) ----
const env = {}
for (const f of [".env.local", ".env"]) {
  try {
    for (const l of readFileSync(f, "utf8").split("\n")) {
      const m = l.match(/^([A-Z_]+)=(.*)$/)
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "")
    }
  } catch {}
}
const CS =
  env.SUPABASE_TX_POOLER || env.SUPABASE_SESSION_POOLER || env.SUPABASE_DIRECT_CONNECTION
if (!CS) {
  console.error("No Supabase connection string found in .env.local/.env")
  process.exit(1)
}
const TENANT = env.SUPABASE_TENANT_ID || "b2a3b20c-9816-5518-92db-f9395c063acd"

// ---- the clean rules (twin of src/lib/shop/product-clean.ts) ----
function splitFlattenedName(raw) {
  const n = (raw ?? "").trim()
  if (!n) return null
  const i = n.indexOf(" - ")
  if (i < 8) return null
  const base = n.slice(0, i).trim()
  const rest = n.slice(i + 3).trim()
  if (!base || !rest) return null
  if (!rest.toLowerCase().startsWith(base.toLowerCase())) return null
  const variant = rest.slice(base.length).replace(/^[\s\-–—:,]+/, "").trim()
  return { base, variant }
}
function slugify(s) {
  return (s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}
function cleanListingName(raw) {
  const f = splitFlattenedName(raw)
  if (!f) return (raw ?? "").trim()
  return f.variant ? `${f.base} ${f.variant}` : f.base
}
function cleanAlt(raw) {
  const f = splitFlattenedName(raw)
  if (!f) return (raw ?? "").trim()
  return f.variant ? `${f.base} - ${f.variant}` : f.base
}

const client = new pg.Client({ connectionString: CS, ssl: { rejectUnauthorized: false } })
await client.connect()

// ---- 1. load every catalog item (id, name, stored slug, existing slug_clean) ----
const { rows: items } = await client.query(
  `SELECT id, name, metadata->>'slug' AS slug, metadata->>'slug_clean' AS slug_clean
     FROM commerce_catalog_items
    WHERE tenant_id = $1::uuid`,
  [TENANT],
)
console.log(`catalog items: ${items.length}`)

// Reserved slugs: every STORED slug (active or not) — a clean slug may never
// collide with a stored one (legacy URLs must keep resolving to one item).
const reserved = new Set()
for (const it of items) if (it.slug) reserved.add(it.slug)

// Pass 1: compute the clean slug for every mangled row.
const updates = [] // { id, clean }
for (const it of items) {
  const f = splitFlattenedName(it.name)
  if (!f) continue // clean already — stored slug stays canonical
  let clean = slugify(cleanListingName(it.name))
  if (!clean || clean === it.slug) continue
  if (it.slug_clean === clean) {
    reserved.add(clean) // already migrated — keep it reserved
    continue
  }
  // Collision: append -2, -3… until unique (deterministic).
  let candidate = clean
  let n = 2
  while (reserved.has(candidate)) candidate = `${clean}-${n++}`
  reserved.add(candidate)
  updates.push({ id: it.id, clean: candidate })
}
console.log(`rows needing slug_clean: ${updates.length}`)

// ---- 2. write metadata.slug_clean (jsonb merge — never replaces siblings) ----
let written = 0
for (const u of updates) {
  const r = await client.query(
    `UPDATE commerce_catalog_items
        SET metadata = metadata || jsonb_build_object('slug_clean', $2::text)
      WHERE id = $1::uuid`,
    [u.id, u.clean],
  )
  written += r.rowCount ?? 0
}
console.log(`slug_clean written: ${written}`)

// ---- 3. media alt_text cleanup for mangled rows ----
// alt = clean name (variant at most once). Only rows whose alt currently
// equals the mangled name (or its base echo) are touched — hand-written
// alts survive.
const mangledIds = items.filter((it) => splitFlattenedName(it.name)).map((it) => it.id)
let altsFixed = 0
for (let i = 0; i < mangledIds.length; i += 200) {
  const batch = mangledIds.slice(i, i + 200)
  const { rows } = await client.query(
    `SELECT m.id, m.alt_text, m.catalog_item_id, ci.name
       FROM commerce_product_media m
       JOIN commerce_catalog_items ci ON ci.id = m.catalog_item_id
      WHERE m.catalog_item_id = ANY($1::uuid[])`,
    [batch],
  )
  for (const m of rows) {
    const want = cleanAlt(m.name)
    if (!want || m.alt_text === want) continue
    // Only rewrite alts that carry the echo (the stored name or its base).
    const f = splitFlattenedName(m.alt_text)
    const isEcho = m.alt_text === m.name || (f && f.base === splitFlattenedName(m.name)?.base)
    if (!isEcho) continue
    const r = await client.query(
      `UPDATE commerce_product_media SET alt_text = $2 WHERE id = $1::uuid`,
      [m.id, want],
    )
    altsFixed += r.rowCount ?? 0
  }
}
console.log(`media alt_text cleaned: ${altsFixed}`)

await client.end()
console.log("done.")
