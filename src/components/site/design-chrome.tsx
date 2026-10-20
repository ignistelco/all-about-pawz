"use client"

// ---------------------------------------------------------------------------
// DesignChrome — the aapawz-landing design (github.com/planvirymarketplace-
// max/aapawz-landing, reference copy in design-imports/aapawz-landing) as
// the GLOBAL chrome for every public page (Task A, marketplace conversion).
//
// Extracted VERBATIM in structure + styling from the LIVE landing
// (src/components/site/landing/AapawzLanding.tsx — the design's chrome
// already wired to the real application), so the two surfaces render the
// identical chrome:
//   • announcement bar (teal, mono)
//   • header — head-start (hamburger + search button), brand, nav
//     (SHOP mega / BOOK CARE mega / LEARN / PAWZSLY AI ↗), head-actions
//     (account + bag icons), the two mega panels
//   • newsletter band (teal) → real POST /api/newsletter/subscribe
//   • streamlined pure-white footer (the landing's 6 columns, every link on
//     its real route; trademark logo .footmark hanging right; footbottom)
//   • mobile bottom bar (Pawzsly / Shop / Search / Account)
//   • search panel overlay → /shop?q=… and account drawer (real session +
//     the REAL customer-portal tree + GO TO MY ACCOUNT → /customer/dashboard
//     + real POST /api/auth/logout) + toast host
//
// REAL wiring (identical to the landing):
//   – hamburger (header + mobile bar) dispatches the "pawzsly:open" window
//     event → the REAL root-layout Pawzsly AI drawer slides in FROM THE
//     LEFT (the design's hamburger IS the AI entry; the orange side tab is
//     hidden while this chrome is mounted — see landing.css).
//   – bag icon = the real shared cart (useCart) → /shop/bag.
//   – account icon signed out → /access-customer; signed in → the drawer.
//   – search submit → /shop?q=… (the live catalog search destination).
//   – mega links route via MEGA_HREF (real department + booking routes).
//
// PUBLIC INTERFACE — the same slot contract the old SiteChrome exposed:
//   <DesignChrome subNav={…}>{children}</DesignChrome>
// The subNav slot renders DIRECTLY UNDER the header (where SiteChrome
// rendered the Help Center band inside its sticky block); the children
// render in <main> below it. Page content stays byte-identical.
//
// CSS scoping follows the market.css precedent: the chrome's own markup
// carries the design classes and renders inside .pawz-landing.pawz-site-chrome
// subtrees (announcement+header at the top, newsletter+footer+overlays at
// the bottom) — while {children} and {subNav} render OUTSIDE those subtrees,
// so ZERO design styles bleed into page content (pages keep their own
// Tailwind / seo-pages / hc-scope styling).
// ---------------------------------------------------------------------------

import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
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
  ShieldCheck,
  PawPrint,
  CreditCard,
  Home,
  Bell,
  Sparkles,
  Handshake,
  HelpCircle,
  LogOut,
} from "lucide-react"
import { useCart } from "@/lib/wizard/cart-store"

// Real destinations for the mega-menu links — identical to the landing's
// MEGA_HREF map. The 'pawzsly' sentinel opens the REAL Pawzsly chat drawer.
const MEGA_HREF: Record<string, string> = {
  Dog: "/shop/dog",
  Cat: "/shop/cat",
  Bird: "/shop/bird",
  Reptiles: "/shop/reptile",
  "Small Animal": "/shop/small-pet",
  All: "/shop",
  Grooming: "/book/appointment",
  Veterinary: "/book/vet",
  Virtual: "/book/consultation",
  Location: "/docs/help/contact/contact-us",
  Triage: "pawzsly",
  AI: "pawzsly",
}

// The customer-portal tree — the SAME routes the site chrome's account
// drawer and the portal sidebar render, so this drawer is the real map,
// not a mockup (identical to the landing's ACCOUNT_LINKS).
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
      { label: "Insurance", icon: ShieldCheck, href: "/customer/health/insurance" },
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

