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
// PUBLIC INTERFACE:
//   <DesignChrome>{children}</DesignChrome>
// The children render in <main> directly below the header. There is NO
// sub-navigation slot: secondary navigation strips under the header are
// abolished globally (owner directive 2026-10-21) — those destinations
// live in the header's hamburger site-navigation drawer.
//
// CSS scoping follows the market.css precedent: the chrome's own markup
// carries the design classes and renders inside .pawz-landing.pawz-site-chrome
// subtrees (announcement+header at the top, newsletter+footer+overlays at
// the bottom) — while {children} render OUTSIDE those subtrees,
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
import { MarketFooter } from "@/components/site/market/chrome"
import { QuickAddModal } from "@/components/site/quick-add-modal"
import { GlobalSiteHeader } from "@/components/site/global-header"
import { portalSessionUserFrom, WorkConsoleSlot, type PortalSessionUser } from "@/components/site/account-nav"
import { loadSessionBootstrap, refreshSessionBootstrap } from "@/lib/session-bootstrap"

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
      { label: "Learn Courses", icon: GraduationCap, href: "/learn/classroom" },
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

export type DesignSessionUser = PortalSessionUser | null

export function DesignChrome({
  children,
  subNav,
}: {
  children: ReactNode
  /** Surface sub-navigation rendered DIRECTLY UNDER the header — the
   *  slot the Help Center passes its portal mega-menu band through.
   *  Renders OUTSIDE the .pawz-landing scope so the band keeps its own
   *  styles. Restored 2026-10-22 on the owner's order: the doc-portal
   *  mega menus stay in place. */
  subNav?: ReactNode
}) {
  const router = useRouter()

  // ---- REAL bag (the shared cart store — hydration-gated so SSR markup
  // is stable and the count never flashes or mismatches) ----
  const cartItems = useCart((s) => s.items)
  const emptySubscribe = () => () => {}
  const cartHydrated = useSyncExternalStore(emptySubscribe, () => true, () => false)
  const cartCount = cartHydrated ? cartItems.reduce((n, i) => n + i.quantity, 0) : 0

  // ---- REAL session (the page's shared session bootstrap — Slice 2:
  //      one call per pageview instead of a portal-session fetch per
  //      mounted chrome component; parsing via portalSessionUserFrom
  //      is unchanged because bootstrap's user IS the portal-session
  //      user). Signed out => the account icon routes to the real sign-in flow;
  // signed in => the account drawer opens with the real portal routes. ----
  const [sessionUser, setSessionUser] = useState<DesignSessionUser>(null)
  useEffect(() => {
    loadSessionBootstrap()
      .then((d) => setSessionUser(portalSessionUserFrom(d)))
      .catch(() => {})
    // Re-fetch on sign-in/out anywhere in the app (original behavior).
    const onSessionChange = () => {
      refreshSessionBootstrap()
        .then((d) => setSessionUser(portalSessionUserFrom(d)))
        .catch(() => {})
    }
    window.addEventListener("pawz:session-changed", onSessionChange)
    return () => {
      window.removeEventListener("pawz:session-changed", onSessionChange)
    }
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

  // ---- mega menu / search panel / cart click now live INSIDE the one
  // global header component (GlobalSiteHeader) — this chrome keeps only
  // the account drawer + toast that are surface-specific. ----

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
    // Tell every mounted chrome/listener (original behavior).
    window.dispatchEvent(new Event("pawz:session-changed"))
    triggerToast("Signed out")
    router.refresh()
  }

  // The hamburger IS THE AI (owner ruling 2026-10-20): it opens the REAL
  // root-layout Pawzsly chat, which slides in FROM THE LEFT. The orange
  // companion tab is hidden under this chrome (landing.css).
  const openPawzsly = () => {
    closeAccount()
    window.dispatchEvent(new Event("pawzsly:open"))
  }

  // ---- keyboard: Escape closes the account drawer ----
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isAccountOpen) closeAccount()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isAccountOpen, closeAccount])

  return (
    <div className="pawz-site-shell flex min-h-screen flex-col bg-white">
      {/* ============ TOP CHROME — the ONE global header (announcement +
          header + search + nav + zip strip + mobile bar) ============ */}
      <GlobalSiteHeader sessionUser={sessionUser} onOpenAccount={openAccount} />

      {/* ============ SUBNAV — renders DIRECTLY UNDER the header (the
          Help Center band rides here). Kept OUTSIDE the .pawz-landing
          scope so the band keeps its own hc-scope/Tailwind styles —
          zero bleed either way. ============ */}
      {subNav ? subNav : null}

      {/* ============ PAGE CONTENT — byte-identical below the chrome ============ */}
      <main className="pawz-site-main flex-1">{children}</main>

      {/* ============ BOTTOM CHROME — newsletter + footer + mobile bar +
          overlays (search panel / account drawer / toast) ============ */}
      <div className="pawz-landing pawz-site-chrome">
        {/* FOOTER — the ONE global footer component (owner-approved spec:
            Support / Seller-U · Services · Shop · Partners · Education ·
            Corporate). Rendered from market/chrome.tsx so a single change
            updates the landing, /shop, and every page under this chrome —
            never edit locally. */}
        <MarketFooter onOpenPawzsly={openPawzsly} />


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
                <p className="font-serif text-2xl font-normal tracking-wide text-[#171916] uppercase">
                  HI, {((sessionUser?.name || "there").trim().split(/\s+/)[0] || "THERE").toUpperCase()}
                </p>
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

                {/* THE SWITCHER SLOT — the original repo's role logic:
                    everybody is a customer; work consoles (seller / vet /
                    pharmacy / admin / employee) are a deliberate trip in the
                    same drawer; in-flight applications show live status. */}
                {sessionUser ? (
                  <WorkConsoleSlot user={sessionUser} onNavigate={closeAccount} />
                ) : null}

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

      {/* QUICK ADD / QUICK CHECKOUT MODAL — mounted ONCE here so every
          surface under this chrome gets it; any product card opens it
          through the useQuickAdd store (lib/shop/quick-add-store). */}
      <QuickAddModal />
    </div>
  )
}
