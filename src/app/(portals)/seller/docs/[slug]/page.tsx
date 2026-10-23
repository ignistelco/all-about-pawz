// Seller U — one article (§14). The article of record is the merged
// published store (src/lib/sellers/docs.ts — the same merge the index
// and GET /api/seller/docs serve); the compiled document library
// (sellerLibraryArticle(), owner ruling 2026-10-18) is the fallback
// when the database is unreachable and fills slugs the stores do not
// carry. An unknown slug is an honest not-found state — never a
// fabricated article.

import Link from "next/link"
import { ArrowLeft, BookOpen } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { DocumentBody } from "@/components/documents/document-body"
import { sellerLibraryArticle } from "@/lib/library/reading"
import { sellerContext } from "@/lib/sellers/api-context"
import { fetchSellerDocs } from "@/lib/sellers/docs"

export const dynamic = "force-dynamic"

export default async function DocArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params

  let article: { sectionTitle: string; title: string; body: string } | undefined
  const sc = await sellerContext()
  const stored = sc.ok ? await fetchSellerDocs(sc.ctx.tenant) : null
  const storedArticle = stored?.find((a) => a.slug === slug)
  if (storedArticle) {
    article = {
      sectionTitle: storedArticle.domain_name || "Seller Center",
      title: storedArticle.title,
      body: storedArticle.body,
    }
  } else {
    const compiled = sellerLibraryArticle(slug)
    if (compiled) {
      article = {
        sectionTitle: compiled.sectionTitle,
        title: compiled.title,
        body: compiled.body,
      }
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        href="/seller/docs"
        className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
      >
        <ArrowLeft className="h-4 w-4" /> All seller guides
      </Link>

      {!article ? (
        <SellerEmptyState
          icon={BookOpen}
          title="That guide isn't published"
          description="No published seller article matches this address. It may not have been authored yet, or it was unpublished — browse the library for what is available."
        />
      ) : (
        <article className="rounded-xl border bg-card px-6 py-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {article.sectionTitle}
          </p>
          <h1 className="mt-1 text-2xl font-semibold">{article.title}</h1>
          {article.body ? (
            <div className="mt-4">
              <DocumentBody body={article.body} tone="portal" />
            </div>
          ) : (
            <p className="mt-4 text-sm text-muted-foreground">
              This article has no body text yet.
            </p>
          )}
        </article>
      )}
    </div>
  )
}
