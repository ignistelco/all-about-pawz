"use client"

// ---------------------------------------------------------------------------
// GlobalSiteHeader — THE one global header for every public page.
//
// Owner directive (2026-10-21): "So the shop needs the header navigation.
// In the home page. Needs to be reorganized to look like the shop page."
// The /shop marketplace header layout is the reference:
//
//   [hamburger (→ Pawzsly AI drawer)] [brand logo] [REAL search input]
//   [nav: Shop / Book care / Learn / Pawzsly AI ↗] [account + bag]
//
// One component mounted by all three chrome surfaces so "global means
// global" — a single change updates every page:
//   • DesignChrome  — (site) pages, Help Center, /learn, not-found
//   • AapawzLanding — the home page
//   • MarketChrome  — /shop marketplace + the 422 category pages
//
// Real wiring (identical on every surface):
//   – hamburger dispatches "pawzsly:open" → the REAL root-layout Pawzsly
//     AI drawer slides in from the left.
//   – search = <HeaderSearch /> — the REAL product search with the
//     Algolia-backed type-ahead (/api/shop/search) + Enter → /shop?q=…
//     (the live catalog results page). ⌘K focuses the field.
//   – nav mega panels route to the real department + booking routes;
//     "pawzsly" sentinel entries open the real AI drawer.
//   – account icon: signed out → /access-customer; signed in → the
//     surface's own account drawer (onOpenAccount prop).
//   – bag icon = the real shared cart count → /shop/bag.
//   – zip utility strip (Delivering to your zip · Set zip) + member links
//     rides directly under the header on EVERY page — the real persisted
//     zip (cookie + localStorage) with IP/geolocation auto-detect.
//     MOBILE (≤720px, owner directive 2026-10-25): the bar does NOT render
//     under the header — its Delivering-to control (and the one member
//     link the drawer doesn't already carry, Free Shipping Club) lives
//     inside the sitenav drawer below; the rest of the member links were
//     already duplicated in the drawer's SITE_NAV map.
//   – mobile bottom bar: Pawzsly / Shop / Search (→ the search field) /
//     Account.
//
// The markup carries the design classes inside its own .pawz-landing scope
// (landing.css), exactly the pattern DesignChrome already used — page
// content renders OUTSIDE this subtree, so zero design styles bleed.
// ---------------------------------------------------------------------------

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useCart } from "@/lib/wizard/cart-store"
import { HeaderSearch } from "@/components/site/header-search"
import { ShopUtilityStrip, ShopDrawerDelivery } from "@/components/site/shop/shop-utility-strip"

// Real destinations for the mega-menu links. The 'pawzsly' sentinel opens
// the REAL Pawzsly chat drawer.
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

// THE SITE NAVIGATION — the hamburger drawer's map of the whole site.
// Secondary destinations (support pages, help, legal) live HERE as
// sub-level groups, never as strips under the header (owner directive
// 2026-10-21: secondary navigation is removed from the top level and
// folded into the hamburger menu, globally).
const SITE_NAV: { group: string; links: { label: string; href: string }[] }[] = [
  {
    group: "Shop",
    links: [
      { label: "Shop all products", href: "/shop" },
      { label: "Dog", href: "/shop/dog" },
      { label: "Cat", href: "/shop/cat" },
      { label: "Bird", href: "/shop/bird" },
      { label: "Reptiles", href: "/shop/reptile" },
      { label: "Small Animal", href: "/shop/small-pet" },
      { label: "Shop by Animal", href: "/shop-by-animal" },
      { label: "Gift Cards", href: "/gift-cards" },
    ],
  },
  {
    group: "Book Care",
    links: [
      { label: "Grooming", href: "/book/appointment" },
      { label: "Veterinary care", href: "/book/vet" },
      { label: "Virtual consultation", href: "/book/consultation" },
      { label: "Find a partner", href: "/partners" },
    ],
  },
  {
    group: "Learn",
    links: [
      { label: "Pawzsly U courses", href: "/learn" },
      { label: "Pet Education", href: "/pet-education" },
      { label: "Partner University", href: "/partner-u" },
    ],
  },
  {
    group: "Partners",
    links: [
      { label: "Partner Directory", href: "/partners" },
      { label: "Become a Grooming Partner", href: "/become-a-grooming-partner" },
      { label: "Advertise with us", href: "/advertise" },
      { label: "Developers", href: "/developers" },
    ],
  },
  {
    group: "Support",
    links: [
      { label: "Find Help", href: "/help" },
      { label: "How-To Guides", href: "/help/how-to" },
      { label: "Open a Ticket", href: "/open-a-ticket" },
      { label: "Start a Return", href: "/start-a-return" },
      { label: "Leave Feedback", href: "/leave-feedback" },
    ],
  },
  {
    group: "Legal & Policies",
    links: [
      { label: "Legal home", href: "/legal" },
      { label: "Terms & policies", href: "/docs/legal" },
    ],
  },
]

export type GlobalSessionUser = { name: string; email?: string } | null

