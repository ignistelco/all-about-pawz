// ============================================================================
// export-supplier-catalog.mjs
//
// Builds a static, CDN-servable product catalog from the public supplier
// feeds — NO SUPABASE REQUIRED.
//
// Why this exists (Oct 2026 incident):
//   Supabase throttled/locked the database pipes, so the catalog could not be
//   exported from the DB and product pages stopped rendering. These are the
//   exact same Shopify `products.json` feeds that
//   `supabase/functions/feed-sync/index.ts` pulls from in production, so the
//   data matches what the enterprise tables would contain.
//
// Two-layer architecture (per the professional PDP plan):
//   Layer 1 (this script): static product CONTENT — name, description, specs,
//     images, brand, category, price. Served from JSON on the Vercel CDN.
//     Zero database queries per page view.
//   Layer 2 (live, separate): a single lightweight availability check
//     (stock / supplier status) with a short timeout. If it fails, the page
//     renders anyway with availability shown as "unknown" — the PDP never
//     fully fails because of the database.
//
// Usage:
//   node scripts/export-supplier-catalog.mjs [options]
//
// Options:
//   --out <dir>        Output directory (default: public/catalog)
//   --source <name>    Only export one supplier (e.g. --source petdropshipper)
//   --pilot            Fetch only page 1 of each source — proves the pipeline
//                      end-to-end in under a minute before the full run.
//   --limit <n>        Products per feed page (default: 250, max: 250)
//   --delay <ms>       Delay between feed requests (default: 600)
//
// Output:
//   <out>/by-slug/<aa>/<slug>.json     One PdpData-compatible file per product,
//                                       sharded by the first 2 slug chars so no
//                                       directory holds 12k files.
//   <out>/index.json                    Lightweight listing index (one small
//                                       object per product) for PLP grids,
//                                       search and sitemap generation.
//   <out>/by-category/<category>.json   Category shards for PLP grids.
//   <out>/meta.json                     Export metadata: counts, timestamps,
//                                       per-source stats, duplicates skipped.
//
// Slug scheme:
//   Slugs are `slugify(title)`, identical to feed-sync, so existing
//   `/products/<slug>` URLs keep working. On cross-supplier collisions the
//   supplier name is appended (`<slug>-<supplier>`) and recorded in meta.
//
// Requirements: Node 18+ (global fetch). No npm dependencies.
// ============================================================================

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Export pure helpers for unit testing (see scripts/__tests__ if added).
export {
  slugify,
  parseCents,
  stripHtml,
  petKindFromTags,
  categoryFromProduct,
  transformProduct,
  SOURCES,
};

// ---------------------------------------------------------------------------
// Supplier feeds — MUST stay in sync with supabase/functions/feed-sync/index.ts
// ---------------------------------------------------------------------------
const SOURCES = [
  { name: "petdropshipper", base: "https://petdropshipper.com/products.json?limit=250&page=" },
  { name: "bigbarker", base: "https://bigbarker.com/products.json?limit=250&page=" },
  { name: "earthbath", base: "https://earthbath.com/products.json?limit=250&page=" },
  { name: "groomerdepot", base: "https://groomerdepot.com/products.json?limit=250&page=" },
  { name: "iconicpet", base: "https://iconicpet.com/products.json?limit=250&page=" },
  { name: "kittymansions", base: "https://kittymansions.com/products.json?limit=250&page=" },
  { name: "warrenlondon", base: "https://warrenlondon.com/products.json?limit=250&page=" },
  { name: "bestfriendsbysheri", base: "https://bestfriendsbysheri.com/products.json?limit=250&page=" },
];

// Matches the reship program constants in src/lib/shop/taxonomy-db.ts
const RESHIP = { firstOrderPct: 35, firstOrderCapCents: 2000, ongoingPct: 5 };

