"use client"

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import {
  Phone, Mail, Clock, CalendarDays, Facebook, Instagram, Menu, ShoppingBag, User,
  LayoutDashboard, Receipt, RotateCcw, Heart, CalendarClock, Gift, Calendar,
  Stethoscope, GraduationCap, Pill, Building2, ShieldCheck, PawPrint, CreditCard,
  House, Bell, Bot, LifeBuoy, BriefcaseBusiness, Handshake, Hourglass, LogOut, ChevronRight, ChevronDown, X,
  Dog, Cat, Rabbit, Award, BadgePercent, Radio, BedDouble, UtensilsCrossed, Drumstick,
  Cookie, Bone, Feather, Puzzle, Scissors, Bath, Bug, HeartPulse, Tag, Shirt,
  SprayCan, Trash2, Sofa, Footprints, Waves, Turtle,
} from "lucide-react"
import { PawGlyph } from "./brand"
import { HeaderSearch } from "./header-search"
import { NAV } from "./nav"
import { SHOP_NAV_TAXONOMY, departmentPath, subcategoryPath } from "@/lib/shop-nav"
import { useNavPromoGate, type PromoPlacement } from "./islands/promo-popup"
import { useCart } from "@/lib/wizard/cart-store"
import { useWishlist } from "@/lib/wishlist-store"
import { ShopByPetButton, ShopByPetPrompt, PetProfileLoader } from "./shop-by-pet"
import { BUSINESS } from "@/lib/business"
import { SiteFooter } from "@/components/site/footer"
import { type PublicSiteTenant } from "@/lib/site-tenant-shared"
import { PromoBannerBar } from "@/components/site/islands/promo-banner"
import { loadSessionBootstrap, refreshSessionBootstrap } from "@/lib/session-bootstrap"
import { ShopFlyout } from "@/components/site/shop-flyout"
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from "@/components/ui/sheet"

// Nav labels that carry a promo-popup placement (owner spec §2): clicking
// SERVICES / PRICING / SHOP / BOOK surfaces the eligible offers for that
// page before navigating. Everything else navigates plain.
const NAV_PROMO_PLACEMENTS: Record<string, PromoPlacement> = {
  SERVICES: "services",
  PRICING: "pricing",
  SHOP: "shop",
  BOOK: "book",
}

