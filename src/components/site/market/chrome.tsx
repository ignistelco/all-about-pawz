"use client"

import React, { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react"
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

// ---------------------------------------------------------------------------
// MarketChrome — the SHARED marketplace chrome for every market surface
// (Task 3, 2026-10-20): the /shop landing (Marketplace.tsx) AND all 422
// category/subcategory/merch pages render inside this exact chrome.
//
// Extracted verbatim from Task 2's Marketplace.tsx so behavior is IDENTICAL:
//   • utility announcement bar (white, hairline, locale right)
//   • market header — hamburger → REAL Pawzsly AI (window "pawzsly:open"),
//     brand → /, global search → /shop?q=… (⌘K focuses), account icon →
//     real session drawer (portal routes + REAL sign-out POST), cart icon →
//     real shared cart count → /shop/bag
//   • streamlined pure-white footer (session-conditional Account column,
//     trademark logo .footmark hanging right)
//   • mobile bottom bar (Pawzsly / Shop / Search / Account)
//   • search panel overlay + account drawer + toast host
//
// Descendants (product cards, PDP overlay) reach the toast + the AI opener
// through useMarketChrome().
// ---------------------------------------------------------------------------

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

type MarketChromeValue = {
  /** Fire the shared toast (cart confirmations, wishlist, sign-out, …). */
  toast: (msg: string) => void
  /** Open the REAL Pawzsly AI drawer (root-layout chat). */
  openPawzsly: () => void
}

const MarketChromeContext = createContext<MarketChromeValue>({
  toast: () => {},
  openPawzsly: () => {},
})

export function useMarketChrome(): MarketChromeValue {
  return useContext(MarketChromeContext)
}

export type MarketSessionUser = { name: string; email?: string } | null

// ===========================================================================
// MarketChrome — the composed shell (header + footer + overlays + toast)
// ===========================================================================

export function MarketChrome({ children }: { children: React.ReactNode }) {
  const router = useRouter()

  // ---- REAL bag (shared cart store, hydration-gated) ----
  const cartItems = useCart((s) => s.items)
  const emptySubscribe = () => () => {}
  const cartHydrated = useSyncExternalStore(emptySubscribe, () => true, () => false)
  const cartCount = cartHydrated ? cartItems.reduce((n, i) => n + i.quantity, 0) : 0

  // ---- REAL session (same no-store fetch the site chrome uses) ----
  const [sessionUser, setSessionUser] = useState<MarketSessionUser>(null)
  useEffect(() => {
    const ctrl = new AbortController()
    fetch("/api/auth/portal-session", { cache: "no-store", signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setSessionUser(d && d.user ? { name: d.user.name, email: d.user.email } : null))
      .catch(() => {})
    return () => ctrl.abort()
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

  // The REAL AI — the root-layout Pawzsly chat drawer.
  const openPawzsly = () => {
    closeAccount()
    setIsSearchOpen(false)
    window.dispatchEvent(new Event("pawzsly:open"))
  }

  // ---- keyboard: Cmd+K → global search, Escape closes the panels ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        globalSearchRef.current?.focus()
        return
      }
      if (e.key === "Escape") {
        if (isAccountOpen) closeAccount()
        if (isSearchOpen) setIsSearchOpen(false)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [isAccountOpen, isSearchOpen, closeAccount])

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

  const scrollToProducts = () => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    document.querySelector("#products")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" })
  }

  return (
    <MarketChromeContext.Provider value={{ toast: triggerToast, openPawzsly }}>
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

        <MarketHeader
          sessionUser={sessionUser}
          cartCount={cartCount}
          globalQuery={globalQuery}
          globalSearchRef={globalSearchRef}
          onGlobalQueryChange={setGlobalQuery}
          onGlobalSearchSubmit={handleGlobalSearchSubmit}
          onOpenPawzsly={openPawzsly}
          onOpenAccount={openAccount}
          onOpenSearch={() => {
            setIsSearchOpen(true)
            setTimeout(() => searchInputRef.current?.focus(), 50)
          }}
          onOpenBag={() => router.push("/shop/bag")}
        />

        <main>{children}</main>

        <MarketFooter onOpenPawzsly={openPawzsly} />

        {/* MOBILE BOTTOM BAR — Guide / Shop / Search / Account (the design's
            mobilebar: the hamburger button is "Guide" — it opens the AI
            drawer, same as the header hamburger). */}
        <nav className="mobilebar" aria-label="Quick navigation">
          <button type="button" id="mobileMenu" onClick={openPawzsly}>
            <svg viewBox="0 0 24 24">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
            Guide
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

        {/* TOAST — real cart/wishlist confirmations */}
        <div className={`toast ${toastVisible ? "show" : ""}`} id="toast" role="status" aria-live="polite">
          {toastMessage}
        </div>
      </div>
    </MarketChromeContext.Provider>
  )
}

// ===========================================================================
// MarketHeader — hamburger (AI) + brand + global search + account + bag
// ===========================================================================

export function MarketHeader({
  sessionUser,
  cartCount,
  globalQuery,
  globalSearchRef,
  onGlobalQueryChange,
  onGlobalSearchSubmit,
  onOpenPawzsly,
  onOpenAccount,
  onOpenSearch,
  onOpenBag,
}: {
  sessionUser: MarketSessionUser
  cartCount: number
  globalQuery: string
  globalSearchRef: React.RefObject<HTMLInputElement | null>
  onGlobalQueryChange: (v: string) => void
  onGlobalSearchSubmit: (e: React.FormEvent) => void
  onOpenPawzsly: () => void
  onOpenAccount: () => void
  onOpenSearch: () => void
  onOpenBag: () => void
}) {
  return (
    <header className="market-header">
      <div className="container head">
        <div className="head-start">
          <button
            className="icon"
            id="menuOpen"
            aria-label="Ask Pawzsly AI"
            onClick={onOpenPawzsly}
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

        <form className="global-search" id="globalSearchForm" role="search" onSubmit={onGlobalSearchSubmit}>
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
            onChange={(e) => onGlobalQueryChange(e.target.value)}
          />
          <kbd>⌘ K</kbd>
        </form>

        <div className="head-actions">
          <button
            className="header-action"
            id="searchOpen"
            aria-label="Open advanced search"
            onClick={onOpenSearch}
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
            <button className="icon" id="account" aria-label="My account" onClick={onOpenAccount}>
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
            onClick={onOpenBag}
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
  )
}

// ===========================================================================
// MarketNewsletter — the teal band that rides ABOVE the footer on EVERY
// page (owner directive 2026-10-21: "Every footer has the same green above
// the footer band"). Exact repo pattern (aapawz-landing globals.css):
// .newsletter{background:var(--teal);color:white;padding:45px 0} with the
// two-column .newsinner, serif h2 "Good things for good companions." and
// the lime submit button. The form posts the REAL capture endpoint.
// ===========================================================================

function MarketNewsletter() {
  const [email, setEmail] = useState("")
  const [feedback, setFeedback] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const value = email.trim()
    if (!value || !value.includes("@")) {
      setFeedback("Enter your email address to keep in the loop.")
      return
    }
    try {
      const r = await fetch("/api/newsletter/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: value, source: "footer-band" }),
      })
      const data = await r.json().catch(() => null)
      if (r.ok) {
        setFeedback("Thanks — you're in the loop.")
        setEmail("")
      } else {
        setFeedback(data?.error || "Could not subscribe right now. Please try again later.")
      }
    } catch {
      setFeedback("Could not subscribe right now. Please try again later.")
    }
  }

  return (
    <section className="newsletter" aria-label="Newsletter">
      <div className="container newsinner">
        <div>
          <h2>Good things for good companions.</h2>
          <p>Get useful care ideas, new discoveries, and updates from All About Pawz.</p>
        </div>
        <form onSubmit={submit}>
          <div className="newsform">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Your email address"
              aria-label="Your email address"
              required
            />
            <button className="btn" type="submit">
              Keep me in the loop <span>↗</span>
            </button>
          </div>
          {feedback && (
            <div className="formfeedback" aria-live="polite">
              {feedback}
            </div>
          )}
        </form>
      </div>
    </section>
  )
}

