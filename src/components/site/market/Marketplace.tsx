"use client"

// ---------------------------------------------------------------------------
// Marketplace — the /shop marketplace landing (Task 2, 2026-10-20).
//
// The page carries BOTH design scopes (`pawz-landing pawz-market`): the
// entire landing design system resolves from landing.css, and market.css
// adds the marketplace layer ported from the uploaded comp's FINAL state
// (utility bar → market header with inline global search → hero → intent →
// shop-by-animal → Pawzsly story → triage → THE MARKETPLACE: search bar +
// photo-circle taxonomy shortcuts + sticky category sidebar + borderless
// product grid → PDP overlay → care → learn → education → newsletter →
// streamlined footer).
//
// EVERY control is wired to the REAL application:
//   • products/sellers/ratings come from the LIVE Supabase catalog (pool +
//     taxonomy passed in as props from the server page — never fake data)
//   • Quick add / Add to bag = the real shared cart (useCart → /shop/bag)
//   • "Checkout as guest" = add + router.push("/shop/bag?checkout=1") —
//     the REAL checkout wizard
//   • the PDP overlay upgrades itself from /api/shop/pdp (the real loader
//     behind /products/[slug]) and always falls back to the pool data
//   • live subcategories route to the REAL /shop/{animal}/{group} pages
//   • search submits to /shop?q=… (the real catalog search)
//   • account = the real session drawer (portal routes + real sign-out)
//   • hamburger / Ask Pawzsly / triage = the real root-layout AI
//     (window "pawzsly:open")
//   • newsletter = POST /api/newsletter/subscribe
// ---------------------------------------------------------------------------

import React, { useState, useEffect, useRef, useMemo, useSyncExternalStore } from "react"
import {
  LayoutGrid,
  ChevronRight,
  Receipt,
  RotateCcw,
  Heart,
  Calendar,
  Gift,
  CalendarCheck,
  Stethoscope,
  GraduationCap,
  Pill,
  Building2,
  PawPrint,
  CreditCard,
  Home,
  Bell,
  Sparkles,
  Handshake,
  HelpCircle,
  LogOut,
} from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useCart } from "@/lib/wizard/cart-store"
import type { MarketProduct, MarketSideNode } from "@/lib/shop/market-data"
import type { MarketTaxonomy } from "@/lib/shop/market-data"

// ------------------------------- constants ---------------------------------

type IntentKey = "care" | "shop" | "question" | "learn"
type AnimalKey = "Dog" | "Cat" | "Bird" | "Reptiles" | "Small Animal"

const INTENT_DATA: Record<IntentKey, { title: string; text: string; action: string }> = {
  care: {
    title: "Let's find the right care.",
    text: "Choose a service and we'll help you find a sensible next step for your pet.",
    action: "Explore care",
  },
  shop: {
    title: "Let's shop for your animal.",
    text: "Choose an animal first, then explore products selected for their everyday needs.",
    action: "Browse the marketplace",
  },
  question: {
    title: "Start with what you've noticed.",
    text: "Pawzsly can guide you through a few questions and help identify an appropriate next step.",
    action: "Start a triage",
  },
  learn: {
    title: "Find a useful place to begin.",
    text: "Explore lessons, quick explainers, and pet-care education built around your questions.",
    action: "Explore learning",
  },
}

const ANIMAL_SHOP_HREF: Record<AnimalKey, string> = {
  Dog: "/shop/dog",
  Cat: "/shop/cat",
  Bird: "/shop/bird",
  Reptiles: "/shop/reptile",
  "Small Animal": "/shop/small-pet",
}

const ANIMAL_DATA: Record<AnimalKey, { title: string; text: string }> = {
  Dog: {
    title: "Dog essentials, thoughtfully chosen.",
    text: "Browse everyday nutrition, grooming, play, and wellness.",
  },
  Cat: {
    title: "A better world for curious cats.",
    text: "Find nutrition, litter, enrichment, grooming, and wellness essentials.",
  },
  Bird: {
    title: "Good care takes the right environment.",
    text: "Explore feed, habitat, enrichment, and accessories for birds.",
  },
  Reptiles: {
    title: "Build the right habitat.",
    text: "Explore habitat, heating, lighting, nutrition, and essential supplies.",
  },
  "Small Animal": {
    title: "Small companions, considered care.",
    text: "Browse bedding, habitat, nutrition, and enrichment essentials.",
  },
}

// The customer-portal tree — the SAME routes the site chrome's account
// drawer renders (mirrors site-chrome ACCOUNT_NAV), so this drawer is the
// real map, not a mockup.
const ACCOUNT_LINKS: {
  category?: string
  items: { label: string; icon: React.ElementType; href: string }[]
}[] = [
  {
    category: "My Orders",
    items: [
      { label: "Order History", icon: Receipt, href: "/customer/orders" },
      { label: "Buy Again", icon: RotateCcw, href: "/customer/orders/buy-again" },
      { label: "Wish List", icon: Heart, href: "/customer/orders/wish-list" },
      { label: "Subscriptions", icon: Calendar, href: "/customer/orders/subscriptions" },
      { label: "Perks Dashboard", icon: Gift, href: "/customer/orders/perks" },
    ],
  },
  {
    category: "My Appointments",
    items: [
      { label: "Grooming Appointments", icon: CalendarCheck, href: "/customer/appointments" },
      { label: "Vet Appointments", icon: Stethoscope, href: "/customer/appointments/vet" },
      { label: "Learn Courses", icon: GraduationCap, href: "/customer/learn" },
    ],
  },
  {
    category: "My Pet Health",
    items: [
      { label: "My Prescriptions", icon: Pill, href: "/customer/health/prescriptions" },
      { label: "My Vet", icon: Building2, href: "/customer/health/my-vet" },
      { label: "Insurance", icon: Sparkles, href: "/customer/health/insurance" },
    ],
  },
  {
    category: "My Profile",
    items: [
      { label: "My Pets", icon: PawPrint, href: "/customer/pets" },
      { label: "Payment Methods", icon: CreditCard, href: "/customer/profile/payment-methods" },
      { label: "Address Book", icon: Home, href: "/customer/profile/address-book" },
      { label: "Communication Preferences", icon: Bell, href: "/customer/profile/communication-preferences" },
      { label: "Pawzsly & AI", icon: Sparkles, href: "/customer/profile/ai-preferences" },
    ],
  },
  {
    category: "Partner With Us",
    items: [
      { label: "Become a Partner", icon: Handshake, href: "/customer/become-a-partner" },
      { label: "Need Help?", icon: HelpCircle, href: "/customer/help" },
    ],
  },
]

// Sidebar category icons — the comp's icon set (stroke SVG paths).
const g = (children: React.ReactNode) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <g fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      {children}
    </g>
  </svg>
)
const SIDEBAR_ICONS: Record<string, React.ReactNode> = {
  grid: g(<><rect x="4" y="4" width="6" height="6" /><rect x="14" y="4" width="6" height="6" /><rect x="4" y="14" width="6" height="6" /><rect x="14" y="14" width="6" height="6" /></>),
  dog: g(<><path d="M7 10 5 6 2 7l1 6 3 2v4h12v-4l3-2 1-6-3-1-2 4-4-2-4 2z" /><path d="M9 15h.01M15 15h.01M10 18h4" /></>),
  cat: g(<><path d="M5 10 4 3l6 4h4l6-4-1 7a8 8 0 1 1-14 0z" /><path d="M9 13h.01M15 13h.01M10 17q2 2 4 0" /></>),
  bird: g(<><path d="M4 14c2-7 10-9 15-4l2 3-6 1-3 5-2-5z" /><path d="m17 10 5-2-2 5M8 19v2M13 19v2" /></>),
  smallpet: g(<><circle cx="12" cy="13" r="7" /><circle cx="6" cy="6" r="3" /><circle cx="18" cy="6" r="3" /><path d="M9 13h.01M15 13h.01M10 17q2 2 4 0" /></>),
  reptile: g(<><path d="M3 13c3-5 8-7 13-4l5 3-4 3-5-1-4 4-3-2 2-3z" /><circle cx="16" cy="10" r=".7" /><path d="m7 16-2 4M12 15l-1 5" /></>),
  fish: g(<><path d="M3 12s4-6 10-6 8 6 8 6-2 6-8 6S3 12 3 12z" /><path d="m3 12-2-5v10z" /><circle cx="16" cy="11" r=".8" /></>),
  aquatics: g(<><path d="M3 8q3-4 6 0t6 0 6 0M3 13q3-4 6 0t6 0 6 0M3 18q3-4 6 0t6 0 6 0" /></>),
  farm: g(<><path d="M3 20V9l9-6 9 6v11z" /><path d="M8 20v-6h8v6M8 9h.01M16 9h.01" /></>),
  travel: g(<><path d="M12 3 4 6v6c0 5 3 8 8 10 5-2 8-5 8-10V6z" /><path d="m8 12 3 3 5-6" /></>),
  health: g(<><path d="M12 21s-9-5.5-9-12a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 6.5-9 12-9 12z" /><path d="M8 12h8M12 8v8" /></>),
  training: g(<><circle cx="12" cy="12" r="8" /><path d="M8 12h8M12 8v8" /></>),
  grooming: g(<><path d="m7 3 14 14-4 4L3 7z" /><path d="m14 10 3-3M10 14l-3 3M6 6l2-2M18 18l2-2" /></>),
  food: g(<><path d="M4 10h16l-2 10H6z" /><path d="M7 7c0-2 2-2 2-4M12 7c0-2 2-2 2-4M17 7c0-2 2-2 2-4" /></>),
  bedding: g(<><path d="M3 19V6M3 15h18v4M7 15V9h5a3 3 0 0 1 3 3v3M15 15v-3a3 3 0 0 1 3-3h3v6" /></>),
  apparel: g(<><path d="m8 4 4 2 4-2 5 4-3 4-3-2v10H9V10l-3 2-3-4z" /></>),
  more: g(<><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>),
}