// ---------------------------------------------------------------------------
// CLI args
// ---------------------------------------------------------------------------
const args = process.argv.slice(2);
function argValue(flag, fallback) {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}
const OUT_DIR = argValue("--out", "public/catalog");
const ONLY_SOURCE = argValue("--source", null);
const PILOT = args.includes("--pilot");
const PAGE_LIMIT = Math.min(parseInt(argValue("--limit", "250"), 10) || 250, 250);
const REQUEST_DELAY_MS = parseInt(argValue("--delay", "600"), 10) || 600;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function slugify(s) {
  // Identical to feed-sync's slugify so /products/<slug> URLs stay stable.
  return (
    String(s || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 120) || "product"
  );
}

function parseCents(s) {
  if (s === null || s === undefined || s === "") return null;
  const n = Math.round(parseFloat(String(s)) * 100);
  return Number.isFinite(n) ? n : null;
}

function decodeEntities(s) {
  return String(s || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)));
}

function stripHtml(html) {
  // Feed descriptions are Shopify body_html. We keep clean text for the
  // static JSON; the PDP renders it as text. Block elements become newlines
  // so ingredient lists stay readable.
  return decodeEntities(
    String(html || "")
      .replace(/<\s*br\s*\/?>/gi, "\n")
      .replace(/<\s*\/\s*(p|div|li|tr|h[1-6])\s*>/gi, "\n")
      .replace(/<\s*li[^>]*>/gi, "• ")
      .replace(/<[^>]+>/g, "")
  )
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

function petKindFromTags(tags) {
  const t = (tags || []).join(" ");
  if (/\ball dog\b/i.test(t)) return "Dog";
  if (/\ball cat\b/i.test(t)) return "Cat";
  return null;
}

function categoryFromProduct(p) {
  // Prefer the Shopify product_type ("Dog Treats Soft & Chewy"), fall back
  // to the first non-species tag. This is a display grouping for PLP shards;
  // the authoritative taxonomy mapping lives in supplier_category_mapping.
  const raw = (p.product_type || "").trim();
  if (raw) return raw;
  const tags = (p.tags || [])
    .map((t) => String(t).trim())
    .filter((t) => t && !/^all (dog|cat)$/i.test(t));
  return tags[0] || "Uncategorized";
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(url, tries = 5) {
  // Mirrors feed-sync's retry behavior: back off on 429, fail otherwise.
  let lastError = null;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (aapawz-catalog-export)" },
      });
      if (res.status === 429) {
        await sleep(2000 * (i + 1));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return res;
    } catch (err) {
      lastError = err;
      await sleep(1500 * (i + 1));
    }
  }
  throw lastError || new Error(`fetch failed for ${url}`);
}