function TikTok({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M16.5 3c.3 2 1.6 3.5 3.5 3.8v2.6c-1.3.1-2.6-.3-3.7-1v6.3c0 3.2-2.5 5.6-5.6 5.6A5.6 5.6 0 1 1 12 8.9v2.8a2.8 2.8 0 1 0 2 2.7V3h2.5Z" />
    </svg>
  )
}
function Pinterest({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M12 2a10 10 0 0 0-3.7 19.3c-.1-.8-.2-2 0-2.9l1.2-5s-.3-.6-.3-1.5c0-1.4.8-2.5 1.9-2.5.9 0 1.3.7 1.3 1.5 0 .9-.6 2.2-.9 3.5-.3 1 .5 1.9 1.6 1.9 1.9 0 3.3-2 3.3-4.9 0-2.6-1.8-4.4-4.4-4.4-3 0-4.8 2.2-4.8 4.6 0 .9.3 1.8.8 2.3.1.1.1.2.1.3l-.3 1c0 .2-.1.3-.3.2-1.3-.6-2-2.4-2-3.9 0-3.2 2.3-6.1 6.6-6.1 3.5 0 6.2 2.5 6.2 5.8 0 3.4-2.2 6.2-5.2 6.2-1 0-2-.5-2.3-1.2l-.6 2.4c-.2.9-.8 2-1.2 2.6A10 10 0 1 0 12 2Z" />
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Bag indicator — the customer's bag, always visible at the TOP of the page.
// Rendered client-side only (count lives in localStorage); the hydration gate
// keeps SSR markup stable so the count never flashes or mismatches.
// ---------------------------------------------------------------------------
function HeaderBagLink({ variant = "label" }: { variant?: "label" | "icon" }) {
  const items = useCart((s) => s.items)
  const emptySubscribe = () => () => {}
  const hydrated = useSyncExternalStore(emptySubscribe, () => true, () => false)
  const count = hydrated ? items.reduce((n, i) => n + i.quantity, 0) : null

  if (variant === "icon") {
    return (
      <Link
        href="/shop/bag"
        aria-label={count != null ? `View bag (${count} ${count === 1 ? "item" : "items"})` : "View bag"}
        className="relative flex h-9 w-9 items-center justify-center rounded-full border border-gold/35 bg-cream-deep/60 text-ink-soft transition-colors hover:border-gold-deep/60 hover:text-black"
      >
        <ShoppingBag className="h-4 w-4 text-black" strokeWidth={1.7} aria-hidden="true" />
        {count != null && count > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-gold-deep px-1 text-[9px] font-bold leading-none text-cream">
            {count}
          </span>
        )}
      </Link>
    )
  }

  return (
    <Link
      href="/shop/bag"
      aria-label={count != null ? `View bag (${count} ${count === 1 ? "item" : "items"})` : "View bag"}
      className="flex items-center gap-2 text-[10px] font-bold tracking-[0.16em] text-ink-soft transition-colors hover:text-black"
    >
      <span className="relative flex h-7 w-7 items-center justify-center">
        <ShoppingBag className="h-4 w-4 text-black" strokeWidth={1.7} aria-hidden="true" />
        {count != null && count > 0 && (
          <span className="absolute -right-1 -top-1 flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-gold-deep px-1 text-[8px] font-bold leading-none text-cream">
            {count}
          </span>
        )}
      </span>
      BAG{count != null && count > 0 ? ` · ${count}` : ""}
    </Link>
  )
}

// ---------------------------------------------------------------------------
// Favorites — the header heart (spec item 22). Saved products live in the
// client wishlist store; the count badge updates live. Links to the
// customer's wish list.
// ---------------------------------------------------------------------------
function HeaderFavoritesLink({ variant = "label" }: { variant?: "label" | "icon" }) {
  const count = useWishlist((s) => s.ids.length)
  const emptySubscribe = () => () => {}
  const hydrated = useSyncExternalStore(emptySubscribe, () => true, () => false)
  const shown = hydrated ? count : 0

  if (variant === "icon") {
    return (
      <Link
        href="/customer/orders/wish-list"
        aria-label={shown > 0 ? `Favorites (${shown} saved)` : "Favorites"}
        className="relative flex h-9 w-9 items-center justify-center rounded-full border border-gold/35 bg-cream-deep/60 text-ink-soft transition-colors hover:border-gold-deep/60 hover:text-black"
      >
        <Heart className="h-4 w-4 text-black" strokeWidth={1.7} aria-hidden="true" />
        {shown > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-gold-deep px-1 text-[9px] font-bold leading-none text-cream">
            {shown}
          </span>
        )}
      </Link>
    )
  }

  return (
    <Link
      href="/customer/orders/wish-list"
      aria-label={shown > 0 ? `Favorites (${shown} saved)` : "Favorites"}
      className="flex items-center gap-2 text-[10px] font-bold tracking-[0.16em] text-ink-soft transition-colors hover:text-black"
    >
      <span className="relative flex h-7 w-7 items-center justify-center">
        <Heart className="h-4 w-4 text-black" strokeWidth={1.7} aria-hidden="true" />
        {shown > 0 && (
          <span className="absolute -right-1 -top-1 flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-gold-deep px-1 text-[8px] font-bold leading-none text-cream">
            {shown}
          </span>
        )}
      </span>
      FAVORITES{shown > 0 ? ` · ${shown}` : ""}
    </Link>
  )
}

// ---------------------------------------------------------------------------
// Top header navigation (spec item 20) — the shop nav row restored under the
// header bar per the reference design: Dogs / Cats / Small Pets / Brands /
// Deals + the "Happy Pets. Healthier Lives." tagline. Animal items open a
// hover dropdown of real departments; everything links to a real route.
// ---------------------------------------------------------------------------
const SHOP_NAV_ROW: { label: string; href: string; animalSlug?: string; icon: React.ElementType }[] = [
  { label: "Dogs", href: "/shop/dog", animalSlug: "dog", icon: Dog },
  { label: "Cats", href: "/shop/cat", animalSlug: "cat", icon: Cat },
  { label: "Small Pets", href: "/shop/small-pet", animalSlug: "small-pet", icon: Rabbit },
  { label: "Brands", href: "/shop/brands", icon: Award },
  { label: "Deals", href: "/shop", icon: BadgePercent },
  { label: "Live", href: "/live", icon: Radio },
]

/** Department iconography for the mega menu — matched on the department
 *  slug's own words (the taxonomy's vocabulary), animal-aware where the
 *  same department means a different thing per pet (toys: a bone for
 *  dogs, a feather wand for cats). Anything unmatched keeps the paw. */