// Taxonomy photo-circle shortcuts — the comp's exact photography mapping.
type Shortcut = { label: string; nodeKey: string; src: string | null }
const SHORTCUTS: Shortcut[] = [
  { label: "Dogs", nodeKey: "Dogs", src: "https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Cats", nodeKey: "Cats", src: "https://images.unsplash.com/photo-1573865526739-10659fec78a5?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Birds", nodeKey: "Birds", src: "https://images.unsplash.com/photo-1552728089-57bdde30beb3?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Small Pets", nodeKey: "Small Pets", src: "https://images.unsplash.com/photo-1425082661705-1834bfd09dca?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Lizards", nodeKey: "Reptiles", src: "https://upload.wikimedia.org/wikipedia/commons/7/72/Curacao_Iguana_iguana_2021_3.jpg" },
  { label: "Fish", nodeKey: "Fish", src: "https://images.unsplash.com/photo-1535591273668-578e31182c4f?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Aquatics", nodeKey: "Aquatics", src: "https://images.unsplash.com/photo-1437622368342-7a3d73a34c8f?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Farm & Ranch", nodeKey: "Farm", src: "https://images.unsplash.com/photo-1500595046743-cd271d694d30?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Outdoor & Travel", nodeKey: "Outdoor", src: "https://images.unsplash.com/photo-1472396961693-142e6e269027?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Pet Care & Health", nodeKey: "Health", src: "https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Toys & Training", nodeKey: "Toys", src: "https://images.unsplash.com/photo-1535294435445-d7249524ef2e?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Grooming & Hygiene", nodeKey: "Grooming", src: "https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Food & Treats", nodeKey: "Food", src: "https://images.unsplash.com/photo-1589924691995-400dc9ecc119?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Bedding & Crates", nodeKey: "Bedding", src: "https://images.unsplash.com/photo-1541599540903-216a46ca1dc0?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Apparel & Accessories", nodeKey: "Apparel", src: "https://images.unsplash.com/photo-1599443015574-be5fe8a05783?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "More Categories", nodeKey: "", src: null },
]

// ------------------------------ PDP API type --------------------------------

type PdpOptionDto = {
  label: string
  slug: string
  priceCents: number | null
  inStock: boolean
  isCurrent: boolean
}

type PdpApiData = {
  slug: string
  name: string
  brand: string | null
  petKind: string | null
  priceCents: number | null
  compareAtPriceCents: number | null
  inStock: boolean
  ratingAvg: number | null
  ratingCount: number
  media: { url: string; alt: string | null }[]
  description: string | null
  ingredients: string | null
  directions: string | null
  warranty: string | null
  specifications: string | null
  options: PdpOptionDto[]
  seller: { name: string; href: string | null }
}

type PdpState = {
  slug: string
  fallback: MarketProduct | null
  data: PdpApiData | null
  loading: boolean
  scrollTarget: "top" | "comments" | null
}

// ------------------------------ helpers -------------------------------------

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`

function Stars({ avg }: { avg: number }) {
  const rounded = Math.max(0, Math.min(5, Math.round(avg)))
  return (
    <span aria-hidden="true">
      {"★".repeat(rounded)}
      {"☆".repeat(5 - rounded)}
    </span>
  )
}

function RatingLine({ item }: { item: { ratingAvg: number | null; ratingCount: number } }) {
  if (item.ratingAvg != null && item.ratingCount > 0) {
    return (
      <div className="ratingline">
        <Stars avg={item.ratingAvg} />{" "}
        <span>
          {item.ratingAvg.toFixed(1)} ({item.ratingCount})
        </span>
      </div>
    )
  }
  return (
    <div className="ratingline">
      <span>No reviews yet</span>
    </div>
  )
}

/** Does a pool item match a sidebar node (animal label, live intent label,
 *  or honest text keywords)? */
function matchesNode(p: MarketProduct, node: MarketSideNode): boolean {
  if (node.animalLabel && p.animal === node.animalLabel) return true
  if (node.keywords.length > 0) {
    const hay = `${p.name} ${p.kind} ${p.group ?? ""}`.toLowerCase()
    if (node.keywords.some((k) => hay.includes(k))) return true
  }
  if (node.label && p.intents.includes(node.label)) return true
  return false
}

function wordsFor(label: string): string[] {
  return label
    .toLowerCase()
    .replace(/&/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3)
}

// ===========================================================================
// THE COMPONENT
// ===========================================================================

export function Marketplace({
  pool,
  taxonomy,
}: {
  pool: MarketProduct[]
  taxonomy: MarketTaxonomy
}) {
  const router = useRouter()
  const nodes = taxonomy.nodes

  // ---- REAL bag (shared cart store, hydration-gated) ----
  const cartItems = useCart((s) => s.items)
  const addToBag = useCart((s) => s.add)
  const emptySubscribe = () => () => {}
  const cartHydrated = useSyncExternalStore(emptySubscribe, () => true, () => false)
  const cartCount = cartHydrated ? cartItems.reduce((n, i) => n + i.quantity, 0) : 0

  // ---- REAL session (same no-store fetch the site chrome uses) ----
  const [sessionUser, setSessionUser] = useState<{ name: string; email?: string } | null>(null)
  useEffect(() => {
    const ctrl = new AbortController()
    fetch("/api/auth/portal-session", { cache: "no-store", signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setSessionUser(d && d.user ? { name: d.user.name, email: d.user.email } : null))
      .catch(() => {})
    return () => ctrl.abort()
  }, [])

  // Release any body scroll lock if we unmount mid-overlay.
  useEffect(() => () => {
    document.body.classList.remove("lock")
  }, [])

  // ---- toast ----
  const [toastMessage, setToastMessage] = useState("")
  const [toastVisible, setToastVisible] = useState(false)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const triggerToast = (msg: string) => {
    setToastMessage(msg)
    setToastVisible(true)
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setToastVisible(false), 2500)
  }

  // ---- landing-ported section state ----
  const [selectedIntent, setSelectedIntent] = useState<IntentKey>("care")
  const [selectedAnimal, setSelectedAnimal] = useState<AnimalKey>("Dog")

  // ---- search panel + global search ----
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const [globalQuery, setGlobalQuery] = useState("")
  const searchInputRef = useRef<HTMLInputElement>(null)
  const globalSearchRef = useRef<HTMLInputElement>(null)

  // ---- account drawer ----
  const [isAccountOpen, setIsAccountOpen] = useState(false)
  const openAccount = () => {
    setIsAccountOpen(true)
    document.body.classList.add("lock")
  }
  const closeAccount = React.useCallback(() => {
    setIsAccountOpen(false)
    document.body.classList.remove("lock")
  }, [])

  const handleSignOut = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" })
    } catch {
      // best-effort; the session cookie is the truth
    }
    setSessionUser(null)
    closeAccount()
    triggerToast("Signed out")
    router.refresh()
  }

  // ---- newsletter ----
  const [newsletterEmail, setNewsletterEmail] = useState("")
  const [newsletterFeedback, setNewsletterFeedback] = useState<string | null>(null)

  // ---- THE MARKETPLACE state ----
  const [sideKey, setSideKey] = useState("All")
  const [sideSub, setSideSub] = useState<string | null>(null)
  const [expandedKeys, setExpandedKeys] = useState<string[]>([])
  const [marketSearch, setMarketSearch] = useState("")
  const [sort, setSort] = useState("featured")
  const [liked, setLiked] = useState<Record<string, boolean>>({})

  // ---- PDP overlay ----
  const [pdp, setPdp] = useState<PdpState | null>(null)
  const [pdpQty, setPdpQty] = useState(1)
  const [pdpOption, setPdpOption] = useState<string | null>(null)
  const [zoomUrl, setZoomUrl] = useState<string | null>(null)
  const [commentText, setCommentText] = useState("")
  const [comments, setComments] = useState<{ text: string }[]>([])
  const pdpCloseRef = useRef<HTMLButtonElement>(null)
  const pdpLastFocusRef = useRef<HTMLElement | null>(null)
  const commentsRef = useRef<HTMLDivElement>(null)

  // The REAL AI — the root-layout Pawzsly chat drawer.
  const openPawzsly = () => {
    closeAccount()
    setIsSearchOpen(false)
    window.dispatchEvent(new Event("pawzsly:open"))
  }

  // ---- derived: the visible grid ----
  const activeNode = useMemo(() => nodes.find((n) => n.key === sideKey) ?? null, [nodes, sideKey])

  const visible = useMemo(() => {
    let list = pool
    if (activeNode && activeNode.key !== "All") {
      list = list.filter((p) => matchesNode(p, activeNode))
    }
    if (sideSub) {
      const words = wordsFor(sideSub)
      if (words.length > 0) {
        list = list.filter((p) => {
          const hay = `${p.name} ${p.kind} ${p.group ?? ""}`.toLowerCase()
          return words.some((w) => hay.includes(w))
        })
      }
    }
    const q = marketSearch.trim().toLowerCase()
    if (q) {
      list = list.filter((p) =>
        `${p.name} ${p.kind} ${p.group ?? ""} ${p.sellerName}`.toLowerCase().includes(q),
      )
    }
    switch (sort) {
      case "price-low":
        return [...list].sort((a, b) => a.priceCents - b.priceCents)
      case "price-high":
        return [...list].sort((a, b) => b.priceCents - a.priceCents)
      case "rating":
        return [...list].sort((a, b) => (b.ratingAvg ?? 0) - (a.ratingAvg ?? 0))
      default:
        return list
    }
  }, [pool, activeNode, sideSub, marketSearch, sort])

  // ---- PDP open/close ----
  const openPdp = (item: MarketProduct, scrollTarget: "top" | "comments" = "top") => {
    pdpLastFocusRef.current = document.activeElement as HTMLElement | null
    setPdpQty(1)
    setPdpOption(null)
    setCommentText("")
    setComments([])
    setPdp({ slug: item.slug, fallback: item, data: null, loading: true, scrollTarget })
    document.body.classList.add("lock")
    history.replaceState(null, "", `#product-${item.slug}`)
    fetch(`/api/shop/pdp?slug=${encodeURIComponent(item.slug)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: PdpApiData | null) => {
        setPdp((prev) => (prev && prev.slug === item.slug ? { ...prev, data: d, loading: false } : prev))
      })
      .catch(() => {
        setPdp((prev) => (prev && prev.slug === item.slug ? { ...prev, data: null, loading: false } : prev))
      })
  }

  const closePdp = React.useCallback(() => {
    setPdp(null)
    setZoomUrl(null)
    document.body.classList.remove("lock")
    history.replaceState(null, "", window.location.pathname + window.location.search)
    pdpLastFocusRef.current?.focus?.()
  }, [])

  // #product-{slug} deep link on first load.
  useEffect(() => {
    const m = window.location.hash.match(/^#product-(.+)$/)
    if (!m) return
    const slug = decodeURIComponent(m[1])
    const item = pool.find((p) => p.slug === slug)
    if (item) {
      openPdp(item)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Focus the PDP close button once the overlay mounts.
  useEffect(() => {
    if (pdp) {
      const t = setTimeout(() => pdpCloseRef.current?.focus(), 60)
      if (pdp.scrollTarget === "comments") {
        setTimeout(() => commentsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 420)
      }
      return () => clearTimeout(t)
    }
  }, [pdp?.slug]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- keyboard: Cmd+K → global search, Escape closes everything ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        globalSearchRef.current?.focus()
        return
      }
      if (e.key === "Escape") {
        if (zoomUrl) {
          setZoomUrl(null)
          return
        }
        if (pdp) {
          closePdp()
          return
        }
        if (isAccountOpen) closeAccount()
        if (isSearchOpen) setIsSearchOpen(false)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [zoomUrl, pdp, isAccountOpen, isSearchOpen, closeAccount, closePdp])

  // ---- REAL cart actions ----
  const addPoolItem = (p: MarketProduct, qty = 1) => {
    for (let i = 0; i < qty; i++) {
      addToBag({
        productId: p.id,
        name: p.name,
        price: money(p.priceCents),
        image: p.image,
        alt: p.alt,
        badge: p.badge,
        category: p.kind,
      })
    }
    triggerToast(`Added ${qty > 1 ? `${qty} × ` : ""}${p.name} to your bag ✓`)
  }

  // The effective PDP record: real API data wherever it exists, pool
  // fallback everywhere else — the overlay ALWAYS works.
  const pdpName = pdp?.data?.name || pdp?.fallback?.name || "Product details"
  const pdpPriceCents =
    pdp?.data?.priceCents ?? (pdp?.data?.priceCents === null ? pdp?.fallback?.priceCents ?? null : pdp?.fallback?.priceCents ?? null) ?? null
  const pdpCompareAt = pdp?.data?.compareAtPriceCents ?? pdp?.fallback?.compareAtPriceCents ?? null
  const pdpImages =
    pdp?.data?.media && pdp.data.media.length > 0
      ? pdp.data.media
      : pdp?.fallback?.image
        ? [{ url: pdp.fallback.image, alt: pdp.fallback.alt }]
        : []
  const pdpKind = pdp?.fallback?.kind ?? [pdp?.data?.petKind, pdp?.data?.brand].filter(Boolean).join(" · ") ?? ""
  const pdpRating = {
    ratingAvg: pdp?.data?.ratingAvg ?? pdp?.fallback?.ratingAvg ?? null,
    ratingCount: pdp?.data?.ratingCount ?? pdp?.fallback?.ratingCount ?? 0,
  }
  const pdpBadge = pdp?.fallback?.badge ?? null
  const pdpDescription =
    pdp?.data?.description?.trim() || pdp?.fallback?.description?.trim() || null
  const pdpSeller = pdp?.data?.seller ?? (pdp?.fallback
    ? { name: pdp.fallback.sellerName, href: pdp.fallback.sellerHref }
    : null)
  const pdpOptions: { label: string; priceCents: number | null; inStock: boolean }[] =
    pdp?.data?.options?.filter((o) => o.label && o.label.trim().length > 0) ?? []
  const pdpInStock = pdp?.data?.inStock ?? pdp?.fallback?.inStock ?? true
  const related = useMemo(
    () => pool.filter((p) => p.slug !== pdp?.slug).slice(0, 4),
    [pool, pdp?.slug],
  )

  const handlePdpAdd = () => {
    if (!pdp) return
    const qty = Math.max(1, Math.min(99, pdpQty))
    const fallback = pdp.fallback
    if (fallback) {
      addPoolItem(fallback, qty)
    } else if (pdp.data) {
      // Hash-opened product without a pool entry — still a REAL cart add.
      const price = pdpPriceCents ?? 0
      if (price > 0) {
        for (let i = 0; i < qty; i++) {
          addToBag({
            productId: pdp.data.slug,
            name: pdp.data.name,
            price: money(price),
            image: pdpImages[0]?.url ?? null,
            alt: pdp.data.name,
            badge: null,
            category: pdp.data.petKind ?? undefined,
          })
        }
        triggerToast(`Added ${qty > 1 ? `${qty} × ` : ""}${pdp.data.name} to your bag ✓`)
      }
    }
  }

  const handlePdpGuestCheckout = () => {
    handlePdpAdd()
    router.push("/shop/bag?checkout=1")
  }

  const handleShare = async () => {
    const url = `${window.location.origin}/products/${pdp?.slug ?? ""}`
    try {
      if (navigator.share) {
        await navigator.share({ title: pdpName, text: `${pdpName} · ${pdpPriceCents ? money(pdpPriceCents) : ""}`, url })
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(url)
        triggerToast("Product link copied")
      } else {
        triggerToast("Copy this product link from your browser address bar")
      }
    } catch (e) {
      if (e instanceof Error && e.name !== "AbortError") triggerToast("Unable to share right now")
    }
  }

  // ---- search submits → the REAL catalog search ----
  const handleGlobalSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const q = globalQuery.trim()
    if (!q) return
    router.push(`/shop?q=${encodeURIComponent(q)}`)
  }

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const q = searchQuery.trim()
    if (!q) return
    setIsSearchOpen(false)
    setSearchQuery("")
    router.push(`/shop?q=${encodeURIComponent(q)}`)
  }

  // ---- REAL newsletter capture ----
  const handleNewsletterSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newsletterEmail || !newsletterEmail.includes("@")) return
    try {
      const r = await fetch("/api/newsletter/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: newsletterEmail, source: "shop" }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) {
        setNewsletterFeedback(data?.error || "Could not subscribe right now. Please try again later.")
        return
      }
      setNewsletterFeedback("Thanks — you are on the list.")
      setNewsletterEmail("")
    } catch {
      setNewsletterFeedback("Could not subscribe right now. Please try again later.")
    }
  }

  // ---- intent / animal (landing-ported) ----
  const handleIntentAction = () => {
    if (selectedIntent === "care") {
      router.push("/book/appointment")
    } else if (selectedIntent === "question") {
      openPawzsly()
    } else if (selectedIntent === "shop") {
      document.querySelector("#products")?.scrollIntoView({ behavior: "smooth" })
    } else {
      router.push("/learn")
    }
  }

  const scrollToProducts = () => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    document.querySelector("#products")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" })
  }

  // ---- sidebar behavior ----
  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))
  }

  const handleSideNode = (node: MarketSideNode) => {
    setSideKey(node.key)
    setSideSub(null)
    if (node.subs.length > 0) {
      setExpandedKeys((prev) => (prev.includes(node.key) ? prev : [...prev, node.key]))
    }
    scrollToProducts()
  }

  const handleSideSub = (node: MarketSideNode, sub: { label: string; href: string | null }) => {
    if (sub.href) {
      // REAL category page (live taxonomy node).
      router.push(sub.href)
      return
    }
    setSideKey(node.key)
    setSideSub(sub.label)
    scrollToProducts()
  }

  const handleShortcut = (s: Shortcut) => {
    if (!s.nodeKey) {
      // "More Categories" — jump to the taxonomy browser (the sidebar).
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      document.querySelector(".category-sidebar")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" })
      return
    }
    setSideKey(s.nodeKey)
    setSideSub(null)
    const node = nodes.find((n) => n.key === s.nodeKey)
    if (node && node.subs.length > 0) {
      setExpandedKeys((prev) => (prev.includes(node.key) ? prev : [...prev, node.key]))
    }
    scrollToProducts()
  }

  // ---- card social actions ----
  const handleLike = (p: MarketProduct) => {
    setLiked((prev) => {
      const next = { ...prev, [p.id]: !prev[p.id] }
      triggerToast(next[p.id] ? "Saved to your wishlist" : "Removed from your wishlist")
      return next
    })
  }

  // =========================================================================
  // RENDER
  // =========================================================================

  const shortcutLabel = (nodeKey: string) => nodes.find((n) => n.key === nodeKey)?.label ?? nodeKey

  return (
    <div className="pawz-landing pawz-market">
      {/* 1. UTILITY ANNOUNCEMENT BAR — white, hairline, locale right */}
      <div className="announcement marketplace-utility">
        <span>Shop worldwide</span>
        <span>Secure checkout</span>
        <span>Order tracking</span>
        <span className="utility-locale">
          Deliver to <strong>United States · USD $</strong>⌄
        </span>
      </div>

      {/* 2. MARKET HEADER — hamburger (AI) + brand + global search + actions */}
      <header className="market-header">
        <div className="container head">
          <div className="head-start">
            <button
              className="icon"
              id="menuOpen"
              aria-label="Ask Pawzsly AI"
              onClick={openPawzsly}
            >
              <svg viewBox="0 0 24 24">
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
          </div>

          <Link className="brand" href="/" aria-label="All About Pawz home">
            <b>p</b>
            <span>
              all about <span>pawz.</span>
            </span>
          </Link>

          <form className="global-search" id="globalSearchForm" role="search" onSubmit={handleGlobalSearchSubmit}>
            <button aria-label="Search" type="submit">
              <svg viewBox="0 0 24 24">
                <circle cx="10.8" cy="10.8" r="6.8" />
                <path d="m16 16 5 5" />
              </svg>
            </button>
            <input
              ref={globalSearchRef}
              id="globalSearchInput"
              type="search"
              placeholder="Search products, categories, brands and more"
              aria-label="Search products, categories, brands and more"
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
            />
            <kbd>⌘ K</kbd>
          </form>

          <div className="head-actions">
            <button
              className="header-action"
              id="searchOpen"
              aria-label="Open advanced search"
              onClick={() => {
                setIsSearchOpen(true)
                setTimeout(() => searchInputRef.current?.focus(), 50)
              }}
            >
              Search
            </button>
            {!sessionUser ? (
              <Link href="/access-customer" className="icon" aria-label="Sign in to your account">
                <svg viewBox="0 0 24 24">
                  <circle cx="12" cy="8" r="3.5" />
                  <path d="M4.5 21v-1.8a7.5 7.5 0 0 1 15 0V21" />
                </svg>
              </Link>
            ) : (
              <button className="icon" id="account" aria-label="My account" onClick={openAccount}>
                <svg viewBox="0 0 24 24">
                  <circle cx="12" cy="8" r="3.5" />
                  <path d="M4.5 21v-1.8a7.5 7.5 0 0 1 15 0V21" />
                </svg>
              </button>
            )}
            <button
              className="icon"
              id="cart"
              aria-label={`Shopping bag, ${cartCount} items`}
              onClick={() => router.push("/shop/bag")}
            >
              <svg viewBox="0 0 24 24">
                <path d="M5 8h14l-1 12H6L5 8Z" />
                <path d="M9 9V6a3 3 0 0 1 6 0v3" />
              </svg>
              <span className="cartcount" id="cartCount">
                {cartCount}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* HERO — ported from the landing */}
        <section className="hero">
          <div className="container herogrid">
            <div className="herocopy">
              <div className="kicker">
                <span className="dot"></span>
                <span className="eyebrow">The connected pet-care experience</span>
              </div>
              <h1>
                Every part of their world.
                <br />
                <em>One better place.</em>
              </h1>
              <p className="lede">
                Find the right care, the right products, and the right answers for the animals
                who make your life better.
              </p>
              <div className="actions">
                <a className="btn primary" href="#products">
                  Shop the marketplace <span>↗</span>
                </a>
                <button className="btn quiet" id="heroAsk" onClick={openPawzsly}>
                  Ask Pawzsly <span>✳</span>
                </button>
              </div>
              <div className="proof">
                <span className="proofmark">✳</span>
                <div>
                  <strong>Care that connects the dots.</strong>Shop, book, learn, and get guidance
                  in one place.
                </div>
              </div>
            </div>
            <div>
              <img
                className="heroimg"
                src="https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=1500&q=88"
                alt="Golden dog looking toward the camera"
                referrerPolicy="no-referrer"
              />
              <div className="caption">
                <span>For the life you share</span>
                <span>01 / The All About Pawz marketplace</span>
              </div>
            </div>
          </div>
        </section>

        {/* INTENT SECTION (TEAL) */}
        <section className="intent" id="start">
          <div className="container">
            <div className="intenthead">
              <h2>What brings you here today?</h2>
              <p>Start with what you need. We&apos;ll shape the next step around you.</p>
            </div>
            <div className="intentgrid" role="group" aria-label="Choose what you need">
              {(
                [
                  { key: "care", num: "01", strong: "I need care", small: "Grooming, veterinary services, appointments" },
                  { key: "shop", num: "02", strong: "I'm shopping", small: "Find essentials for your animal" },
                  { key: "question", num: "03", strong: "I have a concern", small: "Start guided pet-care triage" },
                  { key: "learn", num: "04", strong: "I want to learn", small: "Clear answers, useful lessons, better care" },
                ] as { key: IntentKey; num: string; strong: string; small: string }[]
              ).map((c) => (
                <button
                  key={c.key}
                  className="intentcard"
                  aria-pressed={selectedIntent === c.key}
                  onClick={() => setSelectedIntent(c.key)}
                >
                  <span className="intentnum">{c.num}</span>
                  <span>
                    <strong>{c.strong}</strong>
                    <small>{c.small}</small>
                  </span>
                  <span className="arrow">↗</span>
                </button>
              ))}
            </div>
            <div className="intentresult" aria-live="polite">
              <div>
                <strong>{INTENT_DATA[selectedIntent].title}</strong>
                <p>{INTENT_DATA[selectedIntent].text}</p>
              </div>
              <button className="btn" id="intentAction" onClick={handleIntentAction}>
                {INTENT_DATA[selectedIntent].action} <span>↗</span>
              </button>
            </div>
          </div>
        </section>

        {/* SHOP BY ANIMAL — cards route to the REAL department pages */}
        <section className="content section" id="shop">
          <div className="container">
            <div className="sectionhead">
              <div>
                <div className="eyebrow">A world of their own</div>
                <h2>
                  Shop by <em>animal.</em>
                </h2>
              </div>
              <p>
                Different animals. Different needs. A more thoughtful way to find what belongs in
                their world.
              </p>
            </div>

            <div className="animals" role="group" aria-label="Shop by animal">
              {(
                [
                  { key: "Dog", img: "https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=650&q=80", alt: "Golden retriever", note: "Food · Walk · Play · Care" },
                  { key: "Cat", img: "https://images.unsplash.com/photo-1573865526739-10659fec78a5?auto=format&fit=crop&w=650&q=80", alt: "Cat looking toward camera", note: "Nutrition · Litter · Enrichment" },
                  { key: "Bird", img: "https://images.unsplash.com/photo-1552728089-57bdde30beb3?auto=format&fit=crop&w=650&q=80", alt: "Colorful parrot", note: "Feed · Habitat · Enrichment" },
                  { key: "Reptiles", img: "https://images.unsplash.com/photo-1535591273668-578e31182c4f?auto=format&fit=crop&w=650&q=80", alt: "Green iguana", note: "Habitat · Heat · Nutrition" },
                  { key: "Small Animal", img: "https://images.unsplash.com/photo-1425082661705-1834bfd09dca?auto=format&fit=crop&w=650&q=80", alt: "Small hamster", note: "Bedding · Habitat · Feed" },
                ] as { key: AnimalKey; img: string; alt: string; note: string }[]
              ).map((a) => (
                <button
                  key={a.key}
                  className="animal"
                  aria-pressed={selectedAnimal === a.key}
                  onClick={() => setSelectedAnimal(a.key)}
                >
                  <div className="animalimg">
                    <img src={a.img} alt={a.alt} referrerPolicy="no-referrer" />
                  </div>
                  <div className="animalname">
                    <strong>{a.key === "Small Animal" ? "Small animal" : a.key}</strong>
                    <span>↗</span>
                  </div>
                  <div className="animalnote">{a.note}</div>
                </button>
              ))}
            </div>

            <div className="animalfeedback" aria-live="polite">
              <div>
                <strong>{ANIMAL_DATA[selectedAnimal].title}</strong>{" "}
                <span>{ANIMAL_DATA[selectedAnimal].text}</span>
              </div>
              <Link href={ANIMAL_SHOP_HREF[selectedAnimal]} id="animalLink">
                Explore {selectedAnimal.toLowerCase()} →
              </Link>
            </div>
          </div>
        </section>

        {/* STORY / PAWZSLY SECTION (SAGE) */}
        <section className="content section story" id="pawzsly">
          <div className="container storygrid">
            <div className="storyintro">
              <div className="eyebrow">More than a chatbot</div>
              <h2>
                Less searching.
                <br />
                <em>More understanding.</em>
              </h2>
              <p>
                Pawzsly connects the question you have with a next step that makes sense—whether
                that&apos;s a care professional, a product, or a trusted lesson.
              </p>
              <button className="btn primary" id="storyAsk" onClick={openPawzsly}>
                Meet Pawzsly <span>↗</span>
              </button>
            </div>
            <div className="steps">
              {[
                { no: "01 / ASK", h: "Start with the real question.", p: "Describe what you need in your own words. You don't have to know which service or category to look for first." },
                { no: "02 / UNDERSTAND", h: "Get a clearer path forward.", p: "Use guided prompts to add context about your animal and what you're trying to solve." },
                { no: "03 / CONNECT", h: "Move from answer to action.", p: "Continue to relevant products, learning resources, or available care options without starting over." },
                { no: "04 / CONTINUE", h: "Keep the bigger picture in view.", p: "A connected experience can make each visit more useful as your pet's needs change." },
              ].map((s) => (
                <article className="step" key={s.no}>
                  <span className="stepno">{s.no}</span>
                  <div>
                    <h3>{s.h}</h3>
                    <p>{s.p}</p>
                  </div>
                  <span className="stepmark">↗</span>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* DARK TRIAGE SECTION */}
        <section className="content section dark">
          <div className="container featuregrid">
            <div className="featurephoto">
              <img
                src="https://images.unsplash.com/photo-1583337130417-3346a1be7dee?auto=format&fit=crop&w=1200&q=85"
                alt="Dog relaxing comfortably at home"
                loading="lazy"
                referrerPolicy="no-referrer"
              />
              <span className="stamp">Human judgment stays in the loop</span>
            </div>
            <div className="featurecopy">
              <div className="eyebrow">When the question feels bigger</div>
              <h2>
                Start a triage.
                <br />
                <em>Find the next step.</em>
              </h2>
              <p>
                When something seems off, it can be hard to know what to do first. A guided triage
                helps gather context and point toward appropriate next steps—not replace a
                veterinarian.
              </p>
              <div className="featurelist">
                <div className="featureline">
                  <span className="n">01</span>
                  <strong>Tell us what you&apos;re noticing</strong>
                  <span>↗</span>
                </div>
                <div className="featureline">
                  <span className="n">02</span>
                  <strong>Add your animal&apos;s context</strong>
                  <span>↗</span>
                </div>
                <div className="featureline">
                  <span className="n">03</span>
                  <strong>Understand possible next steps</strong>
                  <span>↗</span>
                </div>
              </div>
              <button className="btn" id="triageOpen" onClick={openPawzsly}>
                Start a triage <span>↗</span>
              </button>
              <div className="disclaimer">
                URGENT? CONTACT AN EMERGENCY VETERINARY PROVIDER IMMEDIATELY.
              </div>
            </div>
          </div>
        </section>

        {/* ================================================================
            THE MARKETPLACE — search bar, taxonomy shortcuts, catalog layout
            ================================================================ */}
        <section className="content section market-section" id="products">
          <div className="container">
            {/* Live client-side filter of the loaded pool */}
            <label className="marketplace-search">
              <span aria-hidden="true">⌕</span>
              <input
                type="search"
                id="marketplaceSearch"
                placeholder="Search for products, brands and more…"
                aria-label="Search products, brands and categories"
                value={marketSearch}
                onChange={(e) => setMarketSearch(e.target.value)}
              />
            </label>

            {/* Taxonomy shortcuts — photo circles */}
            <div className="taxonomy-shortcuts" id="taxonomyShortcuts" aria-label="Featured categories">
              {SHORTCUTS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  className="animal-shortcut"
                  aria-label={s.src ? `Filter products: ${shortcutLabel(s.nodeKey)}` : "More categories"}
                  onClick={() => handleShortcut(s)}
                >
                  <span className="animal-circle">
                    {s.src ? (
                      <img src={s.src} alt={s.label} loading="lazy" referrerPolicy="no-referrer" />
                    ) : (
                      <span className="more-dots" aria-hidden="true">
                        •••
                      </span>
                    )}
                  </span>
                  <span>{s.label}</span>
                </button>
              ))}
            </div>

            <div className="catalog-layout">
              {/* CATEGORY SIDEBAR — the taxonomy browser (the nav) */}
              <aside className="category-sidebar" aria-label="Browse categories">
                <h3>Browse categories</h3>
                <div className="taxonomy-tree" id="taxonomyTree">
                  {nodes.map((node) => {
                    const expanded = expandedKeys.includes(node.key)
                    const active = sideKey === node.key
                    return (
                      <div className="sidebar-group" key={node.key}>
                        <button
                          type="button"
                          className={`sidebar-category ${active ? "active" : ""}`}
                          aria-expanded={node.subs.length > 0 ? expanded : undefined}
                          onClick={() => handleSideNode(node)}
                        >
                          <span className="sidebar-left">
                            <span className="side-icon" aria-hidden="true">
                              {SIDEBAR_ICONS[node.icon] ?? SIDEBAR_ICONS.more}
                            </span>
                            <span>{node.label}</span>
                          </span>
                          {node.subs.length > 0 && <span className="side-chevron">⌄</span>}
                        </button>
                        {node.subs.length > 0 && expanded && (
                          <div className="sidebar-subitems">
                            {node.subs.map((sub) => (
                              <button
                                key={sub.label}
                                type="button"
                                className={`sidebar-subcategory ${sideSub === sub.label ? "active" : ""}`}
                                onClick={() => handleSideSub(node, sub)}
                              >
                                {sub.label}
                                {sub.productCount != null && sub.live ? (
                                  ""
                                ) : null}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </aside>

              {/* CATALOG RESULTS */}
              <div className="catalog-results">
                <div className="toolbar market-toolbar">
                  <div className="filters" role="group" aria-label="Filter products" />
                  <label className="sortlabel">
                    Sort{" "}
                    <select
                      id="productSort"
                      aria-label="Sort products"
                      value={sort}
                      onChange={(e) => setSort(e.target.value)}
                    >
                      <option value="featured">Featured</option>
                      <option value="price-low">Price: low to high</option>
                      <option value="price-high">Price: high to low</option>
                      <option value="rating">Top rated</option>
                    </select>
                  </label>
                  <span className="productcount" id="productCount" aria-live="polite">
                    {visible.length} product{visible.length === 1 ? "" : "s"}
                    {activeNode && activeNode.key !== "All" ? ` · ${activeNode.label}` : ""}
                  </span>
                </div>

                {visible.length > 0 ? (
                  <div className="products marketgrid" id="productGrid">
                    {visible.map((p) => (
                      <article key={p.id} className="product marketcard" data-kind={p.animal}>
                        <button
                          type="button"
                          className="marketopen"
                          aria-label={`View ${p.name}`}
                          onClick={() => openPdp(p)}
                        >
                          <div className="productphoto">
                            {p.image && (
                              <img src={p.image} alt={p.alt} loading="lazy" referrerPolicy="no-referrer" />
                            )}
                            {p.badge && <span className="badge">{p.badge}</span>}
                          </div>
                          <div className="productinfo">
                            <div className="kind">{p.kind}</div>
                            <h3>{p.name}</h3>
                            <RatingLine item={p} />
                            <div className="productbottom">
                              <strong>{money(p.priceCents)}</strong>
                              <span>View product ↗</span>
                            </div>
                          </div>
                        </button>

                        {/* REAL seller attribution */}
                        <div className="seller-line">
                          <span className="seller-avatar" aria-hidden="true">
                            {p.sellerName.charAt(0).toUpperCase()}
                          </span>
                          <span>
                            Shop{" "}
                            {p.sellerHref ? (
                              <Link href={p.sellerHref}>
                                <strong>{p.sellerName}</strong>
                              </Link>
                            ) : (
                              <strong>{p.sellerName}</strong>
                            )}
                          </span>
                        </div>

                        {/* Social line — like (local wishlist) + discuss (PDP comments) */}
                        <div className="social-line">
                          <button
                            type="button"
                            className={`card-like ${liked[p.id] ? "liked" : ""}`}
                            aria-pressed={!!liked[p.id]}
                            aria-label={`Like ${p.name}`}
                            onClick={() => handleLike(p)}
                          >
                            {liked[p.id] ? "♥" : "♡"} <span>{liked[p.id] ? "Liked" : "Like"}</span>
                          </button>
                          <button
                            type="button"
                            className="card-comment"
                            aria-label={`Discuss ${p.name}`}
                            onClick={() => openPdp(p, "comments")}
                          >
                            ＋ <span>Discuss</span>
                          </button>
                        </div>

                        <button
                          type="button"
                          className="quickadd"
                          aria-label={`Quick add ${p.name} to bag`}
                          onClick={() => addPoolItem(p)}
                        >
                          Quick add +
                        </button>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="marketempty" role="status">
                    {pool.length === 0 ? (
                      <>
                        <p>The marketplace catalog is loading its first picks.</p>
                        <p>
                          Explore the departments:{" "}
                          <Link href="/shop/dog">Dogs</Link> · <Link href="/shop/cat">Cats</Link> ·{" "}
                          <Link href="/shop/bird">Birds</Link> · <Link href="/shop/reptile">Reptiles</Link>{" "}
                          · <Link href="/shop/small-pet">Small pets</Link> · <Link href="/shop/fish">Fish</Link>
                        </p>
                      </>
                    ) : (
                      <>
                        <p>No products match this selection yet.</p>
                        <p>
                          <button
                            type="button"
                            className="border-0 bg-transparent cursor-pointer"
                            style={{ color: "#087b72", textDecoration: "underline" }}
                            onClick={() => {
                              setSideKey("All")
                              setSideSub(null)
                              setMarketSearch("")
                            }}
                          >
                            Reset the marketplace
                          </button>{" "}
                          or{" "}
                          <Link href={activeNode?.href ?? "/shop"} scroll={false}>
                            browse the full department ↗
                          </Link>
                        </p>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* CARE SECTION (WHITE) — real routes */}
        <section className="content section white" id="care">
          <div className="container">
            <div className="sectionhead">
              <div>
                <div className="eyebrow">Care, connected</div>
                <h2>
                  When it&apos;s time to <em>take action.</em>
                </h2>
              </div>
              <p>
                Move from discovery to a useful next step, with the right kind of support for the
                moment.
              </p>
            </div>
            <div className="servicegrid">
              <article className="service">
                <div className="servicetop">
                  <span className="serviceno">01 / IN PERSON</span>
                  <span className="serviceicon">✳</span>
                </div>
                <h3>Grooming that feels good.</h3>
                <p>
                  Explore grooming services and appointment options, starting with Memphis and
                  expanding to the wider marketplace.
                </p>
                <Link className="textlink" href="/services">
                  Explore grooming <span>↗</span>
                </Link>
              </article>

              <article className="service">
                <div className="servicetop">
                  <span className="serviceno">02 / VETERINARY</span>
                  <span className="serviceicon">＋</span>
                </div>
                <h3>Care when you have questions.</h3>
                <p>
                  Find the appropriate veterinary pathway, from general guidance to professional
                  care and urgent escalation.
                </p>
                <Link className="textlink" href="/book/vet">
                  Explore vet care <span>↗</span>
                </Link>
              </article>

              <article className="service">
                <div className="servicetop">
                  <span className="serviceno">03 / PERSONALIZED</span>
                  <span className="serviceicon">↗</span>
                </div>
                <h3>A little help choosing.</h3>
                <p>
                  Use Pawzsly to navigate products, services, and education based on the question
                  you came in with.
                </p>
                <button type="button" className="textlink" onClick={openPawzsly}>
                  Ask Pawzsly <span>↗</span>
                </button>
              </article>
            </div>
          </div>
        </section>

        {/* LEARN BAND (ORANGE) */}
        <section className="learnband" id="learn">
          <div className="container learngrid">
            <div>
              <div className="eyebrow" style={{ color: "#171916" }}>
                Learn with purpose
              </div>
              <h2>
                Better informed.
                <br />
                <em>Better prepared.</em>
              </h2>
            </div>
            <div className="learnright">
              <p>
                Make learning a natural part of pet care—from quick answers to deeper lessons
                through the Learning Academy, Pawzsly U, and Pet Education Center.
              </p>
              <Link className="btn" href="/learn">
                Explore learning <span>↗</span>
              </Link>
            </div>
          </div>
        </section>

        {/* EDUCATION SECTION */}
        <section className="content section" id="education">
          <div className="container">
            <div className="sectionhead">
              <div>
                <div className="eyebrow">The learning ecosystem</div>
                <h2>
                  Knowledge for the <em>whole journey.</em>
                </h2>
              </div>
              <p>
                Helpful information should meet people where they are, then give them a way to go
                deeper.
              </p>
            </div>
            <div className="servicegrid">
              <article className="service">
                <div className="servicetop">
                  <span className="serviceno">01 / LEARNING ACADEMY</span>
                  <span className="serviceicon">↗</span>
                </div>
                <h3>Learn what matters now.</h3>
                <p>Practical explainers and learning paths for everyday pet ownership.</p>
                <Link className="textlink" href="/learn">
                  Explore the academy <span>↗</span>
                </Link>
              </article>

              <article className="service">
                <div className="servicetop">
                  <span className="serviceno">02 / PAWZSLY U</span>
                  <span className="serviceicon">↗</span>
                </div>
                <h3>Build your knowledge.</h3>
                <p>Structured lessons designed to make animal care easier to understand.</p>
                <Link className="textlink" href="/pawzsly-u">
                  Explore Pawzsly U <span>↗</span>
                </Link>
              </article>

              <article className="service">
                <div className="servicetop">
                  <span className="serviceno">03 / PET EDUCATION CENTER</span>
                  <span className="serviceicon">↗</span>
                </div>
                <h3>Find a trusted starting point.</h3>
                <p>Browse useful guidance and discover what to ask next.</p>
                <button type="button" className="textlink" onClick={openPawzsly}>
                  Ask a question <span>↗</span>
                </button>
              </article>
            </div>
          </div>
        </section>

        {/* NEWSLETTER (TEAL) — REAL POST */}
        <section className="newsletter">
          <div className="container newsinner">
            <div>
              <h2>Good things for good companions.</h2>
              <p>Get useful care ideas, new discoveries, and updates from All About Pawz.</p>
            </div>
            <form id="newsForm" onSubmit={handleNewsletterSubmit}>
              <div className="newsform">
                <input
                  id="email"
                  type="email"
                  value={newsletterEmail}
                  onChange={(e) => setNewsletterEmail(e.target.value)}
                  placeholder="Your email address"
                  aria-label="Your email address"
                  required
                />
                <button className="btn" type="submit">
                  Keep me in the loop <span>↗</span>
                </button>
              </div>
              {newsletterFeedback && (
                <div className="formfeedback" id="formFeedback" aria-live="polite">
                  {newsletterFeedback}
                </div>
              )}
            </form>
          </div>
        </section>
      </main>

      {/* FOOTER — the landing's streamlined footer, pure #ffffff */}
      <footer>
        <div className="container">
          <div className="footgrid">
            <div className="footbrand">
              <Link className="brand" href="/">
                <b>p</b>
                <span>
                  all about <span>pawz.</span>
                </span>
              </Link>
              <p>A global marketplace for the animals who make life better.</p>
              <div className="contact">
                699 Waring Rd, Memphis, TN 38122
                <br />
                <a href="tel:+19017221114">(901) 722-1114</a>
                <br />
                <a href="mailto:booking@aapawz.com">booking@aapawz.com</a>
                <br />
                <br />
                Tue–Sat 9am–6pm · Sun 10am–4pm
                <br />
                Monday closed
              </div>
            </div>

            <div className="footcol">
              <h3>Company</h3>
              <Link href="/about">About Us</Link>
              <Link href="/services">Services</Link>
              <Link href="/process">Our Process</Link>
              <Link href="/pricing">Pricing</Link>
              <Link href="/gallery">Gallery</Link>
            </div>

            <div className="footcol">
              <h3>Care &amp; Help</h3>
              <Link href="/book">Book</Link>
              <Link href="/docs/help/contact/contact-us">Contact</Link>
              <Link href="/faq">FAQ / Policies</Link>
              <Link href="/learn">Learn</Link>
              <button type="button" className="footlink" onClick={openPawzsly}>
                AI teletriage
              </button>
            </div>

            <div className="footcol">
              <h3>Marketplace</h3>
              <Link href="/shop">Shop All</Link>
              <Link href="/subscriptions">Subscription Perks</Link>
              <Link href="/gift-cards">Gift Cards</Link>
              <Link href="/offers">Promo</Link>
              <Link href="/seller">Become a Seller</Link>
            </div>

            <div className="footcol">
              <h3>Account</h3>
              {sessionUser ? (
                <>
                  <Link href="/customer/dashboard">My Account</Link>
                  <Link href="/customer/orders">Order History</Link>
                  <Link href="/customer/appointments">Appointments</Link>
                  <Link href="/pawzsly-u">Enroll in Pawzsly U</Link>
                  <button type="button" className="footlink" onClick={handleSignOut}>
                    Sign Out
                  </button>
                </>
              ) : (
                <>
                  <Link href="/access-customer">Sign In</Link>
                  <Link href="/access-customer">Create Account</Link>
                  <Link href="/customer/orders/wish-list">Wish List</Link>
                  <Link href="/pawzsly-u">Enroll in Pawzsly U</Link>
                  <Link href="/docs">Find Help</Link>
                </>
              )}
            </div>
          </div>

          {/* Trademark logo — hanging right at the restrained size */}
          <div className="footmark">
            <img
              src="/AaPAWZFOOGTERLOGOTRANAPARENT.png"
              alt="All About Pawz"
              className="footmarkimg"
            />
          </div>

          <div className="footbottom">
            <span>© 2026 All About Pawz · All creatures welcome.</span>
            <div className="social">
              <a href="https://www.facebook.com/allaboutpawz" target="_blank" rel="noopener noreferrer" aria-label="All About Pawz on Facebook">
                f
              </a>
              <a href="https://www.instagram.com/allaboutpawz" target="_blank" rel="noopener noreferrer" aria-label="All About Pawz on Instagram">
                ig
              </a>
              <a href="https://www.tiktok.com/@allaboutpawz" target="_blank" rel="noopener noreferrer" aria-label="All About Pawz on TikTok">
                tk
              </a>
              <a href="https://www.pinterest.com/allaboutpawz" target="_blank" rel="noopener noreferrer" aria-label="All About Pawz on Pinterest">
                p
              </a>
            </div>
            <Link href="/policies">Privacy &amp; accessibility</Link>
          </div>
        </div>
      </footer>

      {/* MOBILE BOTTOM BAR — Pawzsly / Shop / Search / Account */}
      <nav className="mobilebar" aria-label="Quick navigation">
        <button type="button" id="mobileMenu" onClick={openPawzsly}>
          <svg viewBox="0 0 24 24">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
          Pawzsly
        </button>
        <button type="button" onClick={scrollToProducts}>
          <svg viewBox="0 0 24 24">
            <path d="M5 8h14l-1 12H6L5 8Z" />
            <path d="M9 9V6a3 3 0 0 1 6 0v3" />
          </svg>
          Shop
        </button>
        <button
          type="button"
          id="mobileSearch"
          onClick={() => globalSearchRef.current?.focus()}
        >
          <svg viewBox="0 0 24 24">
            <circle cx="10.8" cy="10.8" r="6.8" />
            <path d="m16 16 5 5" />
          </svg>
          Search
        </button>
        {!sessionUser ? (
          <button type="button" id="mobileAccount" onClick={() => router.push("/access-customer")}>
            <svg viewBox="0 0 24 24">
              <circle cx="12" cy="8" r="3.5" />
              <path d="M4.5 21v-1.8a7.5 7.5 0 0 1 15 0V21" />
            </svg>
            Account
          </button>
        ) : (
          <button type="button" id="mobileAccount" onClick={openAccount}>
            <svg viewBox="0 0 24 24">
              <circle cx="12" cy="8" r="3.5" />
              <path d="M4.5 21v-1.8a7.5 7.5 0 0 1 15 0V21" />
            </svg>
            Account
          </button>
        )}
      </nav>

      {/* SEARCH PANEL OVERLAY — submits to the real catalog search */}
      <div
        className={`searchpanel ${isSearchOpen ? "open" : ""}`}
        id="searchPanel"
        role="dialog"
        aria-modal="true"
        aria-label="Search All About Pawz"
      >
        <div className="container searchinner">
          <div className="searchhead">
            <Link className="brand" href="/">
              <b>p</b>
              <span>
                all about <span>pawz.</span>
              </span>
            </Link>
            <button className="close" id="searchClose" aria-label="Close search" onClick={() => setIsSearchOpen(false)}>
              ×
            </button>
          </div>
          <h2>
            What are you
            <br />
            looking for?
          </h2>
          <form className="searchline" id="searchForm" onSubmit={handleSearchSubmit}>
            <input
              ref={searchInputRef}
              id="searchInput"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Products, care, questions…"
              aria-label="Search products, care, and questions"
            />
            <button className="icon" type="submit" aria-label="Submit search">
              <svg viewBox="0 0 24 24">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </button>
          </form>
          <div className="suggestions">
            {([
              { label: "Dog grooming", href: "/services" },
              { label: "Cat essentials", href: "/shop/cat" },
              { label: "Start a triage", href: "pawzsly" },
              { label: "Learning Academy", href: "/learn" },
            ] as { label: string; href: string }[]).map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => {
                  setIsSearchOpen(false)
                  if (s.href === "pawzsly") openPawzsly()
                  else router.push(s.href)
                }}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ACCOUNT DRAWER — real session + the real portal tree */}
      <div
        className={`backdrop ${isAccountOpen ? "open" : ""}`}
        id="accountBackdrop"
        onClick={closeAccount}
      />
      <aside
        className={`drawer account-drawer bg-white ${isAccountOpen ? "open" : ""}`}
        id="accountDrawer"
        role="dialog"
        aria-modal="true"
        aria-label="Account management"
        aria-hidden={!isAccountOpen}
        style={{ backgroundColor: "#ffffff" }}
      >
        <div className="p-6 md:p-8 flex flex-col h-full overflow-y-auto bg-white text-[#171916]">
          <div className="flex items-start justify-between mb-6">
            <div>
              <h2 className="font-serif text-2xl font-normal tracking-wide text-[#171916] uppercase">
                HI, {((sessionUser?.name || "there").trim().split(/\s+/)[0] || "THERE").toUpperCase()}
              </h2>
              <p className="text-xs text-[var(--muted)] font-mono mt-1">
                {sessionUser?.email || "Your account"}
              </p>
            </div>
            <button
              type="button"
              className="close -mr-1 -mt-1"
              aria-label="Close account menu"
              onClick={closeAccount}
            >
              ×
            </button>
          </div>

          {sessionUser ? (
            <>
              <Link
                href="/customer/dashboard"
                onClick={closeAccount}
                style={{ backgroundColor: "#171916", color: "#ffffff" }}
                className="w-full py-3.5 px-4 flex items-center justify-between font-mono text-[11px] tracking-wider uppercase hover:bg-[var(--teal)] transition-colors mb-6"
              >
                <span className="flex items-center gap-3">
                  <LayoutGrid className="w-4 h-4 stroke-[2]" />
                  GO TO MY ACCOUNT
                </span>
                <ChevronRight className="w-4 h-4 stroke-[2]" />
              </Link>

              <div className="space-y-6 flex-1 text-sm text-[#171916]">
                {ACCOUNT_LINKS.map((group) => (
                  <div key={group.category || "core"}>
                    {group.category && (
                      <div className="font-mono text-[10px] tracking-[0.12em] uppercase text-[#888e86] font-bold mb-2">
                        {group.category}
                      </div>
                    )}
                    <div className="space-y-0.5">
                      {group.items.map((item) => {
                        const Icon = item.icon
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            onClick={closeAccount}
                            className="flex items-center gap-3.5 py-2.5 px-1 hover:text-[var(--teal)] hover:translate-x-1 transition-all text-left"
                          >
                            <Icon className="w-4 h-4 stroke-[1.8] text-[var(--muted)]" />
                            <span className="font-medium text-[13px]">{item.label}</span>
                          </Link>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-6 mt-6 border-t border-[var(--line)]">
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="w-full py-3 px-4 border border-[var(--line)] bg-white hover:bg-[#171916] hover:text-white transition-colors flex items-center justify-center gap-2 font-mono text-[11px] uppercase tracking-wider text-[#171916] cursor-pointer"
                >
                  <LogOut className="w-4 h-4 stroke-[1.8]" />
                  <span>SIGN OUT</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-[var(--muted)] mb-6">
                Sign in to see your orders, appointments, pets, and learning in one place.
              </p>
              <Link
                href="/access-customer"
                onClick={closeAccount}
                style={{ backgroundColor: "#171916", color: "#ffffff" }}
                className="w-full py-3.5 px-4 flex items-center justify-center font-mono text-[11px] tracking-wider uppercase hover:bg-[var(--teal)] transition-colors"
              >
                SIGN IN
              </Link>
            </>
          )}
        </div>
      </aside>

      {/* ================================================================
          PDP OVERLAY — full-screen product detail. Real variants via
          /api/shop/pdp, real cart, real guest-checkout hand-off.
          ================================================================ */}
      {pdp && (
        <div
          className="pdp open"
          id="productPage"
          role="dialog"
          aria-modal="true"
          aria-label={`${pdpName} product details`}
        >
          <div className="pdpbar">
            <button className="backmarket" id="backMarket" onClick={closePdp}>
              ← Back to marketplace
            </button>
            <span className="micro">ALL ABOUT PAWZ / PRODUCT DETAILS</span>
            <button className="icon" id="closePdp" aria-label="Close product page" onClick={closePdp} ref={pdpCloseRef}>
              ✕
            </button>
          </div>

          <div className="pdpbody" id="pdpBody">
            {pdp.loading && !pdp.data && !pdp.fallback ? (
              <div className="pdploading" role="status">
                Loading product details…
              </div>
            ) : (
              <>
                <div className="pdpgrid">
                  {/* LEFT — gallery + review box */}
                  <div>
                    <div className="pdpgallery">
                      <div
                        className="pdpimage"
                        role="button"
                        tabIndex={0}
                        aria-label="Zoom product image"
                        onClick={() => pdpImages[0] && setZoomUrl(pdpImages[0].url)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault()
                            if (pdpImages[0]) setZoomUrl(pdpImages[0].url)
                          }
                        }}
                      >
                        {pdpImages[0] ? (
                          <img src={pdpImages[0].url} alt={pdpImages[0].alt || pdpName} referrerPolicy="no-referrer" />
                        ) : null}
                      </div>
                    </div>
                    <p className="pdp-gallery-hint">Tap the image to zoom · Full media on the product page</p>

                    <div className="reviewbox">
                      <div className="review-summary">
                        <div>
                          {pdpRating.ratingAvg != null && pdpRating.ratingCount > 0 ? (
                            <>
                              <span className="review-stars">
                                <Stars avg={pdpRating.ratingAvg} />
                              </span>
                              <strong>
                                {pdpRating.ratingAvg.toFixed(1)} ({pdpRating.ratingCount} review
                                {pdpRating.ratingCount === 1 ? "" : "s"})
                              </strong>
                            </>
                          ) : (
                            <strong>No reviews yet</strong>
                          )}
                          <p>
                            {pdpRating.ratingCount > 0
                              ? "Rating rollup from verified catalog data."
                              : "This listing hasn't been reviewed yet — be the first after your order arrives."}
                          </p>
                        </div>
                        <button
                          type="button"
                          className="review-jump"
                          onClick={() =>
                            commentsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
                          }
                        >
                          Read reviews ↓
                        </button>
                      </div>
                      <div className="review-connection">
                        Verified buyer reviews, customer photos, and seller replies live on the{" "}
                        <Link href={`/products/${pdp.slug}`}>full product page ↗</Link>
                      </div>
                    </div>
                  </div>

                  {/* RIGHT — info column */}
                  <div className="pdpinfo">
                    <div className="eyebrow">
                      {[pdpKind || null, pdpBadge].filter(Boolean).join(" / ") || "Marketplace product"}
                    </div>
                    <h1>{pdpName}</h1>
                    <RatingLine item={pdpRating} />
                    <div className="pdpprice">
                      {pdpPriceCents != null ? money(pdpPriceCents) : "Price at checkout"}
                      {pdpCompareAt && pdpPriceCents && pdpCompareAt > pdpPriceCents ? (
                        <s>{money(pdpCompareAt)}</s>
                      ) : null}
                    </div>
                    <div className="pdpnote">Transparent pricing · Shipping calculated before payment</div>

                    <p className="pdpdesc">
                      {pdpDescription ||
                        "Full specifications, materials, and care guidance live on the product page."}
                    </p>

                    <div className="product-social">
                      <button type="button" onClick={handleShare}>
                        ↗ Share product
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          commentsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
                        }
                      >
                        ♡ Questions &amp; comments
                      </button>
                    </div>

                    <div className="pdpdivider" />

                    <div className="optionlabel">
                      <span>Choose an option</span>
                      <span aria-live="polite">
                        {pdpOptions.length > 0
                          ? pdpOption ?? pdpOptions[0]?.label
                          : "Standard"}
                      </span>
                    </div>
                    <div className="optionrow">
                      {(pdpOptions.length > 0
                        ? pdpOptions
                        : [{ label: "Standard", priceCents: null, inStock: true }]
                      ).map((o) => (
                        <button
                          key={o.label}
                          type="button"
                          className={`option ${(pdpOption ?? (pdpOptions.length > 0 ? pdpOptions[0]?.label : "Standard")) === o.label ? "active" : ""}`}
                          aria-pressed={(pdpOption ?? (pdpOptions.length > 0 ? pdpOptions[0]?.label : "Standard")) === o.label}
                          onClick={() => setPdpOption(o.label)}
                        >
                          {o.label}
                        </button>
                      ))}
                    </div>

                    <div className="optionlabel">
                      <span>Quantity</span>
                      <span>{pdpInStock ? "In stock" : "Backorder"}</span>
                    </div>
                    <div className="pdpbuy">
                      <div className="qty" aria-label="Quantity">
                        <button
                          type="button"
                          aria-label="Decrease quantity"
                          onClick={() => setPdpQty((q) => Math.max(1, q - 1))}
                        >
                          −
                        </button>
                        <span id="qtyValue">{pdpQty}</span>
                        <button
                          type="button"
                          aria-label="Increase quantity"
                          onClick={() => setPdpQty((q) => Math.min(99, q + 1))}
                        >
                          +
                        </button>
                      </div>
                      <button type="button" className="btn primary" id="pdpAdd" onClick={handlePdpAdd}>
                        Add to bag · {pdpPriceCents != null ? money(pdpPriceCents * pdpQty) : "—"}
                      </button>
                      <button
                        type="button"
                        className="btn pdpcheckout"
                        id="pdpCheckout"
                        onClick={handlePdpGuestCheckout}
                      >
                        Checkout as guest →
                      </button>
                    </div>

                    <div className="shipnote">
                      <span>✓</span> Guest checkout · No account required
                      <br />
                      <span>✓</span> Shipping and delivery terms shown before payment
                    </div>

                    <div className="delivery-card">
                      <strong>Delivery &amp; returns</strong>
                      <p>
                        Free standard shipping on orders over $49. In-store pickup available at 699
                        Waring Rd, Memphis. Free 30-day returns.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          const accord = document.querySelector<HTMLDetailsElement>("#productPage details[data-delivery]")
                          if (accord) {
                            accord.open = true
                            accord.scrollIntoView({ behavior: "smooth", block: "center" })
                          }
                        }}
                      >
                        View delivery details ↓
                      </button>
                    </div>

                    <div className="pdpaccord">
                      <details open>
                        <summary>Product details</summary>
                        <p>
                          {pdpDescription ||
                            pdp?.data?.specifications?.trim() ||
                            "Key details, sizing, and use guidance are maintained on the full product page."}
                        </p>
                      </details>
                      <details>
                        <summary>Materials &amp; care</summary>
                        <p>
                          {[
                            pdp?.data?.ingredients ? `Ingredients: ${pdp.data.ingredients}` : null,
                            pdp?.data?.directions ? `Directions: ${pdp.data.directions}` : null,
                          ]
                            .filter(Boolean)
                            .join(" ") ||
                            "Materials and care guidance for this listing are provided by the seller on the product page."}
                        </p>
                      </details>
                      <details data-delivery>
                        <summary>Delivery &amp; returns</summary>
                        <p>
                          Free standard shipping on orders over $49 with live door-to-door tracking.
                          Temperature-monitored transit for nutrition and wellness items. Free 30-day
                          returns — if an item arrives damaged or isn&apos;t right, we make it right.
                          In-store pickup at 699 Waring Rd, Memphis (usually ready within 2 hours
                          during store hours).
                        </p>
                      </details>
                      <details>
                        <summary>About the seller</summary>
                        <p>
                          {pdpSeller ? (
                            <>
                              Sold by{" "}
                              {pdpSeller.href ? (
                                <Link href={pdpSeller.href}>{pdpSeller.name}</Link>
                              ) : (
                                <strong>{pdpSeller.name}</strong>
                              )}{" "}
                              — marketplace seller details, fulfillment information, and the shop
                              profile are shown on the seller page.
                            </>
                          ) : (
                            "Seller profile and fulfillment details are shown on the product page."
                          )}
                        </p>
                      </details>
                    </div>
                  </div>
                </div>

                {/* QUESTIONS & COMMENTS — local demo, honestly labeled */}
                <div className="product-comments" id="productComments" ref={commentsRef}>
                  <h3>Questions &amp; comments</h3>
                  <p>
                    Ask a question or share experience with this product. Comments posted here are a
                    local preview — marketplace Q&amp;A connects to the product page.
                  </p>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      const value = commentText.trim()
                      if (!value) return
                      setComments((prev) => [{ text: value }, ...prev])
                      setCommentText("")
                      triggerToast("Comment added to this preview only")
                    }}
                  >
                    <textarea
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      maxLength={500}
                      placeholder="Ask a product question or leave a comment…"
                      aria-label="Product comment"
                    />
                    <button className="btn quiet" type="submit">
                      Post comment
                    </button>
                  </form>
                  <div className="comment-list" aria-live="polite">
                    {comments.map((c, i) => (
                      <div className="comment-entry" key={i}>
                        <p>{c.text}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* YOU MIGHT ALSO LIKE — real pool picks */}
                {related.length > 0 && (
                  <div className="pdpreviews">
                    <div className="eyebrow">You may also like</div>
                    <h2>You might also like</h2>
                    <div className="products marketgrid">
                      {related.map((p) => (
                        <article key={p.id} className="product marketcard">
                          <button
                            type="button"
                            className="marketopen"
                            aria-label={`View ${p.name}`}
                            onClick={() => openPdp(p)}
                          >
                            <div className="productphoto">
                              {p.image && (
                                <img src={p.image} alt={p.alt} loading="lazy" referrerPolicy="no-referrer" />
                              )}
                              {p.badge && <span className="badge">{p.badge}</span>}
                            </div>
                            <div className="productinfo">
                              <div className="kind">{p.kind}</div>
                              <h3>{p.name}</h3>
                              <div className="productbottom">
                                <strong>{money(p.priceCents)}</strong>
                                <span>View product ↗</span>
                              </div>
                            </div>
                          </button>
                        </article>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ZOOM LIGHTBOX */}
      {zoomUrl && (
        <div
          className="zoomview open"
          id="zoomview"
          role="dialog"
          aria-modal="true"
          aria-label="Zoomed product image"
          onClick={() => setZoomUrl(null)}
        >
          <img src={zoomUrl} alt="Zoomed product image" referrerPolicy="no-referrer" />
        </div>
      )}

      {/* TOAST — real cart/wishlist confirmations */}
      <div className={`toast ${toastVisible ? "show" : ""}`} id="toast" role="status" aria-live="polite">
        {toastMessage}
      </div>
    </div>
  )
}
