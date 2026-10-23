// Seller U — the seller help library entry (Tree A: /seller/docs, §14).
// The library of record is the merged published store (Document Center
// doc_articles + the seeded seller_doc_articles across the 18 §14
// domains), read through src/lib/sellers/docs.ts — the same merge
// GET /api/seller/docs serves. The compiled document library
// (sellerLibrary(), owner ruling 2026-10-18) fills any slug the stores
// do not carry and is the fallback when the database is unreachable,
// so the page never renders a fabricated or silently-empty library.
// The search box is a small client island that filters its props.

import { BookOpen } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerDocsSearch,
  type SellerDocIndexGroup,
} from "@/components/pawz/seller/SellerDocsSearch"
import { sellerLibrary } from "@/lib/library/reading"
import { sellerContext } from "@/lib/sellers/api-context"
import { fetchSellerDocs, groupSellerDocs } from "@/lib/sellers/docs"

export const dynamic = "force-dynamic"

/** First ~3 lines of body text, with Markdown heading/quote markers stripped. */
function excerptOf(body: string): string {
  return body
    .split("\n")
    .map((line) => line.replace(/^#{1,6}\s+/, "").replace(/^>\s?/, "").trim())
    .filter((line) => line !== "")
    .slice(0, 3)
    .join("\n")
}

export default async function DocsPage() {
  const compiled = sellerLibrary()

  let groups: SellerDocIndexGroup[] = []
  const sc = await sellerContext()
  const stored = sc.ok ? await fetchSellerDocs(sc.ctx.tenant) : null
  if (stored && stored.length > 0) {
    const storedSlugs = new Set(stored.map((a) => a.slug))
    groups = groupSellerDocs(stored).map((g) => ({
      sectionTitle: g.sectionTitle,
      articles: g.articles.map((a) => ({
        slug: a.slug,
        title: a.title,
        sectionTitle: g.sectionTitle,
        excerpt: excerptOf(a.body),
      })),
    }))
    // Compiled articles the stores do not carry still belong to the
    // library (the compiled set is the floor, never a ceiling).
    for (const g of compiled) {
      const extra = g.articles.filter((a) => !storedSlugs.has(a.slug))
      if (extra.length === 0) continue
      groups.push({
        sectionTitle: g.sectionTitle,
        articles: extra.map((a) => ({
          slug: a.slug,
          title: a.title,
          sectionTitle: g.sectionTitle,
          excerpt: excerptOf(a.body),
        })),
      })
    }
  } else {
    groups = compiled.map((g) => ({
      sectionTitle: g.sectionTitle,
      articles: g.articles.map((a) => ({
        slug: a.slug,
        title: a.title,
        sectionTitle: g.sectionTitle,
        excerpt: excerptOf(a.body),
      })),
    }))
  }
  const total = groups.reduce((n, g) => n + g.articles.length, 0)

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <SellerPageHeader
        title="Partner U"
        description="Guides and articles for selling on All About Pawz — the seller library of the Document Center."
      />

      {total === 0 ? (
        <SellerEmptyState
          icon={BookOpen}
          title="The library is being stocked"
          description="No seller articles are published yet. Seller U fills in as the Document Center's seller library is authored — guides for onboarding, listings, shipping, payments, and policy will land here, searchable from this page."
        />
      ) : (
        <SellerDocsSearch groups={groups} />
      )}
    </div>
  )
}
