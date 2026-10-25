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
import { GlobalSiteHeader } from "@/components/site/global-header"
import { portalSessionUserFrom, WorkConsoleSlot, type PortalSessionUser } from "@/components/site/account-nav"
import { loadSessionBootstrap, refreshSessionBootstrap } from "@/lib/session-bootstrap"
import { HashProductRedirect } from "./hash-product-redirect"
import { QuickAddModal } from "@/components/site/quick-add-modal"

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
      { label: "Learn Courses", icon: GraduationCap, href: "/learn/classroom" },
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

export type MarketSessionUser = PortalSessionUser | null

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

  // ---- REAL session (the page's shared session bootstrap — Slice 2:
  //      one call per pageview instead of a portal-session fetch per
  //      mounted chrome component; parsing via portalSessionUserFrom
  //      is unchanged because bootstrap's user IS the portal-session
  //      user). The FULL
  //      user object (role / scope / membershipRole / application) is kept
  //      so the account drawer can offer the role-aware work console — the
  //      original repo's "everybody is a customer + role-switch" logic. ----
  const [sessionUser, setSessionUser] = useState<MarketSessionUser>(null)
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
    // Tell every mounted chrome/listener (original behavior) — other
    // surfaces re-fetch their session immediately.
    window.dispatchEvent(new Event("pawz:session-changed"))
    triggerToast("Signed out")
    router.refresh()
  }

  // The REAL AI — the root-layout Pawzsly chat drawer.
  const openPawzsly = () => {
    closeAccount()
    window.dispatchEvent(new Event("pawzsly:open"))
  }

  // ---- keyboard: Escape closes the account drawer (search + mega live
  // in the ONE global header component now). ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isAccountOpen) closeAccount()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [isAccountOpen, closeAccount])

  return (
    <MarketChromeContext.Provider value={{ toast: triggerToast, openPawzsly }}>
      <div className="pawz-landing pawz-market">
        {/* 1. THE ONE GLOBAL HEADER — announcement + header + real search
            + nav (Shop / Book care / Learn / Pawzsly AI ↗) + zip strip +
            mobile bar: the same component every page mounts. */}
        <GlobalSiteHeader sessionUser={sessionUser} onOpenAccount={openAccount} />

        {/* Legacy #product-<slug> hash URLs (the retired SPA quick-look)
            migrate once to the REAL /products/<slug> page. */}
        <HashProductRedirect />

        <main>{children}</main>

        <MarketFooter onOpenPawzsly={openPawzsly} />

        {/* QUICK ADD / QUICK CHECKOUT MODAL — the market surfaces run on
            this chrome, not DesignChrome; mount the same ONE modal here
            so the grid cards' quick add opens it (useQuickAdd store). */}
        <QuickAddModal />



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

                {/* THE SWITCHER SLOT — the original repo's role logic:
                    everybody is a customer; work consoles are a deliberate
                    trip offered in the same drawer (seller / vet / pharmacy /
                    admin / employee), never a hijack. In-flight partner
                    applications show their live status until approved. */}
                {sessionUser ? (
                  <WorkConsoleSlot user={sessionUser} onNavigate={closeAccount} />
                ) : null}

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
        setFeedback("Thanks — check your inbox to confirm your subscription.")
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
// MarketFooter — the ONE global footer (owner-approved spec, 2026-10-20;
// Step 15 amendment, 2026-10-21): the teal newsletter band above, then
// brand + tagline, seven fixed columns (Support · Services · Shop ·
// Partners · Education · Corporate · Legal — Legal is its own column and
// Find Help / Partner U point at the bifurcated portals), the animal logo elevated in the
// brand position (owner directive 2026-10-21: the transparent animal
// logo replaces the footer text logo), and the bottom line. Rendered by the shared chrome AND
// the landing — a single change updates every route. Do not modify
// without explicit authorization.
// ===========================================================================

export function MarketFooter({
  onOpenPawzsly,
}: {
  onOpenPawzsly: () => void
}) {
  return (
    <>
      <MarketNewsletter />
      <footer
        onClick={(e) => {
          // Owner rule (2026-10-21): every footer route lands the user at
          // the TOP of the destination page — never mid-scroll.
          const a = (e.target as HTMLElement).closest?.("a")
          if (a && (a.getAttribute("href") || "").startsWith("/")) {
            setTimeout(() => window.scrollTo(0, 0), 0)
            setTimeout(() => window.scrollTo(0, 0), 350)
          }
        }}
      >
      <div className="container">
        <div className="footgrid">
          <div className="footbrand">
            <Link className="footlogo" href="/" aria-label="All About Pawz home">
              <img src="/AaPAWZFOOGTERLOGOTRANAPARENT.png" alt="All About Pawz" />
            </Link>
            <p>A global marketplace for the animals who make life better.</p>
          </div>

          <div className="footcol">
            <p className="footcol-title">Support</p>
            <Link href="/open-a-ticket">Open a Ticket</Link>
            <Link href="/start-a-return">Start a Return</Link>
            <Link href="/leave-feedback">Leave Feedback</Link>
            <Link href="/help">Find Help</Link>
            <Link href="/partners/directory">Partner Directory</Link>
            <Link href="/partner-u">Partner U</Link>
          </div>

          <div className="footcol">
            <p className="footcol-title">Services</p>
            <Link href="/book/appointment">Book Grooming</Link>
            <Link href="/book/vet">Book Veterinary Care</Link>
            <Link href="/e-triage/onboard">E triage</Link>
          </div>

          <div className="footcol">
            <p className="footcol-title">Shop</p>
            <Link href="/subscriptions">Subscription Perks</Link>
            <Link href="/shop-by-animal">Shop by Animal</Link>
            <Link href="/gift-cards">Gift Cards</Link>
            <Link href="/offers">Promo</Link>
            <Link href="/pet-insurance">Pet Insurance</Link>
          </div>

          <div className="footcol">
            <p className="footcol-title">Partners</p>
            <Link href="/partners">Partner Hub</Link>
            <Link href="/partners/directory">Go Live</Link>
            <Link href="/become-a-seller">Become a Seller</Link>
            <Link href="/become-a-veterinary-partner">Become a Veterinary Partner</Link>
            <Link href="/become-a-grooming-partner">Become a Grooming Partner</Link>
            <Link href="/become-a-pharmacy-partner">Become a Pharmacy Partner</Link>
          </div>

          <div className="footcol">
            <p className="footcol-title">Education</p>
            <Link href="/learn">Enroll in Pawzsly U</Link>
            <Link href="/pet-education">Pet Education Center</Link>
          </div>

          <div className="footcol">
            <p className="footcol-title">Corporate</p>
            <Link href="/about">About Us</Link>
            <Link href="/advertise">Advertise With Us</Link>
            <Link href="/developers">Developers</Link>
            <Link href="/affiliate">Become an Affiliate</Link>
          </div>

          <div className="footcol">
            <p className="footcol-title">Legal</p>
            <Link href="/legal">Legal Center</Link>
            <Link href="/legal/everyone/terms-of-use">Terms of Service</Link>
            <Link href="/legal/everyone/privacy-policy">Privacy Policy</Link>
            <Link href="/legal/everyone/accessibility-policy">Accessibility</Link>
            <Link href="/legal">Sustainability</Link>
            {/* CCPA/CPRA + GDPR controls (owner principle 2026-10-25):
                two surfaces, never conflated. Footer DNSMPI is a LINK
                TO A PAGE (/opt-out#do-not-sell), never a popup modal;
                the cookie modal belongs to the cookie banner only.
                The footer "Cookie Preferences" popup button below was
                removed from render and archived here (placement move,
                not a feature deletion — the banner modal still renders;
                reopen it from the Do Not Sell page).
            <button
              type="button"
              className="footlink-btn"
              onClick={() => window.dispatchEvent(new CustomEvent("pawz:open-cookie-preferences"))}
            >
              Cookie Preferences
            </button> */}
            <Link href="/opt-out#do-not-sell">
              Do Not Sell or Share My Personal Information
            </Link>
          </div>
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
          <span className="footrail-links" style={{ display: "inline-flex", gap: "18px" }}>
            <Link href="/opt-out">Opt Out</Link>
            <Link href="/about">Investors</Link>
            <Link href="/sitemap">Sitemap</Link>
          </span>
        </div>
      </div>
      </footer>
    </>
  )
}

// ===========================================================================
// MarketChromeProvider — the toast + AI-opener bridge for surfaces that
// render the SHARED card/overlay OUTSIDE the full MarketChrome (the landing
// mounts its own chrome but renders the same MarketProductCard).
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