function departmentIconFor(animalSlug: string, deptSlug: string): React.ElementType {
  const s = deptSlug.toLowerCase()
  if (s.includes("litter")) return Trash2
  if (s.includes("bed")) return BedDouble
  if (s.includes("bowl") || s.includes("feeder") || s.includes("feeding") || s.includes("dishes") || s.includes("waterer")) return UtensilsCrossed
  if (s.includes("food")) return Drumstick
  if (s.includes("treat") || s.includes("chew")) return Cookie
  if (s.includes("toy")) return animalSlug === "cat" ? Feather : animalSlug === "dog" ? Bone : Puzzle
  if (s.includes("groom")) return Scissors
  if (s.includes("bath")) return Bath
  if (s.includes("flea") || s.includes("tick")) return Bug
  if (s.includes("health") || s.includes("wellness") || s.includes("dental") || s.includes("vitamin") || s.includes("supplement") || s.includes("calming") || s.includes("allergy")) return HeartPulse
  if (s.includes("collar") || s.includes("leash") || s.includes("harness")) return Tag
  if (s.includes("apparel") || s.includes("clothing") || s.includes("clothes") || s.includes("coat")) return Shirt
  if (s.includes("crate") || s.includes("carrier") || s.includes("containment") || s.includes("cage") || s.includes("housing") || s.includes("gate")) return House
  if (s.includes("clean") || s.includes("waste") || s.includes("potty")) return SprayCan
  if (s.includes("furniture") || s.includes("scratch")) return Sofa
  if (s.includes("travel") || s.includes("outdoor") || s.includes("car-")) return Footprints
  if (s.includes("training") || s.includes("behavior")) return GraduationCap
  if (s.includes("aquarium") || s.includes("aquatic")) return Waves
  if (s.includes("habitat") || s.includes("terrarium")) return Turtle
  return PawPrint
}