// ---------------------------------------------------------------------------
// Transform: one Shopify product -> PdpData-compatible catalog entry
// ---------------------------------------------------------------------------
function transformProduct(supplier, p) {
  const title = (p.title || "").trim();
  if (!title) return null;

  const variants = (p.variants || []).filter((v) => (parseCents(v.price) || 0) > 0);
  // Match feed-sync / sitemap: only priced (active + sellable) products ship.
  if (variants.length === 0) return null;

  const prices = variants.map((v) => parseCents(v.price));
  const compareAts = variants
    .map((v) => parseCents(v.compare_at_price))
    .filter((c) => c !== null && c > 0);
  const priceCents = Math.min(...prices);
  const compareAtPriceCents = compareAts.length ? Math.max(...compareAts) : null;

  const images = (p.images || [])
    .slice()
    .sort((a, b) => (a.position || 0) - (b.position || 0))
    .map((img) => ({ url: img.src, alt: img.alt || title }));
  const primaryImage = images.length ? images[0].url : null;

  const tags = p.tags || [];
  const petKind = petKindFromTags(tags);
  const category = categoryFromProduct(p);
  const categorySlug = slugify(category);

  const description = stripHtml(p.body_html);
  const inStock = variants.some((v) => v.available !== false);

  const ownVariants = variants.map((v, i) => ({
    productId: `${supplier}:${p.id}:${v.id}`,
    slug: "", // filled in by the caller once the final slug is known
    label: v.title && v.title !== "Default Title" ? v.title : title,
    priceCents: parseCents(v.price),
    image:
      (v.featured_image && v.featured_image.src) || primaryImage,
    inStock: v.available !== false,
    isCurrent: i === 0,
  }));

  // Q&A: only the store-operations pair is safe to compose statically —
  // spec/direction answers are derived from live copy elsewhere.
  const qa = [
    {
      question: "Can I pick this up at the Memphis shop instead of shipping?",
      answer:
        "Yes — order online and choose in-store pickup at 699 Waring Rd, Memphis, TN. We'll text you when it's ready (usually within 2 hours during store hours).",
    },
  ];
  if (!inStock) {
    qa.push({
      question: "When will this be back in stock?",
      answer:
        "This item is currently on backorder with our supplier. Reship customers get priority when stock arrives — sign up and we'll ship it as soon as it lands.",
    });
  }

  const breadcrumb = [{ name: "Shop", path: "/shop" }];
  if (petKind) {
    breadcrumb.push({ name: petKind, path: `/shop/${petKind.toLowerCase()}` });
  }
  breadcrumb.push({
    name: category,
    path: `/shop/${(petKind || "all").toLowerCase()}/${categorySlug}`,
  });

  const pdp = {
    id: `${supplier}:${p.id}`,
    source: "feed",
    slug: "", // filled in by the caller once the final slug is known
    name: title,
    brand: (p.vendor || "").trim() || null,
    brandId: null,
    shortDescription: description.slice(0, 150) || null,
    description: description || null,
    ingredients: null,
    directions: null,
    warranty: null,
    specifications: null,
    priceCents,
    compareAtPriceCents,
    isOnSale: compareAtPriceCents !== null && compareAtPriceCents > priceCents,
    isNew: false,
    isBestseller: false,
    inStock,
    // The feed does not report reliable quantities — null hides the
    // urgency badge per the PdpData contract.
    stockQuantity: null,
    ratingAvg: null,
    ratingCount: 0,
    reviews: [],
    media: images,
    breadcrumb,
    petKind,
    ownVariants,
    siblingOptions: [],
    frequentlyBoughtTogether: [],
    alsoBought: [],
    alsoViewed: [],
    mayLike: [],
    bestSellersForPet: [],
    trending: [],
    articles: [],
    qa,
    reship: { ...RESHIP },
    // Non-contract export metadata (namespaced so it never collides with
    // PdpData fields the PDP renders).
    _export: {
      supplier,
      sourceProductId: String(p.id),
      handle: p.handle || null,
      category,
      categorySlug,
      tags,
      exportedAt: new Date().toISOString(),
    },
  };

  const indexEntry = {
    id: pdp.id,
    slug: "", // filled in by the caller
    name: title,
    brand: pdp.brand,
    priceCents,
    compareAtPriceCents,
    isOnSale: pdp.isOnSale,
    inStock,
    image: primaryImage,
    petKind,
    category,
    categorySlug,
    supplier,
  };

  return { pdp, indexEntry };
}