const MEGA_DATA = {
  shop: {
    k: "Find their kind of good",
    h: "Shop with your animal in mind.",
    p: "Start with the animal, then discover the categories that belong in their world.",
    links: [
      ["Dog essentials", "Dog"],
      ["Cat essentials", "Cat"],
      ["Bird supplies", "Bird"],
      ["Reptile habitat", "Reptiles"],
      ["Small animal care", "Small Animal"],
      ["Browse all products", "All"],
    ] as [string, string][],
    f: "A more thoughtful way to fill the basket.",
  },
  care: {
    k: "Care, connected",
    h: "The right support, at the right time.",
    p: "Discover in-person services, veterinary pathways, and guided help.",
    links: [
      ["Dog grooming", "Grooming"],
      ["Veterinary care", "Veterinary"],
      ["Virtual guidance", "Virtual"],
      ["Start a triage", "Triage"],
      ["Find local care", "Location"],
      ["Ask Pawzsly", "AI"],
    ] as [string, string][],
    f: "Start with what you need. We’ll help you find the next step.",
  },
}

export type DesignSessionUser = { name: string; email?: string } | null

export function DesignChrome({
  children,
  subNav,
}: {
  children: ReactNode
  /** Surface sub-navigation rendered DIRECTLY UNDER the header — the same
   *  slot the old SiteChrome filled (the Help Center passes its mega-menu
   *  band here). Renders OUTSIDE the .pawz-landing scope so the band keeps
   *  its own styles; the header's mega panel overlays it exactly like the
   *  landing's mega overlays the hero. */
  subNav?: ReactNode
}) {
  const router = useRouter()

  // ---- REAL bag (the shared cart store — hydration-gated so SSR markup
  // is stable and the count never flashes or mismatches) ----
  const cartItems = useCart((s) => s.items)
  const emptySubscribe = () => () => {}
  const cartHydrated = useSyncExternalStore(emptySubscribe, () => true, () => false)
  const cartCount = cartHydrated ? cartItems.reduce((n, i) => n + i.quantity, 0) : 0

  // ---- REAL session (same no-store fetch the landing + market chrome
  // use). Signed out => the account icon routes to the real sign-in flow;
  // signed in => the account drawer opens with the real portal routes. ----
  const [sessionUser, setSessionUser] = useState<DesignSessionUser>(null)
  useEffect(() => {
    const ctrl = new AbortController()
    fetch("/api/auth/portal-session", { cache: "no-store", signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setSessionUser(d && d.user ? { name: d.user.name, email: d.user.email } : null))
      .catch(() => {})
    return () => ctrl.abort()
  }, [])

  // If the chrome unmounts while a panel has body.scroll locked (e.g. an
  // account-drawer link navigates away), release the lock.
  useEffect(() => () => {
    document.body.classList.remove("lock")
  }, [])

  // ---- toast (sign-out confirmation, etc.) ----
  const [toastMessage, setToastMessage] = useState("")
  const [toastVisible, setToastVisible] = useState(false)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const triggerToast = (msg: string) => {
    setToastMessage(msg)
    setToastVisible(true)
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setToastVisible(false), 2500)
  }

  // ---- mega menu ----
  const [activeMega, setActiveMega] = useState<"shop" | "care" | null>(null)

  // ---- search panel ----
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const searchInputRef = useRef<HTMLInputElement>(null)

  const openSearch = () => {
    setIsSearchOpen(true)
    setTimeout(() => {
      searchInputRef.current?.focus()
    }, 50)
  }

  const closeSearch = useCallback(() => {
    setIsSearchOpen(false)
  }, [])

  // ---- account drawer ----
  const [isAccountOpen, setIsAccountOpen] = useState(false)

  const openAccount = () => {
    setIsAccountOpen(true)
    document.body.classList.add("lock")
  }

  const closeAccount = useCallback(() => {
    setIsAccountOpen(false)
    document.body.classList.remove("lock")
  }, [])

  // Real sign-out — same call the site chrome's account sheet makes.
  const handleSignOut = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" })
    } catch {
      // sign-out is best-effort; the session cookie is the truth
    }
    setSessionUser(null)
    closeAccount()
    triggerToast("Signed out")
    router.refresh()
  }

  // The hamburger IS THE AI (owner ruling 2026-10-20): it opens the REAL
  // root-layout Pawzsly chat, which slides in FROM THE LEFT. The orange
  // companion tab is hidden under this chrome (landing.css).
  const openPawzsly = () => {
    closeAccount()
    closeSearch()
    window.dispatchEvent(new Event("pawzsly:open"))
  }

  // ---- keyboard: Cmd+K → search, Escape closes the panels ----
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        openSearch()
      }
      if (e.key === "Escape") {
        if (isAccountOpen) closeAccount()
        if (isSearchOpen) closeSearch()
        if (activeMega) setActiveMega(null)
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isAccountOpen, isSearchOpen, activeMega, closeAccount, closeSearch])

  // Close the mega menu on outside click. Scoped to THIS header
  // ([data-pawz-head]) because chrome pages can carry other <header>
  // elements in their content (e.g. the Help Center band in the subNav
  // slot) — clicks there are outside the design header and must close it.
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest("[data-pawz-head]")) {
        setActiveMega(null)
      }
    }
    document.addEventListener("click", handleClickOutside)
    return () => document.removeEventListener("click", handleClickOutside)
  }, [])

  // ---- search submits → the REAL catalog search ----
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const q = searchQuery.trim()
    if (!q) return
    closeSearch()
    setSearchQuery("")
    router.push(`/shop?q=${encodeURIComponent(q)}`)
  }

  // ---- newsletter → the real subscribe endpoint (same call the landing
  // and the site footer make) ----
  const [newsletterEmail, setNewsletterEmail] = useState("")
  const [newsletterFeedback, setNewsletterFeedback] = useState<string | null>(null)
  const handleNewsletterSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newsletterEmail || !newsletterEmail.includes("@")) return
    try {
      const r = await fetch("/api/newsletter/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: newsletterEmail, source: "site-chrome" }),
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

  // The bag icon opens the REAL bag page — the shared cart's destination.
  const handleCartClick = () => {
    router.push("/shop/bag")
  }

  return (
    <div className="pawz-site-shell flex min-h-screen flex-col bg-white">
      {/* ============ TOP CHROME — announcement bar + header + mega ============ */}
      <div className="pawz-landing pawz-site-chrome">
        {/* 1. ANNOUNCEMENT BAR */}
        <div className="announcement">
          CARE, COMMERCE &amp; CURIOSITY — ALL IN ONE PLACE{" "}
          <a href="#start">Explore the experience ↗</a>
        </div>

        {/* 2. HEADER */}
        <header data-pawz-head>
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
              <button
                className="searchbtn"
                id="searchOpen"
                onClick={openSearch}
                aria-label="Open search"
              >
                <svg viewBox="0 0 24 24">
                  <circle cx="10.8" cy="10.8" r="6.8" />
                  <path d="m16 16 5 5" />
                </svg>
                <span>Search anything</span>
                <span className="mono">⌘ K</span>
              </button>
            </div>

            <Link className="brand" href="/">
              <b>p</b>
              <span>
                all about <span>pawz.</span>
              </span>
            </Link>

            <nav className="nav">
              <button
                type="button"
                className="navlink bg-transparent border-0"
                aria-expanded={activeMega === "shop"}
                onClick={() =>
                  setActiveMega((prev) => (prev === "shop" ? null : "shop"))
                }
              >
                Shop
              </button>
              <button
                type="button"
                className="navlink bg-transparent border-0"
                aria-expanded={activeMega === "care"}
                onClick={() =>
                  setActiveMega((prev) => (prev === "care" ? null : "care"))
                }
              >
                Book care
              </button>
              <Link className="navlink" href="/learn">
                Learn
              </Link>
              <button
                type="button"
                className="navlink bg-transparent border-0"
                onClick={openPawzsly}
              >
                Pawzsly AI ↗
              </button>
            </nav>

            <div className="head-actions">
              {!sessionUser ? (
                <Link
                  href="/access-customer"
                  className="icon"
                  aria-label="Sign in to your account"
                >
                  <svg viewBox="0 0 24 24">
                    <circle cx="12" cy="8" r="3.5" />
                    <path d="M4.5 21v-1.8a7.5 7.5 0 0 1 15 0V21" />
                  </svg>
                </Link>
              ) : (
                <button
                  className="icon"
                  id="account"
                  aria-label="My account"
                  onClick={openAccount}
                >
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
                onClick={handleCartClick}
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

            {/* Mega menu dropdown */}
            <div className={`mega ${activeMega ? "open" : ""}`} id="mega">
              {activeMega && (
                <div className="container megainner" id="megaInner">
                  <div>
                    <div className="eyebrow">{MEGA_DATA[activeMega].k}</div>
                    <h3>{MEGA_DATA[activeMega].h}</h3>
                    <p>{MEGA_DATA[activeMega].p}</p>
                  </div>
                  <div className="megalinks">
                    {MEGA_DATA[activeMega].links.map(([label, val]) => (
                      <button
                        key={label}
                        type="button"
                        className="border-0 bg-transparent cursor-pointer"
                        onClick={() => {
                          // Real routes — 'pawzsly' opens the real chat drawer.
                          const href = MEGA_HREF[val]
                          if (href === "pawzsly") {
                            openPawzsly()
                          } else if (href) {
                            router.push(href)
                          }
                          setActiveMega(null)
                        }}
                      >
                        {label}
                        <span>↗</span>
                      </button>
                    ))}
                  </div>
                  <div className="megafeature">
                    <span className="micro">
                      ALL ABOUT PAWZ / {activeMega.toUpperCase()}
                    </span>
                    <strong>{MEGA_DATA[activeMega].f}</strong>
                    <a
                      href="#start"
                      onClick={() => setActiveMega(null)}
                    >
                      Find your next step ↗
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>
      </div>

      {/* ============ SUBNAV — renders DIRECTLY UNDER the header, the same
          slot SiteChrome filled (the Help Center band rides here). Kept
          OUTSIDE the .pawz-landing scope so the band keeps its own
          hc-scope/Tailwind styles — zero bleed either way. ============ */}
      {subNav ? subNav : null}

      {/* ============ PAGE CONTENT — byte-identical below the chrome ============ */}
      <main className="pawz-site-main flex-1">{children}</main>

      {/* ============ BOTTOM CHROME — newsletter + footer + mobile bar +
          overlays (search panel / account drawer / toast) ============ */}
      <div className="pawz-landing pawz-site-chrome">
        {/* NEWSLETTER SECTION (TEAL) — the design's page-bottom band, wired
            to the real subscribe endpoint. */}
        <section className="newsletter">
          <div className="container newsinner">
            <div>
              <h2>Good things for good companions.</h2>
              <p>
                Get useful care ideas, new discoveries, and updates from All
                About Pawz.
              </p>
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

        {/* FOOTER — the design's footer (restored per the owner's 2026-10-20
            ruling), every link on its real production route. Pure #ffffff.
            Trademark logo hangs right at a restrained size. */}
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
                <p>
                  A global marketplace for the animals who make life better.
                </p>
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
                <h3>Support</h3>
                <Link href="/feedback">Open a Ticket</Link>
                <Link href="/policies/refunds-returns">Start a Return</Link>
                <Link href="/feedback">Leave Feedback</Link>
                <Link href="/docs">Find Help</Link>
                <Link href="/partners">Partner Directory</Link>
                <Link href="/seller">Seller-U</Link>
              </div>

              <div className="footcol">
                <h3>Services</h3>
                <Link href="/services">All Services</Link>
                <Link href="/book/appointment">Book Grooming</Link>
                <Link href="/book/vet">Book Veterinary Care</Link>
                <button type="button" className="footlink" onClick={openPawzsly}>AI teletriage</button>
                <Link href="/process">Our Process</Link>
                <Link href="/pricing">Pricing</Link>
              </div>

              <div className="footcol">
                <h3>Shop</h3>
                <Link href="/subscriptions">Subscription Perks</Link>
                <Link href="/shop">Shop by Animal</Link>
                <Link href="/gift-cards">Gift Cards</Link>
                <Link href="/offers">Promo</Link>
                <Link href="/pet-insurance">Pet Insurance</Link>
              </div>

              <div className="footcol">
                <h3>Partners</h3>
                <Link href="/seller">Become a Seller</Link>
                <Link href="/veterinary-partners">Become a Veterinary Partner</Link>
                <Link href="/partners/grooming">Become a Grooming Partner</Link>
                <Link href="/partners/pharmacy">Become a Pharmacy Partner</Link>
              </div>

              <div className="footcol">
                <h3>Education</h3>
                <Link href="/learn">Enroll in Pawzsly U</Link>
                <Link href="/pawzsly-u">Pet Education Center</Link>
                <Link href="/pawzsly-u">Pet – Care Blog</Link>
              </div>

              <div className="footcol">
                <h3>Corporate</h3>
                <Link href="/about">About Us</Link>
                <Link href="/gallery">Gallery</Link>
                <Link href="/docs/help/contact/contact-us">Contact</Link>
                <Link href="/faq">FAQ / Policies</Link>
                <Link href="/docs/help/contact/contact-us">Investors</Link>
                <Link href="/policies/sustainability">Sustainability</Link>
                <Link href="/docs/help/contact/contact-us">Advertise With Us</Link>
                <Link href="/policies">Legal</Link>
                <Link href="/docs">Developers</Link>
              </div>
            </div>

            {/* TRADEMARK LOGO — hanging right, restrained size (owner directive) */}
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

        {/* MOBILE BOTTOM NAVIGATION BAR — the hamburger entry here is the
            AI too (same rule as the header: the nav lives in the header).
            Shop, Search, and Account hit the real routes. */}
        <nav className="mobilebar" aria-label="Quick navigation">
          <button
            type="button"
            id="mobileMenu"
            onClick={openPawzsly}
          >
            <svg viewBox="0 0 24 24">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
            Pawzsly
          </button>
          <button type="button" onClick={() => router.push("/shop")}>
            <svg viewBox="0 0 24 24">
              <path d="M5 8h14l-1 12H6L5 8Z" />
              <path d="M9 9V6a3 3 0 0 1 6 0v3" />
            </svg>
            Shop
          </button>
          <button type="button" id="mobileSearch" onClick={openSearch}>
            <svg viewBox="0 0 24 24">
              <circle cx="10.8" cy="10.8" r="6.8" />
              <path d="m16 16 5 5" />
            </svg>
            Search
          </button>
          {!sessionUser ? (
            <button
              type="button"
              id="mobileAccount"
              onClick={() => router.push("/access-customer")}
            >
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
              <button
                className="close"
                id="searchClose"
                aria-label="Close search"
                onClick={closeSearch}
              >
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
                  data-search={s.label}
                  onClick={() => {
                    closeSearch()
                    if (s.href === "pawzsly") {
                      openPawzsly()
                    } else {
                      router.push(s.href)
                    }
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ACCOUNT DRAWER BACKDROP */}
        <div
          className={`backdrop ${isAccountOpen ? "open" : ""}`}
          id="accountBackdrop"
          onClick={closeAccount}
        />

        {/* ACCOUNT DRAWER — real session + the real portal tree + real sign-out */}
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
            {/* Header — the REAL session (name + email from
                /api/auth/portal-session). */}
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
                {/* GO TO MY ACCOUNT — the real customer portal. */}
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

                {/* The REAL customer-portal tree — the same routes the site
                    chrome account drawer and the portal sidebar render. */}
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

                {/* REAL sign-out — POST /api/auth/logout. */}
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
                {/* Signed out — the real sign-in flow. */}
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

        {/* TOAST — sign-out confirmation, etc. */}
        <div
          className={`toast ${toastVisible ? "show" : ""}`}
          id="toast"
          role="status"
          aria-live="polite"
        >
          {toastMessage}
        </div>
      </div>
    </div>
  )
}