function ShopNavRow() {
  const pathname = usePathname()
  return (
    <nav aria-label="Shop departments" className="relative hidden border-t border-gold/20 bg-cream md:block">
      <div className="mx-auto flex max-w-7xl items-center gap-1 px-4 lg:px-6">
        {SHOP_NAV_ROW.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`)
          const animal = item.animalSlug
            ? SHOP_NAV_TAXONOMY.find((a) => a.slug === item.animalSlug)
            : null
          const depts = animal?.departments ?? []
          const ItemIcon = item.icon
          return (
            <div key={item.label} className="group">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                aria-haspopup={depts.length > 0 ? "true" : undefined}
                className={`flex items-center gap-1.5 px-3.5 py-2.5 text-[10.5px] font-bold tracking-[0.13em] transition-colors ${
                  active ? "text-black" : "text-ink-soft group-hover:text-black"
                }`}
              >
                <ItemIcon className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
                {item.label.toUpperCase()}
                {depts.length > 0 && (
                  <ChevronDown className="h-3 w-3 transition-transform group-hover:rotate-180" aria-hidden="true" />
                )}
              </Link>
              {depts.length > 0 && (
                <div className="invisible absolute inset-x-0 top-full z-50 translate-y-1 opacity-0 transition-all duration-150 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100">
                  <div className="border-b border-gold/30 bg-white shadow-[0_28px_48px_-16px_rgba(0,0,0,0.28)]">
                    <div className="mx-auto max-w-7xl px-4 py-6 lg:px-6">
                      <div className="grid grid-cols-3 gap-x-8 gap-y-6 lg:grid-cols-4 xl:grid-cols-5">
                        {depts.map((d) => {
                          const DeptIcon = departmentIconFor(animal!.slug, d.slug)
                          const deptHref = departmentPath(animal!.slug, d.slug)
                          return (
                            <div key={d.slug} className="min-w-0">
                              <Link href={deptHref} className="group/dept flex items-center gap-2.5">
                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cream-deep/70 text-ink transition-colors group-hover/dept:bg-gold/25">
                                  <DeptIcon className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
                                </span>
                                <span className="text-[12.5px] font-bold leading-tight text-ink underline-offset-4 group-hover/dept:underline group-hover/dept:decoration-gold group-hover/dept:decoration-2">
                                  {d.name}
                                </span>
                              </Link>
                              {d.subcategories.length > 0 && (
                                <ul className="mt-2 space-y-1 pl-[46px]">
                                  {d.subcategories.slice(0, 5).map((sub) => (
                                    <li key={sub.slug}>
                                      <Link
                                        href={subcategoryPath(animal!.slug, d.slug, sub.slug)}
                                        className="block text-[12px] leading-snug text-ink-soft underline-offset-4 transition-colors hover:text-black hover:underline hover:decoration-gold"
                                      >
                                        {sub.name}
                                      </Link>
                                    </li>
                                  ))}
                                  {d.subcategories.length > 5 && (
                                    <li>
                                      <Link
                                        href={deptHref}
                                        className="block text-[10.5px] font-bold tracking-[0.08em] text-ink underline-offset-4 transition-colors hover:text-black hover:underline hover:decoration-gold"
                                      >
                                        VIEW ALL →
                                      </Link>
                                    </li>
                                  )}
                                </ul>
                              )}
                            </div>
                          )
                        })}
                      </div>
                      <div className="mt-6 flex items-center justify-between gap-4 border-t border-gold/20 pt-4">
                        <Link
                          href={item.href}
                          className="text-[11px] font-bold tracking-[0.12em] text-black underline-offset-4 transition-colors hover:underline hover:decoration-gold hover:decoration-2"
                        >
                          SHOP ALL {item.label.toUpperCase()} →
                        </Link>
                        {animal?.tagline && (
                          <p className="hidden text-[12px] font-medium text-ink-soft lg:block">{animal.tagline}</p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )
        })}
        <p className="ml-auto hidden items-center gap-2 py-2.5 text-[11px] font-semibold text-ink-soft lg:flex" aria-hidden="true">
          <PawPrint className="h-3.5 w-3.5 text-black" aria-hidden="true" />
          Happy Pets. Healthier Lives.
          <Heart className="h-3.5 w-3.5 fill-black text-black" aria-hidden="true" />
        </p>
      </div>
    </nav>
  )
}

// ---------------------------------------------------------------------------
// Account button — SIGN IN / HI, {NAME}, at the very top of every page.
//
// ONE PERSON, ONE PERSONAL PORTAL. The session cookie is the source of truth
// (no-store fetch of /api/auth/portal-session), so a returning visitor is
// recognized the moment they enter an email or connect Google. Clicking the
// account when signed in OPENS THE CUSTOMER-PORTAL NAVIGATION DRAWER — the
// full My Account tree — right where they are. It NEVER routes through
// another sign-in page: the shopper, the learner, the booker, and the staff
// member who is also a pet parent are all the same person, and this drawer
// is that person's map. Staff additionally get one AT WORK row → their work
// console (a deliberate trip, never a hijack). Their work is separate from
// their pets.
// ---------------------------------------------------------------------------
type SessionUser = {
  name: string
  email?: string
  role: string
  scope: string
  membershipRole?: string
  /** The in-flight partner application riding this session, when one
   *  exists (portal-session resolves it live from the case state). The
   *  drawer carries its status in the switcher slot below until approval
   *  replaces it with the earned work context. */
  application?: { caseId: string; typeLabel: string; statusText: string; href: string } | null
}

/** Their WORK console (deliberate, separate from their personal portal).
 *  Role-aware (Sunny ruling 2026-10-15): the row names and opens the
 *  portal that matches the person's role — admin → admin console,
 *  seller → seller portal, vet → vet portal, pharmacy → telemedicine,
 *  staff/franchise → employee portal. Never one static "staff" door. */
function workConsoleFor(u: SessionUser): { href: string; label: string } | null {
  const mr = String(u.membershipRole || "").toLowerCase()
  if (mr === "seller") return { href: "/seller/dashboard", label: "Open seller portal" }
  if (mr === "vet") return { href: "/vet/dashboard", label: "Open vet portal" }
  if (mr === "pharmacy") return { href: "/telemed/cabinet", label: "Open telemedicine portal" }
  if (u.scope === "admin") return { href: "/admin/dashboard", label: "Open admin console" }
  if (u.scope === "employee" || ["franchise_owner", "franchise_employee", "groomer_partner", "reception"].includes(mr))
    return { href: "/employee/dashboard", label: "Open employee portal" }
  return null
}

/** The customer-portal tree, verbatim — the same routes the portal sidebar
 *  renders (components/pawz/Sidebar CUSTOMER_NAV), kept local so the public
 *  chrome never bundles the portal's store. */
const ACCOUNT_NAV: { category?: string; items: { label: string; icon: React.ElementType; href: string }[] }[] = [
  {
    category: "My Orders",
    items: [
      { label: "Order History", icon: Receipt, href: "/customer/orders" },
      { label: "Buy Again", icon: RotateCcw, href: "/customer/orders/buy-again" },
      { label: "Wish List", icon: Heart, href: "/customer/orders/wish-list" },
      { label: "Subscriptions", icon: CalendarClock, href: "/customer/orders/subscriptions" },
      { label: "Perks Dashboard", icon: Gift, href: "/customer/orders/perks" },
    ],
  },
  {
    category: "My Appointments",
    items: [
      { label: "Grooming Appointments", icon: Calendar, href: "/customer/appointments" },
      { label: "Vet Appointments", icon: Stethoscope, href: "/customer/appointments/vet" },
    ],
  },
  { items: [{ label: "Learn Courses", icon: GraduationCap, href: "/learn/classroom" }] },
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
      { label: "Address Book", icon: House, href: "/customer/profile/address-book" },
      { label: "Communication Preferences", icon: Bell, href: "/customer/profile/communication-preferences" },
      { label: "Pawzsly & AI", icon: Bot, href: "/customer/profile/ai-preferences" },
    ],
  },
  {
    // The in-account door into partnering — same row the portal rail
    // carries (Sidebar CUSTOMER_NAV "Partner With Us").
    category: "Partner With Us",
    items: [{ label: "Become a Partner", icon: Handshake, href: "/customer/become-a-partner" }],
  },
  { items: [{ label: "Need Help?", icon: LifeBuoy, href: "/customer/help" }] },
]

function HeaderAccountLink({ variant = "label" }: { variant?: "label" | "icon" }) {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [open, setOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const router = useRouter()

  // Slice 2: session comes from the page's shared bootstrap call (one
  // per pageview); parsing is unchanged because bootstrap's user IS
  // the portal-session user.
  useEffect(() => {
    let alive = true
    loadSessionBootstrap()
      .then((d) => {
        if (alive) {
          setUser(d && d.user ? (d.user as unknown as SessionUser) : null)
          setLoaded(true)
        }
      })
      .catch(() => {
        if (alive) setLoaded(true)
      })
    const onSessionChange = () => {
      refreshSessionBootstrap()
        .then((d) => alive && setUser(d && d.user ? (d.user as unknown as SessionUser) : null))
        .catch(() => {})
    }
    window.addEventListener("pawz:session-changed", onSessionChange)
    return () => {
      alive = false
      window.removeEventListener("pawz:session-changed", onSessionChange)
    }
  }, [])

  const firstName = (user?.name || "").trim().split(/\s+/)[0] || "there"
  const workConsole = user ? workConsoleFor(user) : null

  // One sign-out behavior everywhere: clear the session server-side, tell
  // every mounted listener, land on home.
  const signOut = async () => {
    setSigningOut(true)
    try {
      await fetch("/api/auth/logout", { method: "POST" })
    } catch {}
    setUser(null)
    setOpen(false)
    window.dispatchEvent(new Event("pawz:session-changed"))
    router.replace("/")
    router.refresh()
  }

  const icon = (
    <span className="relative flex h-7 w-7 items-center justify-center">
      <User className="h-4 w-4 text-black" strokeWidth={1.7} aria-hidden="true" />
    </span>
  )

  // Signed out — the only case that goes to the sign-in flow.
  if (loaded && !user) {
    return (
      <Link
        href="/access-customer"
        aria-label="Sign in to your account"
        className="flex items-center gap-2 text-[10px] font-bold tracking-[0.16em] text-ink-soft transition-colors hover:text-black"
      >
        {icon}
        {variant === "label" ? "SIGN IN" : null}
      </Link>
    )
  }

  const trigger =
    variant === "icon" ? (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Hi ${firstName} — open your account menu`}
        className="relative flex h-9 w-9 items-center justify-center rounded-full border border-gold/35 bg-cream-deep/60 text-ink-soft transition-colors hover:border-gold-deep/60 hover:text-black"
      >
        <User className="h-4 w-4 text-black" strokeWidth={1.7} aria-hidden="true" />
      </button>
    ) : (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Hi ${firstName} — open your account menu`}
        aria-haspopup="dialog"
        className="flex items-center gap-2 text-[10px] font-bold tracking-[0.16em] text-ink-soft transition-colors hover:text-black"
      >
        {icon}
        {loaded && user ? `HI, ${firstName.toUpperCase()}` : "ACCOUNT"}
      </button>
    )

  return (
    <>
      {trigger}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          className="flex w-full flex-col border-l border-gold/30 bg-cream p-0 sm:max-w-[360px]"
        >
          <SheetHeader className="border-b border-gold/25 bg-cream px-6 pb-4 pt-6 text-left">
            <SheetTitle asChild>
              <p className="font-display text-[15px] tracking-[0.1em] text-ink">
                HI, {firstName.toUpperCase()}
              </p>
            </SheetTitle>
            <SheetDescription className="truncate text-[11px] text-ink-soft">
              {user?.email || "Your account"}
            </SheetDescription>
            <Link
              href="/customer/dashboard"
              onClick={() => setOpen(false)}
              className="mt-3 flex min-h-[44px] w-full items-center justify-between rounded-md border border-border bg-white px-4 text-[10.5px] font-bold tracking-[0.14em] text-brand-teal transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5"
            >
              <span className="flex items-center gap-2.5">
                <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
                GO TO MY ACCOUNT
              </span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </SheetHeader>

          {/* The full My Account tree — same routes as the portal sidebar.
              Scrollable: the drawer is a map, never a wall. */}
          <nav
            aria-label="Your account"
            className="custom-scrollbar flex-1 overflow-y-auto px-6 py-5"
          >
            {ACCOUNT_NAV.map((block, bi) => (
              <div key={bi} className={bi > 0 ? "mt-5" : ""}>
                {block.category && (
                  <p className="mb-1.5 text-[9.5px] font-bold uppercase tracking-[0.16em] text-neutral-400">
                    {block.category}
                  </p>
                )}
                <ul>
                  {block.items.map((item) => (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => setOpen(false)}
                        className="group flex min-h-[40px] items-center gap-3 rounded-md px-2 text-[11.5px] font-semibold text-ink-soft transition-colors hover:bg-cream hover:text-black"
                      >
                        <item.icon className="h-4 w-4 shrink-0 text-black" strokeWidth={1.8} aria-hidden="true" />
                        {item.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}

            {/* THE SWITCHER SLOT: portals are contexts of this one identity
                (Stripe pattern). STAFF: their work console is a deliberate
                trip from their personal portal — offered, never forced.
                APPLICANTS: while an application is in flight, the SAME slot
                carries its live status in plain words, and tapping it
                resumes the application. On approval the case leaves the
                in-flight set and the earned work row takes this place. */}
            {workConsole ? (
              <div className="mt-5 border-t border-gold/25 pt-5">
                <p className="mb-1.5 text-[9.5px] font-bold uppercase tracking-[0.16em] text-neutral-400">
                  At work
                </p>
                <Link
                  href={workConsole.href}
                  onClick={() => setOpen(false)}
                  className="group flex min-h-[44px] items-center gap-3 rounded-md border border-ink/15 bg-cream px-3 text-[11.5px] font-bold text-ink transition-colors hover:border-gold-deep/50"
                >
                  <BriefcaseBusiness className="h-4 w-4 shrink-0 text-ink-soft" strokeWidth={1.8} aria-hidden="true" />
                  <span className="flex-1">{workConsole.label}</span>
                  <ChevronRight className="h-4 w-4 text-black" aria-hidden="true" />
                </Link>
                <p className="mt-1.5 px-1 text-[10px] leading-snug text-neutral-400">
                  Your work tools — separate from your pets and appointments.
                </p>
              </div>
            ) : user?.application ? (
              <div className="mt-5 border-t border-gold/25 pt-5">
                <p className="mb-1.5 text-[9.5px] font-bold uppercase tracking-[0.16em] text-neutral-400">
                  Your application
                </p>
                <Link
                  href={user.application.href}
                  onClick={() => setOpen(false)}
                  className="group flex min-h-[44px] items-center gap-3 rounded-md border border-ink/15 bg-cream px-3 text-[11.5px] font-bold text-ink transition-colors hover:border-gold-deep/50"
                >
                  <Hourglass className="h-4 w-4 shrink-0 text-ink-soft" strokeWidth={1.8} aria-hidden="true" />
                  <span className="flex-1">{user.application.statusText}</span>
                  <ChevronRight className="h-4 w-4 text-black" aria-hidden="true" />
                </Link>
                <p className="mt-1.5 px-1 text-[10px] leading-snug text-neutral-400">
                  Your {user.application.typeLabel} application — tap to pick up right where you left off.
                </p>
              </div>
            ) : null}
          </nav>

          <div className="border-t border-gold/25 bg-cream px-6 py-4">
            <button
              type="button"
              onClick={signOut}
              disabled={signingOut}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md border border-ink/15 text-[10.5px] font-bold tracking-[0.14em] text-ink-soft transition-colors hover:border-gold-deep/50 hover:text-black disabled:opacity-60"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              {signingOut ? "SIGNING OUT…" : "SIGN OUT"}
            </button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}

export function SiteChrome({
  children,
  settings: initialSettings,
  subNav,
}: {
  children: ReactNode;
  settings?: Record<string, string>;
  /** Surface sub-navigation rendered INSIDE the sticky header block, below
   *  the tan bar — the same slot /shop fills with its department row
   *  (ShopNavRow). The Help Center passes its mega-menu band here so the
   *  docs pages share the global chrome (owner ruling 2026-10-19) while
   *  keeping their own category navigation. Sticks together with the tan
   *  bar; carries its own scope/fonts. Default: nothing (every other page
   *  renders exactly as before). */
  subNav?: ReactNode;
}) {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [shopOpen, setShopOpen] = useState(false)

  // SHOP-ONLY header furniture: the Dogs/Cats/Small Pets/Brands/Deals row,
  // the Shop By Pet pill, and the favorites heart belong on the SHOP pages
  // only (owner convention — the home page and the rest of the public site
  // render the original minimal header bar).
  const isShop = pathname === "/shop" || pathname.startsWith("/shop/")

  const toggleShopFlyout = () => setShopOpen((current) => !current)
  const closeShopFlyout = () => {
    setShopOpen(false)
  }

  // Nav promo popups — the Services / Pricing / Shop / Book nav clicks offer
  // the eligible published promos for that page (once per session per
  // placement; no offers → straight through). Owner spec §2.
  const { gate, dialog } = useNavPromoGate()
  // CSR data layer: the chrome shell renders instantly with built-in
  // fallbacks, then fills in salon settings (address, phone, hours) from the
  // site API after paint. No database in the render path.
  const [fetched, setFetched] = useState<Record<string, string> | null>(null)
  // S5: the tenant serving this host (brand columns) — the shell's first
  // reader of tenants.logo_url / primary_color / support_* / social_links.
  // Null until the fetch lands and whenever resolution falls back, in
  // which case every slot below renders exactly as it always has.
  const [tenant, setTenant] = useState<PublicSiteTenant | null>(null)
  useEffect(() => {
    let alive = true
    fetch("/api/cms/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && d && typeof d === "object" && !Array.isArray(d)) setFetched(d)
      })
      .catch(() => {})
    fetch("/api/site/tenant")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && d && typeof d === "object" && d.data) setTenant(d.data as PublicSiteTenant)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  const s = { ...(fetched || initialSettings || {}) }
  return (
    <div className="min-h-screen bg-white">
      {/* Published CMS banners (Admin → CMS) — renders nothing until the
          owner publishes an active banner. */}
      <PromoBannerBar />
      {/* Hamburger sidebar — slides in from left on ALL screen sizes. */}

      <Sidebar
        settings={s}
        tenant={tenant}
        pathname={pathname}
        gate={gate}
        open={open}
        onClose={() => { setOpen(false); closeShopFlyout(); }}
        shopOpen={shopOpen}
        onShopToggle={toggleShopFlyout}
      />
      {/* ONE tan header bar. `relative` ensures the mobile search overlay
          (absolute inset-0) covers the entire header bar, not the viewport. */}
      <div className="sticky top-0 z-30 bg-cream relative">
        <div className="flex items-center gap-3 px-4 py-3 lg:px-6">
          <button onClick={() => setOpen((o) => !o)} aria-label="Open menu" className="flex h-9 w-9 items-center justify-center rounded text-ink hover:bg-black/5">
            <Menu className="h-5 w-5" />
          </button>
          <HeaderSearch />
          <div className="ml-auto flex items-center gap-3">
            {isShop && <HeaderFavoritesLink variant="icon" />}
            {/* Pet selector near account — "My pet" for the active pet profile
                (branch placement), gated to shop pages per owner's rollback
                ruling: the home header stays minimal. */}
            {isShop && <ShopByPetButton />}
            <HeaderAccountLink variant="icon" />
            <HeaderBagLink variant="icon" />
          </div>
        </div>
        {/* Shop-only top navigation: Dogs / Cats / Small Pets / Brands / Deals
            with department hover dropdowns — never rendered outside /shop. */}
        {isShop && <ShopNavRow />}
        {/* Surface sub-navigation (e.g. the Help Center mega-menu band) —
            renders inside the sticky block so it travels with the tan bar. */}
        {subNav}
      </div>
      {/* Species-specific pet profile: adopts the returning shopper's
          registry pet (74); first-visit "add your pet" nudge (75). */}
      <PetProfileLoader />
      <ShopByPetPrompt />
      {/* Shop flyout — rendered outside the sidebar transform so its fixed
          second-sidebar panel is independent of the trigger sidebar. */}
      {open && shopOpen && (
        <ShopFlyout onClose={closeShopFlyout} />
      )}
      <main>{children}</main>
      {dialog}
      <SiteFooter />
    </div>
  )
}

function Sidebar({ settings, tenant, pathname, gate, open, onClose, shopOpen, onShopToggle }: { settings: Record<string, string>; tenant: PublicSiteTenant | null; pathname: string; gate: ReturnType<typeof useNavPromoGate>["gate"]; open: boolean; onClose: () => void; shopOpen: boolean; onShopToggle: () => void }) {
  const s = settings
  // Brand fallback chain (S5): the tenant's own CMS settings first, then
  // its brand columns (tenants.support_phone / support_email), then the
  // built-in master values — so a franchise domain shows its own contact
  // details while the master rendering is unchanged.
  const phone = s.phone || tenant?.supportPhone || "901-722-1114"
  const email = s.email || tenant?.supportEmail || "booking@aapawz.com"
  const social = tenant?.socialLinks || {}
  const brandName = tenant?.name || "All About Pawz"
  // Owner ruling 2026-10-19: the marketplace belongs to EVERY tenant —
  // grooming partners publish into it; the grooming-partner designation
  // only grants an admin portal. The SHOP door is always in the nav.
  const navItems = NAV
  return (
    <aside className={`marble fixed inset-y-0 left-0 z-50 flex w-[232px] flex-col overflow-visible border-r border-gold/25 bg-cream ${open ? "translate-x-0" : "-translate-x-full"} transition-transform duration-300`}>
      {/* Close button — top right of the sidebar */}
      <button onClick={onClose} aria-label="Close menu" className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded text-ink-soft hover:text-black">
        <X className="h-5 w-5" />
      </button>
      {/* No branding in sidebar — header carries "All About Pawz" per spec D */}
      <div className="px-7 pt-12">
        <Link href="/book/appointment" onClick={onClose} className="flex w-full cursor-pointer items-center justify-center gap-2 border border-border bg-white px-3 py-3.5 text-[9.5px] font-bold tracking-[0.14em] text-brand-teal transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5">
          <CalendarDays className="h-3.5 w-3.5 text-black" />
          BOOK APPOINTMENT
        </Link>
      </div>
      <div className="px-7 pt-3">
        <HeaderAccountLink />
      </div>
      <nav className="relative px-7 py-6">
        <span className="absolute bottom-9 left-[42px] top-9 w-px bg-gold/25" />
        <ul className="space-y-[9px]">
          {navItems.map((item) => {
            const active = pathname === item.to
            const isShop = item.label === "SHOP"
            return (
              <li
                key={item.to}
                className={isShop ? "relative" : ""}
              >
                {isShop ? (
                  <button
                    type="button"
                    onClick={onShopToggle}
                    aria-expanded={shopOpen}
                    aria-haspopup="dialog"
                    className="group relative flex w-full cursor-pointer items-center gap-3"
                  >
                    <span className={`relative z-10 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border text-[9px] font-bold transition-colors ${active ? "border-brand-teal bg-brand-teal text-white" : "border-gold/45 bg-cream text-black"}`}>
                      {item.n}
                    </span>
                    <span className={`text-[10.5px] font-bold tracking-[0.13em] transition-colors ${active ? "text-black" : "text-ink-soft group-hover:text-black"}`}>
                      {item.label}
                    </span>
                    <ChevronRight size={10} className="text-ink-soft" />
                  </button>
                ) : (
                  <Link
                    href={item.to}
                    aria-current={active ? "page" : undefined}
                    onClick={(e) => {
                      onClose()
                      const placement = NAV_PROMO_PLACEMENTS[item.label]
                      if (placement) gate(placement, e, item.to)
                    }}
                    className="group relative flex cursor-pointer items-center gap-3"
                  >
                    <span className={`relative z-10 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border text-[9px] font-bold transition-colors ${active ? "border-brand-teal bg-brand-teal text-white" : "border-gold/45 bg-cream text-black"}`}>
                      {item.n}
                    </span>
                    <span className={`text-[10.5px] font-bold tracking-[0.13em] transition-colors ${active ? "text-black" : "text-ink-soft group-hover:text-black"}`}>
                      {item.label}
                    </span>
                  </Link>
                )}
              </li>
            )
          })}
        </ul>
      </nav>
      <div className="mt-7 space-y-3.5 px-7 text-[10.5px] leading-[1.55] text-ink-soft">
        <div className="flex gap-2.5">
          <Phone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-black" />
          <span>{phone}</span>
        </div>
        <div className="flex gap-2.5">
          <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-black" />
          <span>{email}</span>
        </div>
        <div className="flex gap-2.5">
          <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-black" />
          <span>
            Tue – Sat {s.hoursTueSat || "9am – 6pm"}<br />
            Sun {s.hoursSun || "10am – 4pm"}<br />
            Mon {s.hoursMon || "Closed"}
          </span>
        </div>
      </div>
      <div className="mt-6 flex gap-2 px-7">
        {/* One real destination per network — the same URLs the footer
            uses. (Previously every icon pointed at the Instagram setting,
            or "#" when it was unset: Facebook/TikTok/Pinterest clicks all
            landed on Instagram or nowhere.) */}
        {[
          { Icon: Facebook, href: social.facebook || "https://www.facebook.com/allaboutpawz", label: `${brandName} on Facebook` },
          { Icon: Instagram, href: social.instagram || "https://www.instagram.com/allaboutpawz", label: `${brandName} on Instagram` },
          { Icon: TikTok, href: social.tiktok || "https://www.tiktok.com/@allaboutpawz", label: `${brandName} on TikTok` },
          { Icon: Pinterest, href: social.pinterest || "https://www.pinterest.com/allaboutpawz", label: `${brandName} on Pinterest` },
        ].map(({ Icon, href, label }) => (
          <a key={label} href={href} target="_blank" rel="noopener noreferrer" aria-label={label} className="flex h-7 w-7 items-center justify-center rounded-full border border-border bg-white text-brand-teal transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5">
            <Icon className="h-3.5 w-3.5" />
          </a>
        ))}
      </div>
    </aside>
  )
}

export function PageHeader({ n: _n, label }: { n: string; label: string }) {
  // The design's micro-band (2026-10-20): white ground, hairline, teal mono
  // label. The legacy numbered presentation (01 SERVICES …) is retired with
  // the old salon skin — the page's own headline carries the hierarchy.
  return (
    <div className="flex items-center gap-3 border-b border-[#dedfd7] bg-white px-8 py-3.5 lg:px-12">
      <span className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#126e68]">
        {label}
      </span>
    </div>
  )
}
// Old inline SiteFooter removed — replaced by the data-driven
// SiteFooter component in src/components/site/footer.tsx (7 columns +
// NAP block + legal row, driven by src/lib/footer-nav.ts).
