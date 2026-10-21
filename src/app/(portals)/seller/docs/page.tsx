// Seller U — the seller help library entry (Tree A: /seller/docs).
// Reading is code (owner ruling 2026-10-18): this server component renders
// the index from the compiled document library's seller help set
// (sellerLibrary()) — no runtime database fetch, no loading state. The
// search box is a small client island that filters the props it is given.

import { BookOpen } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerDocsSearch,
  type SellerDocIndexGroup,
} from "@/components/pawz/seller/SellerDocsSearch"
import { sellerLibrary } from "@/lib/library/reading"

/** First ~3 lines of body text, with Markdown heading/quote markers stripped. */
function excerptOf(body: string): string {
  return body
    .split("\n")
    .map((line) => line.replace(/^#{1,6}\s+/, "").replace(/^>\s?/, "").trim())
    .filter((line) => line !== "")
    .slice(0, 3)
    .join("\n")
}

export default function DocsPage() {
  const groups: SellerDocIndexGroup[] = sellerLibrary().map((g) => ({
    sectionTitle: g.sectionTitle,
    articles: g.articles.map((a) => ({
      slug: a.slug,
      title: a.title,
      sectionTitle: g.sectionTitle,
      excerpt: excerptOf(a.body),
    })),
  }))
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