// ---------------------------------------------------------------------------
// Export driver
// ---------------------------------------------------------------------------
async function exportSource(source, ctx) {
  const stats = { source: source.name, pages: 0, fetched: 0, written: 0, skipped: 0 };
  let page = 1;

  for (;;) {
    const url = `${source.base}${page}`.replace("limit=250", `limit=${PAGE_LIMIT}`);
    let products;
    try {
      const res = await fetchWithRetry(url);
      const data = await res.json();
      products = data.products || [];
    } catch (err) {
      console.error(`  [${source.name}] page ${page} failed: ${err.message} — stopping this source`);
      break;
    }

    stats.pages++;
    stats.fetched += products.length;
    if (products.length === 0) break;

    for (const p of products) {
      const t = transformProduct(source.name, p);
      if (!t) {
        stats.skipped++;
        continue;
      }

      // Slug stability: slugify(title) like feed-sync; disambiguate
      // cross-supplier collisions by appending the supplier name.
      let slug = slugify(p.title);
      if (ctx.slugs.has(slug)) {
        const alt = `${slug}-${source.name}`;
        if (ctx.slugs.has(alt)) {
          stats.skipped++;
          ctx.duplicates.push({ supplier: source.name, title: p.title, slug, alt });
          continue;
        }
        slug = alt;
      }
      ctx.slugs.add(slug);

      t.pdp.slug = slug;
      t.pdp.ownVariants.forEach((v) => (v.slug = slug));
      t.indexEntry.slug = slug;

      const shard = slug.slice(0, 2).padEnd(2, "_");
      const dir = join(ctx.outDir, "by-slug", shard);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, `${slug}.json`), JSON.stringify(t.pdp));
      stats.written++;

      ctx.index.push(t.indexEntry);
      const catKey = t.indexEntry.categorySlug;
      if (!ctx.byCategory.has(catKey)) ctx.byCategory.set(catKey, []);
      ctx.byCategory.get(catKey).push(t.indexEntry);
    }

    console.log(`  [${source.name}] page ${page}: ${products.length} fetched, ${stats.written} written so far`);
    if (PILOT) break;
    page++;
    await sleep(REQUEST_DELAY_MS);
  }

  return stats;
}

async function main() {
  const outDir = OUT_DIR;
  const startedAt = new Date().toISOString();
  console.log(`Catalog export starting (${PILOT ? "PILOT" : "FULL"}) -> ${outDir}`);
  console.log(`Sources: ${SOURCES.map((s) => s.name).join(", ")}`);

  const ctx = { outDir, slugs: new Set(), index: [], byCategory: new Map(), duplicates: [] };
  const perSource = [];

  const targets = ONLY_SOURCE
    ? SOURCES.filter((s) => s.name === ONLY_SOURCE)
    : SOURCES;
  if (targets.length === 0) {
    console.error(`Unknown --source "${ONLY_SOURCE}". Available: ${SOURCES.map((s) => s.name).join(", ")}`);
    process.exit(1);
  }

  for (const source of targets) {
    console.log(`Fetching ${source.name}...`);
    perSource.push(await exportSource(source, ctx));
    await sleep(REQUEST_DELAY_MS);
  }

  // Sort index for deterministic output.
  ctx.index.sort((a, b) => a.name.localeCompare(b.name));
  for (const entries of ctx.byCategory.values()) {
    entries.sort((a, b) => a.name.localeCompare(b.name));
  }

  await writeFile(join(outDir, "index.json"), JSON.stringify(ctx.index));
  console.log(`Wrote index.json (${ctx.index.length} products)`);

  const catDir = join(outDir, "by-category");
  await mkdir(catDir, { recursive: true });
  for (const [catSlug, entries] of ctx.byCategory) {
    await writeFile(join(catDir, `${catSlug}.json`), JSON.stringify(entries));
  }
  console.log(`Wrote ${ctx.byCategory.size} category shards`);

  const meta = {
    exportedAt: startedAt,
    finishedAt: new Date().toISOString(),
    pilot: PILOT,
    pageLimit: PAGE_LIMIT,
    totals: {
      products: ctx.index.length,
      categories: ctx.byCategory.size,
      duplicates: ctx.duplicates.length,
    },
    perSource,
    duplicates: ctx.duplicates,
    notes: [
      "Layer 1 static content. Pair with a live availability check (Layer 2);",
      "render availability as 'unknown' when the live check fails.",
      "Slugs use feed-sync's slugify(title) scheme for URL stability.",
    ],
  };
  await writeFile(join(outDir, "meta.json"), JSON.stringify(meta, null, 2));

  console.log("------------------------------------------------------------");
  console.log(`Done. ${ctx.index.length} products, ${ctx.byCategory.size} categories.`);
  console.log(`Meta: ${join(outDir, "meta.json")}`);
  if (PILOT) {
    console.log("PILOT complete — re-run without --pilot for the full catalog.");
  }
}

const invokedDirectly =
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main().catch((err) => {
    console.error("Export failed:", err);
    process.exit(1);
  });
}
