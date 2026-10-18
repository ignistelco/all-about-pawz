'use client'

// Seller U — one article (§14). Reads the same published store as the
// library index (GET /api/seller/docs → seller_doc_articles joined to
// seller_doc_domains) and renders the full body of the article whose
// slug matches. An unknown or unpublished slug is an honest not-found
// state — never a fabricated article.

import { use } from "react"
import Link from "next/link"
import { ArrowLeft, BookOpen } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { SellerLoadError, SellerLoading, field, useSellerApi } from "@/components/pawz/seller/SellerData"
import { DocumentBody } from "@/components/documents/document-body"

type DocsData = { articles: Record<string, unknown>[] }

export default function DocArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const { data, loading, error } = useSellerApi<DocsData>("/api/seller/docs")

  if (loading) return <SellerLoading label="Loading the article…" />
  if (error || !data) return <SellerLoadError message={error} />

  const article = data.articles.find((a) => field(a, "slug") === slug)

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
          {field(article, "domain_name") !== "—" && (
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {field(article, "domain_name")}
            </p>
          )}
          <h1 className="mt-1 text-2xl font-semibold">{field(article, "title")}</h1>
          {field(article, "body") !== "—" ? (
            <div className="mt-4">
              <DocumentBody body={field(article, "body")} tone="portal" />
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
