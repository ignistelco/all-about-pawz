// Seller U — one article (§14). Reading is code (owner ruling
// 2026-10-18): this server component renders the article from the
// compiled document library (sellerLibraryArticle()) — no runtime
// database fetch, no loading state. An unknown slug (or a slug that is
// not a seller help article) is an honest not-found state — never a
// fabricated article.

import Link from "next/link"
import { ArrowLeft, BookOpen } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { DocumentBody } from "@/components/documents/document-body"
import { sellerLibraryArticle } from "@/lib/library/reading"

export default async function DocArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const article = sellerLibraryArticle(slug)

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
