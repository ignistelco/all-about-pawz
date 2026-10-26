'use client'

import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import {
  BarChart3, CalendarDays, Check, ClipboardList, ExternalLink, Eye,
  FileText, Hash, Loader2, Pin, Plus, Send, Settings2, Share2, Users,
} from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { SellerSocialShare } from "@/components/pawz/seller/SellerSocialShare"
import { SellerSocialComposer } from "@/components/pawz/seller/SellerSocialComposer"
import { SellerSocialCalendar } from "@/components/pawz/seller/SellerSocialCalendar"
import { SellerSocialPosts } from "@/components/pawz/seller/SellerSocialPosts"
import { SellerSocialSchedule } from "@/components/pawz/seller/SellerSocialSchedule"
import { cn } from "@/lib/utils"

// ---------------------------------------------------------------------------
// /seller/social — Social Push, converted from the owner's supplied
// design (the Metricool screens he handed over): a rail on the left
// (Summary, the networks, then Reporting / Reports / Hashtag Tracker /
// Brand settings), and the selected surface in the main pane — the
// Analytics summary with its connect banner and the three panels, a
// per-network connect pane in the design's connect layout, the Manage
// connections grid, and the planning / push / reporting surfaces.
// Every number and state is the seller's real data: connected accounts
// and platform setup from /api/seller/social/{accounts,platforms},
// recorded posts from /api/seller/social/posts, push history and the
// platform Pinterest state from /api/seller/social. A network whose
// app setup an admin has not completed says so — nothing is faked.
// ---------------------------------------------------------------------------

type Listing = { id: string; name: string; slug: string | null; image: string | null }
type PushPost = { id: string; network: string; listing_id: string | null; external_url: string | null; status: string; created_at: string }
type Account = { id: string; platform: string; display_name: string | null; handle: string | null; status: string; access_status: string }
type Platform = { id: string; label: string; capability: string; connectKind: string; configured: boolean }
type ModulePost = { id: string; body: string | null; status: string; scheduled_at: string | null; created_at: string; social_post_targets?: { platform: string; status?: string }[] }

type View =
  | { kind: "summary" }
  | { kind: "network"; id: string }
  | { kind: "connections" }
  | { kind: "planning" }
  | { kind: "push" }
  | { kind: "reporting" }
  | { kind: "reports" }
  | { kind: "hashtags" }
  | { kind: "brand" }

const viewKey = (v: View) => (v.kind === "network" ? `network:${v.id}` : v.kind)

// The tree's seven account networks, in the rail's order.
const RAIL_NETWORKS = ["instagram", "facebook", "tiktok", "youtube", "pinterest", "x", "linkedin"]

// Brand colors for the connection buttons and network medallions,
// from the design's Manage connections grid.
const BRAND: Record<string, { bg: string; text: string; name: string }> = {
  facebook: { bg: "#1877F2", text: "#ffffff", name: "Facebook page" },
  instagram: { bg: "#E1306C", text: "#ffffff", name: "Instagram professional account" },
  threads: { bg: "#000000", text: "#ffffff", name: "Threads account" },
  whatsapp: { bg: "#25D366", text: "#ffffff", name: "WhatsApp business number" },
  tiktok: { bg: "#000000", text: "#ffffff", name: "TikTok account" },
  youtube: { bg: "#FF0000", text: "#ffffff", name: "YouTube channel" },
  google_business: { bg: "#4285F4", text: "#ffffff", name: "Google Business Profile" },
  x: { bg: "#000000", text: "#ffffff", name: "Twitter / X account" },
  linkedin: { bg: "#0A66C2", text: "#ffffff", name: "LinkedIn account" },
  reddit: { bg: "#FF4500", text: "#ffffff", name: "Reddit account" },
  pinterest: { bg: "#E60023", text: "#ffffff", name: "Pinterest account" },
  wordpress: { bg: "#21759B", text: "#ffffff", name: "WordPress site" },
  wordpress_self: { bg: "#21759B", text: "#ffffff", name: "WordPress site" },
  bluesky: { bg: "#0285FF", text: "#ffffff", name: "Bluesky account" },
  telegram: { bg: "#229ED9", text: "#ffffff", name: "Telegram channel" },
  discord: { bg: "#5865F2", text: "#ffffff", name: "Discord channel" },
  slack: { bg: "#4A154B", text: "#ffffff", name: "Slack workspace" },
  shopify: { bg: "#96BF48", text: "#ffffff", name: "Shopify store" },
  snapchat: { bg: "#E8E100", text: "#17191c", name: "Snapchat account" },
  messages: { bg: "#7A9B76", text: "#ffffff", name: "Messages" },
}
const brandOf = (id: string) => BRAND[id] ?? { bg: "#17191c", text: "#ffffff", name: id }

