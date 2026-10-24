'use client'

import { useEffect, useState } from "react"
import { Loader2, Pin, Share2, ExternalLink } from "lucide-react"
import { SellerPageHeader, SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { SellerSocialShare } from "@/components/pawz/seller/SellerSocialShare"
import { SellerSocialAccounts } from "@/components/pawz/seller/SellerSocialAccounts"
import { SellerSocialComposer } from "@/components/pawz/seller/SellerSocialComposer"
import { SellerSocialCalendar } from "@/components/pawz/seller/SellerSocialCalendar"
import { SellerSocialPosts } from "@/components/pawz/seller/SellerSocialPosts"
import { SellerSocialSchedule } from "@/components/pawz/seller/SellerSocialSchedule"

// ---------------------------------------------------------------------------
// /seller/social — Social Push: "post once, push out".
//
// Every one of the seller's own listings (GET /api/seller/products) with
// its Promote surface mounted (share intents for Facebook / X /
// WhatsApp / Threads / Pinterest / email, Instagram copy-link, and the
// Pinterest API push), plus the seller's recorded push history from
// GET /api/seller/social (public.seller_social_posts). When the record
// store has not been applied yet the history says so plainly instead of
// rendering an empty list as if nothing was ever pushed.
// ---------------------------------------------------------------------------

type Listing = {
  id: string
  name: string
  slug: string | null
  image: string | null
}

type PushPost = {
  id: string
  network: string
  listing_id: string | null
  external_url: string | null
  status: string
  created_at: string
}

export default function SellerSocialPage() {
  const [listings, setListings] = useState<Listing[]>([])
  const [posts, setPosts] = useState<PushPost[]>([])
  const [storeAvailable, setStoreAvailable] = useState<boolean | null>(null)
  const [pinterestConnected, setPinterestConnected] = useState<boolean | null>(null)
  const [pinterestState, setPinterestState] = useState<string | null>(null)
  const [sellerId, setSellerId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([
      fetch("/api/seller/products", { cache: "no-store" }).then((r) => r.json()),
      fetch("/api/seller/social", { cache: "no-store" }).then((r) => r.json()),
      fetch("/api/seller/shell", { cache: "no-store" }).then((r) => r.json()).catch(() => null),
    ])
      .then(([products, social, shell]) => {
        if (products?.error) throw new Error(products.error)
        setListings(Array.isArray(products?.products) ? products.products : [])
        if (social && !social.error) {
          setPosts(Array.isArray(social.posts) ? social.posts : [])
          setStoreAvailable(Boolean(social.recordStoreAvailable))
          setPinterestConnected(Boolean(social.pinterest?.connected))
          setPinterestState(
            social.pinterest?.state ??
              (social.pinterest?.connected ? "connected" : "not_configured"),
          )
        } else {
          setStoreAvailable(false)
        }
        if (shell?.seller?.id) setSellerId(String(shell.seller.id))
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load social push"))
      .finally(() => setLoading(false))
  }, [])

  if (loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Social Push"
        description="Promote a listing once and push it out — every post links back to your product on All About Pawz, with the network and your seller attribution on the link."
      />

      {/* The page's own navigation: every surface on this page is a
          child of Social Push, and each one is reachable from here —
          the tree is the navigation, on the page as in the sidebar. */}
      <nav
        aria-label="Social Push sections"
        className="sticky top-3 z-10 flex gap-1 overflow-x-auto rounded-xl border bg-card p-1.5 text-sm shadow-sm"
      >
        {[
          ["#push", "Push a listing"],
          ["#history", "Push history"],
          ["#accounts", "Accounts"],
          ["#composer", "Composer"],
          ["#calendar", "Calendar"],
          ["#posts", "Posts"],
          ["#schedule", "Schedule"],
        ].map(([href, label]) => (
          <a
            key={href}
            href={href}
            className="rounded-lg px-3 py-1.5 font-medium whitespace-nowrap text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {label}
          </a>
        ))}
      </nav>

      {error ? (
        <SellerEmptyState icon={Share2} title="Social push could not load" description={error} />
      ) : (
        <>
          <section className="rounded-xl border bg-card p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Pin className="h-4 w-4" /> Pinterest connection
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {pinterestState === "expired"
                ? "The platform's Pinterest connection has expired, so pins can't be pushed right now — an admin needs to reconnect it. Share buttons and copy-link still work — they open each network's own flow."
                : pinterestState === "unreachable"
                  ? "Pinterest couldn't be reached just now, so pins can't be pushed. Share buttons and copy-link still work — they open each network's own flow."
                  : pinterestConnected
                    ? "Pinterest is connected for the platform — use Push pin on any listing below to publish it to a board."
                    : "Pinterest isn't connected for the platform yet, so pins can't be pushed from here. Share buttons and copy-link still work — they open each network's own flow."}
            </p>
          </section>

          <section id="push" className="scroll-mt-24 space-y-3">
            <h2 className="text-sm font-semibold">Your listings</h2>
            {listings.length === 0 ? (
              <SellerEmptyState
                icon={Share2}
                title="No listings to promote yet"
                description="Listings you create appear here with their share and Pinterest push controls."
              />
            ) : (
              listings.map((l) => (
                <div
                  key={l.id}
                  className="flex flex-wrap items-start justify-between gap-3 rounded-xl border bg-card p-4"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{l.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {l.slug ? `/products/${l.slug}` : "No public URL yet"}
                    </p>
                  </div>
                  <SellerSocialShare
                    listingId={l.id}
                    title={l.name}
                    slug={l.slug}
                    imageUrl={l.image}
                    sellerId={sellerId}
                  />
                </div>
              ))
            )}
          </section>

          <section id="history" className="scroll-mt-24 space-y-3">
            <h2 className="text-sm font-semibold">Push history</h2>
            {storeAvailable === false ? (
              <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
                The push record store has not been applied to the database yet, so history
                can&apos;t be shown. Pins you publish are still live on Pinterest — their
                records are pending until the store is applied.
              </p>
            ) : posts.length === 0 ? (
              <SellerEmptyState
                icon={Pin}
                title="No pushes recorded yet"
                description="Every Pinterest push you make is recorded here with its live pin link."
              />
            ) : (
              <ul className="divide-y rounded-xl border bg-card">
                {posts.map((post) => (
                  <li key={post.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                    <span className="capitalize">{post.network}</span>
                    <span className={post.status === "published" ? "text-green-800" : "text-red-700"}>
                      {post.status}
                    </span>
                    <span className="text-muted-foreground">
                      {new Date(post.created_at).toLocaleString()}
                    </span>
                    {post.external_url && (
                      <a
                        href={post.external_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium underline"
                      >
                        View post <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
          <div id="accounts" className="scroll-mt-24">
            <SellerSocialAccounts />
          </div>
      <div id="composer" className="scroll-mt-24">
        <SellerSocialComposer />
      </div>
      <div id="calendar" className="scroll-mt-24">
        <SellerSocialCalendar />
      </div>
      <div id="posts" className="scroll-mt-24">
        <SellerSocialPosts />
      </div>
      <div id="schedule" className="scroll-mt-24">
        <SellerSocialSchedule />
      </div>
    </div>
  )
}