// ===========================================================================
// MarketFooter — the ONE global footer (owner-approved spec, 2026-10-20):
// the teal newsletter band above, then brand + tagline, six fixed columns
// (Support / Seller-U · Services · Shop · Partners · Education · Corporate),
// trademark logo hanging right, and the bottom line. Rendered by the shared
// chrome AND the landing — a single change updates every route. Do not
// modify without explicit authorization.
// ===========================================================================

export function MarketFooter({
  onOpenPawzsly,
}: {
  onOpenPawzsly: () => void
}) {
  return (
    <>
      <MarketNewsletter />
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
          </div>

          <div className="footcol">
            <h3>Support</h3>
            <Link href="/feedback">Open a Ticket</Link>
            <Link href="/policies/refunds-returns">Start a Return</Link>
            <Link href="/feedback">Leave Feedback</Link>
            <Link href="/docs">Find Help</Link>
            <Link href="/partners">Partner Directory</Link>
            <Link href="/seller/docs">Seller-U</Link>
          </div>

          <div className="footcol">
            <h3>Services</h3>
            <Link href="/book/appointment">Book Grooming</Link>
            <Link href="/book/vet">Book Veterinary Care</Link>
            <button type="button" className="footlink" onClick={onOpenPawzsly}>
              AI teletriage
            </button>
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
            <Link href="/about">Investors</Link>
            <Link href="/policies/sustainability">Sustainability</Link>
            <Link href="/partners">Advertise With Us</Link>
            <Link href="/policies">Legal</Link>
            <Link href="/developers">Developers</Link>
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
          <span>© 2026 All About Pawz</span>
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
          <Link href="/policies">Privacy · Accessibility · Legal</Link>
        </div>
      </div>
      </footer>
    </>
  )
}

// ===========================================================================
// MarketChromeProvider — the toast + AI-opener bridge for surfaces that
// render the SHARED card/overlay OUTSIDE the full MarketChrome (the landing
// mounts its own chrome but renders the same MarketProductCard + PdpOverlay).
// ===========================================================================

export function MarketChromeProvider({
  toast,
  openPawzsly,
  children,
}: {
  toast: (msg: string) => void
  openPawzsly: () => void
  children: React.ReactNode
}) {
  return (
    <MarketChromeContext.Provider value={{ toast, openPawzsly }}>
      {children}
    </MarketChromeContext.Provider>
  )
}