export default function SellerSocialPage() {
  const router = useRouter()
  const [view, setView] = useState<View>({ kind: "summary" })
  const [listings, setListings] = useState<Listing[]>([])
  const [history, setHistory] = useState<PushPost[]>([])
  const [storeAvailable, setStoreAvailable] = useState<boolean | null>(null)
  const [pinterestState, setPinterestState] = useState<string | null>(null)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [platforms, setPlatforms] = useState<Platform[]>([])
  const [posts, setPosts] = useState<ModulePost[]>([])
  const [sellerId, setSellerId] = useState<string | null>(null)
  const [storeName, setStoreName] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState("")
  const [forms, setForms] = useState<Record<string, Record<string, string>>>({})

  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const v = q.get("view")
    if (v === "connections") setView({ kind: "connections" })
    else if (v === "planning") setView({ kind: "planning" })
    else if (v === "push") setView({ kind: "push" })
    else if (v === "reporting") setView({ kind: "reporting" })
    else if (v === "reports") setView({ kind: "reports" })
    else if (v && v.startsWith("network:")) setView({ kind: "network", id: v.slice(8) })
    if (q.get("connected")) setNotice(`Connected: ${q.get("connected")}`)
    if (q.get("error")) setNotice(q.get("error") ?? "")
  }, [])

  const load = useCallback(() => {
    Promise.all([
      fetch("/api/seller/products", { cache: "no-store" }).then((r) => r.json()),
      fetch("/api/seller/social", { cache: "no-store" }).then((r) => r.json()),
      fetch("/api/seller/social/accounts").then((r) => r.json()),
      fetch("/api/seller/social/platforms").then((r) => r.json()),
      fetch("/api/seller/social/posts").then((r) => r.json()),
      fetch("/api/seller/shell", { cache: "no-store" }).then((r) => r.json()).catch(() => null),
    ])
      .then(([products, social, acc, plat, modPosts, shell]) => {
        // A failed read THROWS (the render below rethrows it to the
        // seller error boundary). It is never restated as a fact about
        // the store: this page used to answer ANY social-read failure
        // with storeAvailable=false — "the publishing module store is
        // not available yet" — a disguised failure dressed as a state,
        // and it swallowed the accounts/platforms/posts failures into
        // empty lists that read as "nothing connected, nothing posted".
        if (products?.error) throw new Error(products.error)
        if (!social || social.error) throw new Error(social?.error || "Failed to load social push")
        if (acc?.error) throw new Error(acc.error)
        if (plat?.error) throw new Error(plat.error)
        if (modPosts?.error) throw new Error(modPosts.error)
        setListings(Array.isArray(products?.products) ? products.products : [])
        setHistory(Array.isArray(social.posts) ? social.posts : [])
        setStoreAvailable(Boolean(social.recordStoreAvailable))
        setPinterestState(social.pinterest?.state ?? (social.pinterest?.connected ? "connected" : "not_configured"))
        setAccounts(Array.isArray(acc?.accounts) ? acc.accounts : [])
        setPlatforms(Array.isArray(plat?.platforms) ? plat.platforms : [])
        setPosts(Array.isArray(modPosts?.posts) ? modPosts.posts : [])
        if (shell?.seller?.id) setSellerId(String(shell.seller.id))
        if (shell?.seller?.name) setStoreName(String(shell.seller.name))
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load social push"))
      .finally(() => setLoading(false))
  }, [])
  useEffect(() => { load() }, [load])

  const go = (v: View) => {
    setView(v)
    const key = viewKey(v)
    const url = key === "summary" ? "/seller/social" : `/seller/social?view=${encodeURIComponent(key)}`
    // Router replace (not history.replaceState) so the shell's
    // section bar re-reads the query and lights the right child.
    router.replace(url, { scroll: false })
  }

  const platformById = useMemo(() => new Map(platforms.map((p) => [p.id, p])), [platforms])
  const accountByPlatform = useMemo(() => {
    const m = new Map<string, Account>()
    for (const a of accounts) if (!m.has(a.platform)) m.set(a.platform, a)
    return m
  }, [accounts])

  const publishedCount = posts.filter((p) => p.status === "published").length
  const scheduledCount = posts.filter((p) => p.status === "scheduled").length

  const set = (pid: string, k: string, v: string) => setForms((f) => ({ ...f, [pid]: { ...(f[pid] ?? {}), [k]: v } }))
  const submitCreds = async (p: Platform) => {
    const kind = p.connectKind === "handoff" ? "handoff" : p.connectKind
    const res = await fetch("/api/seller/social/connect/credentials", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, platform: p.id, ...(forms[p.id] ?? {}) }) })
    const j = await res.json().catch(() => ({}))
    setNotice(res.ok ? `${p.label}: connected` : `${p.label}: ${j.error ?? "connect failed"}`)
    if (res.ok) load()
  }
  const disconnect = async (a: Account) => {
    const res = await fetch(`/api/seller/social/accounts/${a.id}`, { method: "DELETE" })
    setNotice(res.ok ? `${a.platform}: disconnected` : `${a.platform}: disconnect failed`)
    if (res.ok) load()
  }

  if (loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }
  if (error) {
    // No designed failure wall: a failed read throws to the seller
    // segment's error boundary, inside the intact shell.
    throw new Error(error)
  }

  const railItem = (
    key: string,
    label: string,
    icon: React.ReactNode,
    active: boolean,
    onClick: () => void,
    dark = false,
  ) => (
    <button
      key={key}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors",
        dark
          ? "bg-[#241019] font-medium text-white"
          : active
            ? "bg-muted font-medium text-foreground"
            : "text-foreground/80 hover:bg-muted/60",
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  )

  return (
    <div className="flex items-start gap-6">
      {/* The rail — Summary, the networks, then the module's sections,
          in the design's order. */}
      <aside className="sticky top-4 hidden w-60 shrink-0 space-y-1 self-start md:block" aria-label="Social Push sections">
        {railItem("summary", "Summary", <ClipboardList className="h-4 w-4" />, view.kind === "summary", () => go({ kind: "summary" }), view.kind === "summary")}
        <div className="pt-2">
          {RAIL_NETWORKS.map((id) => {
            const p = platformById.get(id)
            const a = accountByPlatform.get(id)
            const b = brandOf(id)
            return (
              <div key={id} className={cn("flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm", view.kind === "network" && view.id === id ? "bg-muted font-medium" : "")}>
                <span className="flex h-5 w-5 items-center justify-center rounded text-[11px] font-bold text-white" style={{ backgroundColor: b.bg, color: b.text }}>
                  {(p?.label ?? id).charAt(0)}
                </span>
                <button onClick={() => go({ kind: "network", id })} className="min-w-0 flex-1 truncate text-left">
                  {p?.label?.replace(/ Pages$/, "") ?? id}
                </button>
                {a ? (
                  <Check className="h-4 w-4 shrink-0 text-green-700" aria-label="Connected" />
                ) : (
                  <button onClick={() => go({ kind: "network", id })} aria-label={`Connect ${p?.label ?? id}`} className="shrink-0 rounded-full border p-0.5 text-muted-foreground hover:text-foreground">
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )
          })}
        </div>
        <button onClick={() => go({ kind: "connections" })} className="mt-1 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium hover:bg-muted">
          <Plus className="h-3.5 w-3.5" /> More connections
        </button>
        <div className="border-t pt-2">
          {railItem("planning", "Planning", <Send className="h-4 w-4" />, view.kind === "planning", () => go({ kind: "planning" }))}
          {railItem("push", "Push a listing", <Pin className="h-4 w-4" />, view.kind === "push", () => go({ kind: "push" }))}
        </div>
        <div className="border-t pt-2">
          {railItem("reporting", "Reporting", <BarChart3 className="h-4 w-4" />, view.kind === "reporting", () => go({ kind: "reporting" }))}
          {railItem("reports", "Reports", <FileText className="h-4 w-4" />, view.kind === "reports", () => go({ kind: "reports" }))}
          {railItem("hashtags", "Hashtag Tracker", <Hash className="h-4 w-4" />, view.kind === "hashtags", () => go({ kind: "hashtags" }))}
          {railItem("brand", "Brand settings", <Settings2 className="h-4 w-4" />, view.kind === "brand", () => go({ kind: "brand" }))}
        </div>
      </aside>

      <div className="min-w-0 flex-1 space-y-6">
        {notice && <p className="rounded-lg border bg-card px-4 py-2 text-sm">{notice}</p>}

        {view.kind === "summary" && (
          <>
            <h1 className="text-2xl font-bold">Analytics</h1>
            <section className="rounded-2xl border border-[#c9ccf2] bg-[#e6e7f8] p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold">Understand what works and make data-driven decisions</h2>
                  <p className="mt-1 text-sm text-foreground/70">
                    Analyze your community, the reach of your posts and your ad campaigns from a single dashboard.
                  </p>
                </div>
                <button onClick={() => go({ kind: "connections" })} className="rounded-lg border border-border bg-white px-4 py-2 text-sm font-medium text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5">
                  Connect social networks
                </button>
              </div>
            </section>

            <div className="grid gap-8 lg:grid-cols-3">
              <div>
                <h3 className="font-medium">How your community grows</h3>
                <p className="mt-1 text-sm text-muted-foreground">Track the evolution of your followers across all your networks from one place.</p>
                <div className="relative mt-4 rounded-xl border bg-card p-4 shadow-sm">
                  <p className="text-xs font-medium text-muted-foreground">Audience — connected networks</p>
                  {accounts.length === 0 ? (
                    <p className="mt-3 text-sm text-muted-foreground">No networks connected yet.</p>
                  ) : (
                    <ul className="mt-3 space-y-2">
                      {accounts.slice(0, 4).map((a) => (
                        <li key={a.id} className="flex items-center justify-between text-sm">
                          <span className="capitalize">{a.platform}</span>
                          <span className="text-muted-foreground">{a.display_name ?? a.handle ?? a.status}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <span className="absolute -bottom-3 left-4 rounded-lg bg-background px-2.5 py-1 text-xs shadow">
                    Accounts <strong>{accounts.length}</strong> connected
                  </span>
                </div>
              </div>

              <div>
                <h3 className="font-medium">The real reach of your posts</h3>
                <p className="mt-1 text-sm text-muted-foreground">Discover the reach of your posts on each network and which content performs best.</p>
                <div className="relative mt-4 rounded-xl border bg-card p-4 shadow-sm">
                  <p className="text-xs font-medium text-muted-foreground">Recent posts — all networks</p>
                  {posts.length === 0 ? (
                    <p className="mt-3 text-sm text-muted-foreground">No posts recorded yet — compose your first one in Planning.</p>
                  ) : (
                    <ul className="mt-3 space-y-2">
                      {posts.slice(0, 3).map((p) => (
                        <li key={p.id} className="flex items-center justify-between gap-2 text-sm">
                          <span className="min-w-0 truncate">{(p.body ?? "Post").slice(0, 42)}</span>
                          <span className="shrink-0 capitalize text-muted-foreground">{(p.social_post_targets ?? []).map((t) => t.platform).join(", ") || p.status}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <span className="absolute -bottom-3 left-4 rounded-lg bg-background px-2.5 py-1 text-xs shadow">
                    Published <strong>{publishedCount}</strong> · Scheduled <strong>{scheduledCount}</strong>
                  </span>
                </div>
              </div>

              <div>
                <h3 className="font-medium">Your ad campaigns, at a glance</h3>
                <p className="mt-1 text-sm text-muted-foreground">Analyze the performance of your ads on all platforms without switching screens.</p>
                <div className="relative mt-4 rounded-xl border bg-card p-4 shadow-sm">
                  <p className="text-xs font-medium text-muted-foreground">Campaigns — Ad Center</p>
                  <ul className="mt-3 space-y-2 text-sm">
                    <li className="flex items-center justify-between"><span>Marketplace campaigns</span><a href="/seller/advertising" className="font-medium underline">Open</a></li>
                    <li className="flex items-center justify-between"><span>Ad Center</span><a href="/ads" className="font-medium underline">Open</a></li>
                  </ul>
                  <span className="absolute -bottom-3 left-4 rounded-lg bg-background px-2.5 py-1 text-xs shadow">
                    Spend and delivery live in the <strong>Ad Center</strong>
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2 text-sm text-muted-foreground">
              <Users className="h-4 w-4" />
              <span>{accounts.length} of {platforms.length} networks connected · {posts.length} posts recorded · {history.length} listing pushes on record.</span>
            </div>
          </>
        )}

        {view.kind === "network" && (
          <NetworkPane
            key={view.id}
            platform={platformById.get(view.id)}
            platformId={view.id}
            account={accountByPlatform.get(view.id)}
            posts={posts.filter((p) => (p.social_post_targets ?? []).some((t) => t.platform === view.id))}
            pinterestState={view.id === "pinterest" ? pinterestState : null}
            forms={forms}
            set={set}
            submitCreds={submitCreds}
            disconnect={disconnect}
            goConnections={() => go({ kind: "connections" })}
          />
        )}

        {view.kind === "connections" && (
          <>
            <h1 className="text-2xl font-bold">Manage connections</h1>
            {storeAvailable === false && (
              <p className="text-sm text-muted-foreground">The publishing module store is not available yet, so accounts can&apos;t be connected yet.</p>
            )}
            <div className="grid gap-x-6 gap-y-7 sm:grid-cols-2 lg:grid-cols-3">
              {platforms.map((p) => {
                const b = brandOf(p.id)
                const a = accountByPlatform.get(p.id)
                return (
                  <div key={p.id}>
                    <p className="mb-2 flex items-center gap-2 text-sm font-medium">
                      <span className="flex h-5 w-5 items-center justify-center rounded text-[11px] font-bold" style={{ backgroundColor: b.bg, color: b.text }}>{p.label.charAt(0)}</span>
                      {p.label}
                    </p>
                    {a ? (
                      <button onClick={() => go({ kind: "network", id: p.id })} className="w-full rounded-lg bg-[#f3f6d8] px-4 py-3 text-left text-sm font-medium text-foreground">
                        Connected — {a.display_name ?? a.handle ?? "account"} · manage
                      </button>
                    ) : p.configured && p.connectKind === "oauth" && p.id !== "shopify" ? (
                      <a href={`/api/seller/social/connect/${p.id}`} className="block w-full rounded-lg px-4 py-3 text-sm font-medium" style={{ backgroundColor: b.bg, color: b.text }}>
                        Connect a {b.name.charAt(0).toLowerCase() + b.name.slice(1)}
                      </a>
                    ) : (
                      <button onClick={() => go({ kind: "network", id: p.id })} className="w-full rounded-lg px-4 py-3 text-left text-sm font-medium" style={{ backgroundColor: b.bg, color: b.text }}>
                        Connect a {b.name.charAt(0).toLowerCase() + b.name.slice(1)}
                        {!p.configured && <span className="block text-xs font-normal opacity-80">Admin setup needed</span>}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </>
        )}

        {view.kind === "planning" && (
          <div className="space-y-8">
            <SellerSocialComposer />
            <div className="border-t pt-6">
              <SellerSocialCalendar />
            </div>
            <div className="border-t pt-6">
              <SellerSocialSchedule />
            </div>
          </div>
        )}

        {view.kind === "push" && (
          <div className="space-y-6">
            <h1 className="text-2xl font-bold">Push a listing</h1>
            <section className="rounded-xl border bg-card p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold"><Pin className="h-4 w-4" /> Pinterest connection</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                {pinterestState === "expired"
                  ? "The platform's Pinterest connection has expired, so pins can't be pushed right now — an admin needs to reconnect it. Share buttons and copy-link still work — they open each network's own flow."
                  : pinterestState === "unreachable"
                    ? "Pinterest couldn't be reached just now, so pins can't be pushed. Share buttons and copy-link still work — they open each network's own flow."
                    : pinterestState === "connected"
                      ? "Pinterest is connected for the platform — use Push pin on any listing below to publish it to a board."
                      : "Pinterest isn't connected for the platform yet, so pins can't be pushed from here. Share buttons and copy-link still work — they open each network's own flow."}
              </p>
            </section>
            {listings.length === 0 ? (
              <SellerEmptyState icon={Share2} title="No listings to promote yet" description="Listings you create appear here with their share and Pinterest push controls." />
            ) : (
              listings.map((l) => (
                <div key={l.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border bg-card p-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{l.name}</p>
                    <p className="text-xs text-muted-foreground">{l.slug ? `/products/${l.slug}` : "No public URL yet"}</p>
                  </div>
                  <SellerSocialShare listingId={l.id} title={l.name} slug={l.slug} imageUrl={l.image} sellerId={sellerId} />
                </div>
              ))
            )}
          </div>
        )}

        {view.kind === "reporting" && (
          <div className="space-y-6">
            <h1 className="text-2xl font-bold">Reporting</h1>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                ["Posts recorded", posts.length],
                ["Published", publishedCount],
                ["Scheduled", scheduledCount],
                ["Listing pushes", history.length],
              ].map(([label, n]) => (
                <div key={label as string} className="rounded-xl border bg-card p-4">
                  <p className="text-2xl font-bold">{n as number}</p>
                  <p className="text-sm text-muted-foreground">{label as string}</p>
                </div>
              ))}
            </div>
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <Eye className="mt-0.5 h-4 w-4 shrink-0" />
              Impressions, clicks, and revenue per post are read from each network — they appear here as your connected networks report them. Until a network is connected and reporting, the counts above are your recorded publishing activity.
            </p>
            <SellerSocialPosts />
          </div>
        )}

        {view.kind === "reports" && (
          <div className="space-y-4">
            <h1 className="text-2xl font-bold">Reports</h1>
            <h2 className="text-sm font-semibold">Push history</h2>
            {storeAvailable === false ? (
              <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
                The push record store has not been applied to the database yet, so history can&apos;t be shown. Pins you publish are still live on Pinterest — their records are pending until the store is applied.
              </p>
            ) : history.length === 0 ? (
              <SellerEmptyState icon={Pin} title="No pushes recorded yet" description="Every Pinterest push you make is recorded here with its live pin link." />
            ) : (
              <ul className="divide-y rounded-xl border bg-card">
                {history.map((post) => (
                  <li key={post.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                    <span className="capitalize">{post.network}</span>
                    <span className={post.status === "published" ? "text-green-800" : "text-amber-800"}>{post.status}</span>
                    <span className="text-muted-foreground">{new Date(post.created_at).toLocaleString()}</span>
                    {post.external_url && (
                      <a href={post.external_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium underline">
                        View post <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {view.kind === "hashtags" && (
          <div className="space-y-4">
            <h1 className="text-2xl font-bold">Hashtag Tracker</h1>
            <SellerEmptyState
              icon={Hash}
              title="No hashtags tracked yet"
              description="Hashtag reach is read from your connected networks. Connect a network and publish with hashtags — tracked tags and their reach will collect here."
            />
            <button onClick={() => go({ kind: "connections" })} className="rounded-lg border border-border bg-white px-4 py-2 text-sm font-medium text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5">
              Connect social networks
            </button>
          </div>
        )}

        {view.kind === "brand" && (
          <div className="space-y-4">
            <h1 className="text-2xl font-bold">Brand settings</h1>
            <section className="max-w-xl space-y-3 rounded-xl border bg-card p-5">
              <p className="text-sm"><span className="text-muted-foreground">Store name on posts:</span> <strong>{storeName ?? "Your store"}</strong></p>
              <p className="text-sm text-muted-foreground">
                Every post and pin links back to your product on All About Pawz with your seller attribution on the link — that attribution is set by your store identity, not per post.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <a href="/seller/settings/company" className="rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted">Company info</a>
                <a href="/seller/settings/profile" className="rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted">Profile settings</a>
              </div>
            </section>
          </div>
        )}

        {/* Mobile section switcher — the rail is desktop; on small
            screens the same destinations ride a select-free chip row. */}
        <nav className="flex flex-wrap gap-1.5 border-t pt-4 md:hidden" aria-label="Social Push sections">
          {[
            ["Summary", { kind: "summary" } as View],
            ["Connections", { kind: "connections" } as View],
            ["Planning", { kind: "planning" } as View],
            ["Push", { kind: "push" } as View],
            ["Reporting", { kind: "reporting" } as View],
            ["Reports", { kind: "reports" } as View],
          ].map(([label, v]) => (
            <button key={label as string} onClick={() => go(v as View)} className="rounded-full border px-3 py-1.5 text-[13px] font-medium">
              {label as string}
            </button>
          ))}
        </nav>
      </div>
    </div>
  )
}

// The per-network connect pane, in the design's connect layout: a
// medallion, the connect title, and the option card(s). Instagram
// carries the design's two-card layout (the inbox note and the
// recommended Connect-via-Facebook card, which is the real Meta
// OAuth start). Other networks get the single recommended card;
// credential platforms get their real credential form.
function NetworkPane({
  platform, platformId, account, posts, pinterestState, forms, set, submitCreds, disconnect, goConnections,
}: {
  platform: Platform | undefined
  platformId: string
  account: Account | undefined
  posts: ModulePost[]
  pinterestState: string | null
  forms: Record<string, Record<string, string>>
  set: (pid: string, k: string, v: string) => void
  submitCreds: (p: Platform) => void
  disconnect: (a: Account) => void
  goConnections: () => void
}) {
  const b = brandOf(platformId)
  const label = platform?.label ?? platformId
  const inputCls = "w-full rounded-lg border bg-background px-3 py-2 text-sm"

  return (
    <div className="space-y-6">
      <div className="flex flex-col items-center pt-2 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-2xl text-2xl font-bold" style={{ backgroundColor: b.bg, color: b.text }}>
          {label.charAt(0)}
        </span>
        <h1 className="mt-4 text-2xl font-bold">Connect {label} account</h1>
        <p className="mt-1 text-sm text-muted-foreground">Select how you would like to connect your account</p>
      </div>

      {account ? (
        <section className="mx-auto max-w-xl space-y-3 rounded-xl border bg-card p-5">
          <p className="flex items-center gap-2 font-medium"><Check className="h-4 w-4 text-green-700" /> Connected</p>
          <p className="text-sm">{account.display_name ?? account.handle ?? label} · <span className="text-muted-foreground">{account.access_status === "refresh_failed" ? "Token refresh failed — reconnect" : account.status}</span></p>
          <div className="flex flex-wrap gap-2">
            {platform?.configured && platform.connectKind === "oauth" && platformId !== "shopify" && (
              <a href={`/api/seller/social/connect/${platformId}`} className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground">Reconnect</a>
            )}
            <button onClick={() => disconnect(account)} className="rounded-lg border px-3 py-1.5 text-sm">Disconnect</button>
          </div>
        </section>
      ) : !platform ? (
        <p className="text-center text-sm text-muted-foreground">Loading this network…</p>
      ) : platformId === "instagram" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="relative rounded-xl border bg-card p-5 pt-7">
            <span className="absolute -top-3 left-1/2 flex h-7 w-7 -translate-x-1/2 items-center justify-center rounded-full text-xs font-bold" style={{ backgroundColor: b.bg, color: b.text }}>IG</span>
            <div className="rounded-lg border border-[#c9ccf2] bg-[#e6e7f8] p-4 text-sm">
              <p>Inbox is only available when connecting your Instagram account via Facebook.</p>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">Instagram publishing on this platform runs through your Facebook Page — the card on the right is the connection that carries it.</p>
          </section>
          <section className="relative rounded-xl border bg-card pt-7">
            <span className="absolute -top-3 left-1/2 flex h-7 w-7 items-center justify-center rounded-full bg-[#1877F2] text-xs font-bold text-white">f</span>
            <div className="px-5 pb-4">
              <span className="rounded-full bg-[#e6e7f8] px-2.5 py-0.5 text-xs font-medium">☆ Recommended</span>
              <h2 className="mt-2 font-semibold">Connect via Facebook</h2>
              <p className="text-sm text-muted-foreground">Full access</p>
              <p className="mt-2 flex items-start gap-1.5 text-sm"><Check className="mt-0.5 h-4 w-4 shrink-0 text-green-700" /> You have access to all Instagram features we offer</p>
              <p className="mt-3 text-sm">You need to link your Instagram to a Facebook page.</p>
            </div>
            <div className="border-t px-5 py-3 text-center">
              {platform.configured ? (
                <a href={`/api/seller/social/connect/instagram`} className="font-medium">Connect</a>
              ) : (
                <span className="text-sm text-muted-foreground">Admin setup needed — the Meta app keys are not on the platform yet.</span>
              )}
            </div>
          </section>
        </div>
      ) : (
        <section className="mx-auto max-w-xl rounded-xl border bg-card">
          <div className="px-5 py-4">
            <span className="rounded-full bg-[#e6e7f8] px-2.5 py-0.5 text-xs font-medium">☆ Recommended</span>
            <h2 className="mt-2 font-semibold">Connect {label}</h2>
            <p className="text-sm text-muted-foreground">
              {platform.capability === "user_handoff"
                ? "This platform has no posting API — posts are prepared here and finished in its app."
                : platform.capability === "messaging"
                  ? "Messaging only — sends to opted-in customers, not a feed."
                  : platform.capability === "store_content"
                    ? "Publishes store content (products, posts, pages) — not a social feed."
                    : "Full access — publish, schedule, and read your posts from here."}
            </p>
          </div>
          <div className="border-t px-5 py-3">
            {!platform.configured ? (
              <p className="text-center text-sm text-muted-foreground">Admin setup needed — your admin hasn&apos;t added this platform&apos;s keys yet.</p>
            ) : platform.connectKind === "oauth" ? (
              platformId === "shopify" ? (
                <div className="flex gap-2">
                  <input placeholder="your-shop.myshopify.com" className={inputCls} value={forms[platformId]?.shop ?? ""} onChange={(e) => set(platformId, "shop", e.target.value)} />
                  <a className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground" href={`/api/seller/social/connect/shopify?shop=${encodeURIComponent(forms[platformId]?.shop ?? "")}`}>Connect</a>
                </div>
              ) : (
                <p className="text-center"><a href={`/api/seller/social/connect/${platformId}`} className="font-medium">Connect</a></p>
              )
            ) : platform.connectKind === "whatsapp" ? (
              <p className="text-center"><button onClick={() => submitCreds(platform)} className="font-medium">Connect business number</button></p>
            ) : (
              <form onSubmit={(e) => { e.preventDefault(); submitCreds(platform) }} className="space-y-2">
                {platform.connectKind === "bluesky" && <>
                  <input required placeholder="handle.bsky.social" className={inputCls} value={forms[platformId]?.handle ?? ""} onChange={(e) => set(platformId, "handle", e.target.value)} />
                  <input required type="password" placeholder="App password" className={inputCls} value={forms[platformId]?.appPassword ?? ""} onChange={(e) => set(platformId, "appPassword", e.target.value)} />
                </>}
                {platform.connectKind === "wordpress_self" && <>
                  <input required placeholder="https://your-site.com" className={inputCls} value={forms[platformId]?.siteUrl ?? ""} onChange={(e) => set(platformId, "siteUrl", e.target.value)} />
                  <input required placeholder="WordPress username" className={inputCls} value={forms[platformId]?.username ?? ""} onChange={(e) => set(platformId, "username", e.target.value)} />
                  <input required type="password" placeholder="Application password" className={inputCls} value={forms[platformId]?.appPassword ?? ""} onChange={(e) => set(platformId, "appPassword", e.target.value)} />
                </>}
                {platform.connectKind === "telegram" && <input required placeholder="Channel @username or chat ID" className={inputCls} value={forms[platformId]?.chat ?? ""} onChange={(e) => set(platformId, "chat", e.target.value)} />}
                {platform.connectKind === "discord" && <input required placeholder="Channel ID" className={inputCls} value={forms[platformId]?.channelId ?? ""} onChange={(e) => set(platformId, "channelId", e.target.value)} />}
                {(platform.connectKind === "handoff" || platform.connectKind === "operator_bot") && <input required placeholder="Username / handle" className={inputCls} value={forms[platformId]?.handle ?? ""} onChange={(e) => set(platformId, "handle", e.target.value)} />}
                <p className="text-center"><button type="submit" className="font-medium">Connect</button></p>
              </form>
            )}
          </div>
        </section>
      )}

      {platformId === "pinterest" && pinterestState && (
        <section className="mx-auto max-w-xl rounded-xl border bg-card p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><Pin className="h-4 w-4" /> Platform Pinterest (listing push)</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {pinterestState === "expired"
              ? "The platform's own Pinterest connection — the one listing pins are pushed through — has expired. An admin reconnects it; your share buttons keep working in the meantime."
              : pinterestState === "connected"
                ? "The platform's Pinterest connection is live — listing pins push from the Push a listing surface."
                : "The platform's Pinterest connection is not live right now — listing pins can't be pushed until an admin reconnects it."}
          </p>
        </section>
      )}

      <section className="mx-auto max-w-xl">
        <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold"><CalendarDays className="h-4 w-4" /> Recent posts on {label}</h2>
        {posts.length === 0 ? (
          <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">No posts on this network yet.</p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {posts.slice(0, 5).map((p) => (
              <li key={p.id} className="px-4 py-3 text-sm">
                <span className="font-medium capitalize">{p.status}</span>{" "}
                <span className="text-muted-foreground">{new Date(p.scheduled_at ?? p.created_at).toLocaleString()}</span>
                <span className="block truncate">{(p.body ?? "").slice(0, 90)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-center text-sm">
          <button onClick={goConnections} className="underline">Manage all connections</button>
        </p>
      </section>
    </div>
  )
}