export function GlobalSiteHeader({
  sessionUser,
  onOpenAccount,
}: {
  sessionUser: GlobalSessionUser
  /** Opens the surface's own account drawer (signed-in visitors only). */
  onOpenAccount: () => void
}) {
  const router = useRouter()
  // REAL bag count — the shared cart store, hydration-gated so SSR markup
  // is stable (the same pattern the DesignChrome/MarketChrome use).
  const cartItems = useCart((s) => s.items)
  const emptySubscribe = () => () => {}
  const cartHydrated = useSyncExternalStore(emptySubscribe, () => true, () => false)
  const cartCount = cartHydrated ? cartItems.reduce((n, i) => n + i.quantity, 0) : 0
  const [activeMega, setActiveMega] = useState<"shop" | "care" | null>(null)

  // FIXED HEADER (owner directive 2026-10-22): "The page scrolls under the
  // header. It stays in position at all times because that's the main
  // navigation." The stack (announcement + nav) is position:fixed; the page
  // flows beneath it through the spacer. "It was transparent — the color
  // changes on scroll": transparent over the page until the visitor scrolls,
  // then white + blur + hairline. Never tan.
  const [scrolled, setScrolled] = useState(false)
  const stackRef = useRef<HTMLDivElement | null>(null)
  const [stackHeight, setStackHeight] = useState(104)
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [])
  // Spacer = the exact rendered stack height (nav + zip utility strip),
  // tracked continuously with a ResizeObserver on the stack itself. The
  // strip's height changes AFTER mount (the delivery-zip resolves, the
  // member links wrap), and a one-shot mount measure froze the spacer at
  // the 104px initial state — on mobile the real stack is ~146px, which
  // left a white gap between the zip banner and the hero (owner,
  // 2026-10-25). The observer keeps the spacer — and --headstack-h, which
  // sticky rails under this stack (docs sidebar, article TOC) offset by —
  // equal to the stack's true height at all times.
  useEffect(() => {
    const el = stackRef.current
    if (!el) return
    const measure = () => {
      const h = el.offsetHeight
      setStackHeight(h)
      document.documentElement.style.setProperty("--headstack-h", `${h}px`)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    window.addEventListener("resize", measure)
    return () => {
      ro.disconnect()
      window.removeEventListener("resize", measure)
    }
  }, [])

  // Pawzsly AI — the REAL left drawer (bottom rail + desktop nav entry).
  const openPawzsly = () => {
    window.dispatchEvent(new Event("pawzsly:open"))
  }

  // ---- MOBILE HAMBURGERS (owner ruling 2026-10-21, evening): the TOP
  // hamburger opens Pawzsly AI (its original wiring, restored); the
  // BOTTOM-rail hamburger is the PAGE NAVIGATION — it opens the sitenav
  // drawer below. Two hamburgers, two distinct jobs. ----
  const [navOpen, setNavOpen] = useState(false)
  // Section accordions (owner directive 2026-11-01): each SITE_NAV group
  // is a collapsed row — an ALL-CAPS category line with a + button that
  // expands it (— while open). No chevrons.
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({})
  const toggleGroup = (group: string) =>
    setOpenGroups((s) => ({ ...s, [group]: !s[group] }))
  const openNav = () => {
    setNavOpen(true)
    document.body.classList.add("lock")
  }
  const closeNav = useCallback(() => {
    setNavOpen(false)
    document.body.classList.remove("lock")
  }, [])
  useEffect(() => () => {
    document.body.classList.remove("lock")
  }, [])
  useEffect(() => {
    if (!navOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeNav()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [navOpen, closeNav])

  // The bag icon opens the REAL bag page — the shared cart's destination.
  const handleCartClick = () => {
    router.push("/shop/bag")
  }

  // Escape closes the mega menu.
  useEffect(() => {
    if (!activeMega) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActiveMega(null)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [activeMega])

  // Close the mega menu on outside click.
  useEffect(() => {
    if (!activeMega) return
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest("header")) setActiveMega(null)
    }
    document.addEventListener("click", handleClickOutside)
    return () => document.removeEventListener("click", handleClickOutside)
  }, [activeMega])

  return (
    <div className="pawz-landing pawz-global-header">
      {/* THE FIXED STACK — header pinned at the top at ALL times (the
          page scrolls UNDER it). Transparent until scrolled, then white
          + blur. The spacer below carries the page's offset. The
          announcement strip that used to ride above the header was
          REMOVED 2026-10-25 (owner strip-out: no announcement bands on
          any page — see the strip-out block at the end of globals.css,
          which also covers every scoped page's own strip). */}
      <div className="global-headstack" ref={stackRef}>
        {/* HEADER — the /shop reference layout: hamburger | brand | search
            input | nav | account + bag, ONE row. */}
        <header data-pawz-head className={scrolled ? "scrolled" : ""}>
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

          {/* The REAL search — Algolia type-ahead + Enter → /shop?q=… */}
          <div className="head-search">
            <HeaderSearch />
          </div>

          <nav className="nav" aria-label="Primary">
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
                onClick={onOpenAccount}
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
                  {MEGA_DATA[activeMega].links.map(([label, val]) => {
                    // Real routes render as TRUE ANCHORS — a <button> with
                    // a router.push onClick is a dead click whenever JS
                    // hasn't hydrated (or errors), which is exactly how
                    // "Browse all products" failed in live click-throughs.
                    // Only the 'pawzsly' sentinel stays a button: it opens
                    // the chat drawer rather than navigating.
                    const href = MEGA_HREF[val]
                    if (href === "pawzsly") {
                      return (
                        <button
                          key={label}
                          type="button"
                          className="border-0 bg-transparent cursor-pointer"
                          onClick={() => {
                            openPawzsly()
                            setActiveMega(null)
                          }}
                        >
                          {label}
                          <span>↗</span>
                        </button>
                      )
                    }
                    if (!href) return null
                    return (
                      <Link
                        key={label}
                        href={href}
                        className="border-0 bg-transparent cursor-pointer"
                        onClick={() => setActiveMega(null)}
                      >
                        {label}
                        <span>↗</span>
                      </Link>
                    )
                  })}
                </div>
                <div className="megafeature">
                  <span className="micro">
                    ALL ABOUT PAWZ / {activeMega.toUpperCase()}
                  </span>
                  <strong>{MEGA_DATA[activeMega].f}</strong>
                  <a href="#start" onClick={() => setActiveMega(null)}>
                    Find your next step ↗
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* 3. ZIP UTILITY STRIP — the real delivery-zip changer + member
          links, INSIDE the fixed stack (owner directive 2026-10-23: the
          strip remains fixed; the page scrolls under it). The spacer
          measures the whole stack, so the page offset includes it.
          DESKTOP ONLY: at ≤720px landing.css hides the bar and the
          control lives in the sitenav drawer (ShopDrawerDelivery). */}
      <ShopUtilityStrip />
      </div>{""}
      {/* The page's offset under the fixed stack — exact height, kept in
          sync on resize. Content scrolls UNDER the header from here. */}
      <div className="global-headspacer" aria-hidden="true" style={{ height: stackHeight }} />

      {/* 4. MOBILE BOTTOM BAR — Pawzsly (the AI drawer), Shop (the real
          marketplace), Search (the real search field), Account. */}
      <nav className="mobilebar" aria-label="Quick navigation">
        <button type="button" id="mobileMenu" aria-label="Open site navigation" onClick={openNav}>
          <svg viewBox="0 0 24 24">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
          Menu
        </button>
        <button type="button" onClick={() => router.push("/shop")}>
          <svg viewBox="0 0 24 24">
            <path d="M5 8h14l-1 12H6L5 8Z" />
            <path d="M9 9V6a3 3 0 0 1 6 0v3" />
          </svg>
          Shop
        </button>
        <button
          type="button"
          id="mobileSearch"
          onClick={() => window.dispatchEvent(new Event("aapawz:open-search"))}
        >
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
          <button type="button" id="mobileAccount" onClick={onOpenAccount}>
            <svg viewBox="0 0 24 24">
              <circle cx="12" cy="8" r="3.5" />
              <path d="M4.5 21v-1.8a7.5 7.5 0 0 1 15 0V21" />
            </svg>
            Account
          </button>
        )}
      </nav>

      {/* 5. SITE NAVIGATION DRAWER — the hamburger's menu: the whole
          site map, with Support / Help / Legal folded in as sub-level
          groups. Slides from the left (the .drawer base). */}
      <div
        className={`backdrop ${navOpen ? "open" : ""}`}
        onClick={closeNav}
      />
      <aside
        className={`drawer sitenav-drawer ${navOpen ? "open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="Site navigation"
        aria-hidden={!navOpen}
      >
        <div className="drawerhead">
          <div className="drawertitle">
            all about <span>pawz.</span>
          </div>
          <button
            type="button"
            className="sitenav-close"
            aria-label="Close navigation"
            onClick={closeNav}
          >
            ×
          </button>
        </div>
        <nav className="sitenav" aria-label="Site">
          {/* The utility strip's mobile home: the Delivering-to zip
              control + Free Shipping Club (the only strip link not
              already in SITE_NAV). Mounted only while the drawer is
              open so it reads the freshest saved zip on every open;
              the desktop bar stays the every-visit detection owner. */}
          {navOpen && <ShopDrawerDelivery onNavigate={closeNav} />}
          {SITE_NAV.map((g) => {
            const open = !!openGroups[g.group]
            return (
              <div className="sitenav-group" key={g.group}>
                <button
                  type="button"
                  className="sitenav-head"
                  aria-expanded={open}
                  onClick={() => toggleGroup(g.group)}
                >
                  <span className="sitenav-label">{g.group}</span>
                  <span className="sitenav-plus" aria-hidden="true">
                    {open ? "−" : "+"}
                  </span>
                </button>
                {open &&
                  g.links.map((l) => (
                    <Link
                      key={l.label}
                      href={l.href}
                      className="sitenav-link"
                      onClick={closeNav}
                    >
                      {l.label}
                    </Link>
                  ))}
              </div>
            )
          })}
          <button
            type="button"
            className="sitenav-ai"
            onClick={() => {
              closeNav()
              openPawzsly()
            }}
          >
            Ask Pawzsly AI ↗
          </button>
        </nav>
      </aside>
    </div>
  )
}
