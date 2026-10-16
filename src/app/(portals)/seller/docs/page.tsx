'use client'

// Seller U — the seller help library entry (Tree A: /seller/docs).
// Articles live in the Document Center's seller library
// (seller_doc_articles, grouped by doc domain) via /api/seller/docs.
// The article catalog itself is authored in the Document Center
// (Tree B); until articles are published, this entry is an honest
// empty library with working search — not a fake category grid.

import { useState } from "react"
import Link from "next/link"
import { BookOpen, Search } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoadError, SellerLoading, field, useSellerApi } from "@/components/pawz/seller/SellerData"

type DocsData = { articles: Record<string, unknown>[] }

export default function DocsPage() {
  const { data, loading, error } = useSellerApi<DocsData>("/api/seller/docs")
  const [query, setQuery] = useState("")

  const articles = (data?.articles ?? []).filter((a) =>
    `${field(a, "title")} ${field(a, "domain_name")} ${field(a, "body")}`
      .toLowerCase()
      .includes(query.toLowerCase())
  )
  const byDomain = new Map<string, Record<string, unknown>[]>()
  for (const a of articles) {
    const key = field(a, "domain_name") !== "—" ? field(a, "domain_name") : "General"
    byDomain.set(key, [...(byDomain.get(key) ?? []), a])
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <SellerPageHeader
        title="Seller U"
        description="Guides and articles for selling on All About Pawz — the seller library of the Document Center."
      />

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search help articles…"
          className="w-full rounded-md border bg-card py-2.5 pl-9 pr-3 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
        />
      </div>

      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : data.articles.length === 0 ? (
        <SellerEmptyState
          icon={BookOpen}
          title="The library is being stocked"
          description="No seller articles are published yet. Seller U fills in as the Document Center's seller library is authored — guides for onboarding, listings, shipping, payments, and policy will land here, searchable from this page."
        />
      ) : articles.length === 0 ? (
        <SellerEmptyState
          icon={Search}
          title="No articles match your search"
          description="Try a different term — or clear the search to browse the whole library."
        />
      ) : (
        [...byDomain.entries()].map(([domain, items]) => (
          <section key={domain} className="space-y-3">
            <h3 className="font-semibold">{domain}</h3>
            <div className="divide-y rounded-xl border bg-card">
              {items.map((a) => (
                <article key={String(a.id)} className="px-5 py-4">
                  {field(a, "slug") !== "—" ? (
                    <Link
                      href={`/seller/docs/${field(a, "slug")}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {field(a, "title")}
                    </Link>
                  ) : (
                    <h4 className="font-medium">{field(a, "title")}</h4>
                  )}
                  {field(a, "body") !== "—" && (
                    <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-sm text-muted-foreground">
                      {field(a, "body")}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  )
}
