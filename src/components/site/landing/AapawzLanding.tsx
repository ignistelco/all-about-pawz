"use client";

// ---------------------------------------------------------------------------
// AapawzLanding — the new site landing design (skin imported 2026-10-20
// from github.com/planvirymarketplace-max/aapawz-landing; reference copy
// in design-imports/aapawz-landing). The VISUAL design is the comp's —
// but every control is WIRED TO THE REAL APPLICATION. Per the owner's
// 2026-10-20 ruling there is NO navigation sidebar on the landing: the
// navigation lives in the TOP HEADER (Shop / Book care / Learn + the mega
// menu), and the HAMBURGER IS THE AI — it opens the real root-layout
// Pawzsly chat (pawzsly:open), replacing the orange companion tab. The
// account icon uses the real session with the real customer-portal routes
// and real sign-out, the bag is the real shared cart -> /shop/bag, search
// routes to the live catalog search (/shop?q=), the product grid shows
// REAL catalog products with a centered quick-checkout modal, and the
// entire footer routes to the original pages.
// The stylesheet src/app/landing.css is scoped to .pawz-landing, so the
// design system cannot leak onto any other page; this page mounts
// OUTSIDE the SiteChrome (site) route group so the two chromes never
// stack.
// ---------------------------------------------------------------------------

import React, { useState, useEffect, useRef, useSyncExternalStore } from 'react';
import {
  PackageCheck,
  Truck,
  ShieldCheck,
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
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCart } from '@/lib/wizard/cart-store';
import type { LandingBuckets } from '@/components/site/landing/landing-products';

// The empty-buckets default lives HERE, not in landing-products.ts:
// that module is server-only (it reads the catalog through pg), and a
// runtime import from this client component would drag the server
// chain into the client bundle — the exact build break this replaces.
const EMPTY_LANDING_BUCKETS: LandingBuckets = {
  All: [],
  Dog: [],
  Cat: [],
  Bird: [],
  Reptiles: [],
  'Small Animal': [],
};
import { MarketProductCard } from '@/components/site/market/MarketProductCard';
import { portalSessionUserFrom, WorkConsoleSlot, type PortalSessionUser } from '@/components/site/account-nav';
import { loadSessionBootstrap, refreshSessionBootstrap } from '@/lib/session-bootstrap';
import { GlobalSiteHeader } from '@/components/site/global-header';
import { MarketChromeProvider, MarketFooter } from '@/components/site/market/chrome';
import { HashProductRedirect } from '@/components/site/market/hash-product-redirect';
import { QuickAddModal } from '@/components/site/quick-add-modal';
import { MarketEditorial } from "@/components/site/market/MarketEditorial"
import { AdSlot } from '@/components/ads/ad-slot';

type AnimalKey = 'Dog' | 'Cat' | 'Bird' | 'Reptiles' | 'Small Animal' | 'Aquatics';
type FilterKey = 'All' | AnimalKey;

const ANIMAL_SHOP_HREF: Record<AnimalKey, string> = {
  Dog: '/shop/dog',
  Cat: '/shop/cat',
  Bird: '/shop/bird',
  Reptiles: '/shop/reptile',
  'Small Animal': '/shop/small-pet',
  Aquatics: '/shop/fish',
};

// The customer-portal tree — the SAME routes the site chrome's account
// drawer and the portal sidebar render (site-chrome ACCOUNT_NAV), so the
// landing's account drawer is the real map, not a mockup.
const ACCOUNT_LINKS: {
  category?: string;
  items: { label: string; icon: React.ElementType; href: string }[];
}[] = [
  {
    category: 'My Orders',
    items: [
      { label: 'Order History', icon: Receipt, href: '/customer/orders' },
      { label: 'Buy Again', icon: RotateCcw, href: '/customer/orders/buy-again' },
      { label: 'Wish List', icon: Heart, href: '/customer/orders/wish-list' },
      { label: 'Subscriptions', icon: Calendar, href: '/customer/orders/subscriptions' },
      { label: 'Perks Dashboard', icon: Gift, href: '/customer/orders/perks' },
    ],
  },
  {
    category: 'My Appointments',
    items: [
      { label: 'Grooming Appointments', icon: CalendarCheck, href: '/customer/appointments' },
      { label: 'Vet Appointments', icon: Stethoscope, href: '/customer/appointments/vet' },
      { label: 'Learn Courses', icon: GraduationCap, href: '/learn/classroom' },
    ],
  },
  {
    category: 'My Pet Health',
    items: [
      { label: 'My Prescriptions', icon: Pill, href: '/customer/health/prescriptions' },
      { label: 'My Vet', icon: Building2, href: '/customer/health/my-vet' },
      { label: 'Insurance', icon: ShieldCheck, href: '/customer/health/insurance' },
    ],
  },
  {
    category: 'My Profile',
    items: [
      { label: 'My Pets', icon: PawPrint, href: '/customer/pets' },
      { label: 'Payment Methods', icon: CreditCard, href: '/customer/profile/payment-methods' },
      { label: 'Address Book', icon: Home, href: '/customer/profile/address-book' },
      { label: 'Communication Preferences', icon: Bell, href: '/customer/profile/communication-preferences' },
      { label: 'Pawzsly & AI', icon: Sparkles, href: '/customer/profile/ai-preferences' },
    ],
  },
  {
    category: 'Partner With Us',
    items: [
      { label: 'Become a Partner', icon: Handshake, href: '/customer/become-a-partner' },
      { label: 'Need Help?', icon: HelpCircle, href: '/customer/help' },
    ],
  },
];



export function AapawzLanding({ products = EMPTY_LANDING_BUCKETS }: { products?: LandingBuckets }) {
  const router = useRouter();

  // REAL bag — the same store the whole application shares
  // (lib/wizard/cart-store). The hydration gate keeps SSR markup stable
  // so the count never flashes or mismatches.
  const cartItems = useCart((s) => s.items);
  const emptySubscribe = () => () => {};
  const cartHydrated = useSyncExternalStore(emptySubscribe, () => true, () => false);
  const cartCount = cartHydrated ? cartItems.reduce((n, i) => n + i.quantity, 0) : 0;

  // REAL session — the page's shared session bootstrap (Slice 2: one
  // call per pageview instead of a portal-session fetch per mounted
  // chrome component; parsing via portalSessionUserFrom is unchanged
  // because bootstrap's user IS the portal-session user). Signed out
  // => the account icon routes to the real sign-in flow; signed in =>
  // the account drawer opens with the real customer-portal routes.
  const [sessionUser, setSessionUser] = useState<PortalSessionUser | null>(null);
  useEffect(() => {
    loadSessionBootstrap()
      .then((d) => setSessionUser(portalSessionUserFrom(d)))
      .catch(() => {});
    // Re-fetch on sign-in/out anywhere in the app (original behavior).
    const onSessionChange = () => {
      refreshSessionBootstrap()
        .then((d) => setSessionUser(portalSessionUserFrom(d)))
        .catch(() => {});
    }
    window.addEventListener('pawz:session-changed', onSessionChange);
    return () => {
      window.removeEventListener('pawz:session-changed', onSessionChange);
    };
  }, []);

  // If the component unmounts while a modal has body.scroll locked
  // (e.g. an account-drawer link navigates away), release the lock.
  useEffect(() => () => {
    document.body.classList.remove('lock');
  }, []);

  // State
  const [toastMessage, setToastMessage] = useState<string>('');
  const [toastVisible, setToastVisible] = useState<boolean>(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Intent selection

  // Animal selection — the Shop-by-animal cards (they route to the real
  // department pages via ANIMAL_SHOP_HREF)

  // Product grid — REAL catalog products passed from the server page
  // (landing-products.ts loads them from the live taxonomy + enterprise
  // catalog as PER-ANIMAL BUCKETS of 8). Filter pills follow the
  // marketplace design ("All products" + the five animals). There is NO
  // sort control: the grid holds exactly 8 products (owner directive
  // 2026-10-25 — "why do we have a sort on a grid that only has eight
  // products?"). The cards are the ONE shared MarketProductCard (7
  // elements: category / name / stars / price / seller / Like / Discuss
  // — no description on the card) — every card routes to its REAL
  // /products/<slug> page.
  const [activeFilter, setActiveFilter] = useState<FilterKey>('All');

  // Category rail — the Shop by Category card rail scrolls horizontally;
  // the small arrow buttons in its section head drive it (owner
  // directive 2026-10-25: "you just need a small arrow" — the arrows are
  // what let the rail carry more cards than fit on screen).
  const catRailRef = useRef<HTMLDivElement | null>(null);
  const scrollCatRail = (dir: 1 | -1) => {
    catRailRef.current?.scrollBy({ left: dir * 344, behavior: 'smooth' });
  };

  // Quick-look is retired (owner directive 2026-10-22: path-based routing —
  // cards route to the REAL /products/<slug> pages with their own metadata).

  // Newsletter Form

  const triggerToast = (msg: string) => {
    setToastMessage(msg);
    setToastVisible(true);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastVisible(false);
    }, 2500);
  };

  // The hamburger IS THE AI (owner ruling 2026-10-20: "the hamburger was
  // transferred and made the AI" — there is no nav sidebar because the
  // navigation lives in the top header). It opens the REAL root-layout
  // Pawzsly chat; the landing.css hides the orange companion tab while
  // the landing is mounted.
  const openPawzsly = () => {
    closeAccount();
    window.dispatchEvent(new Event('pawzsly:open'));
  };

  // Account Drawer
  const [isAccountOpen, setIsAccountOpen] = useState<boolean>(false);

  const openAccount = () => {
    setIsAccountOpen(true);
    document.body.classList.add('lock');
  };

  const closeAccount = React.useCallback(() => {
    setIsAccountOpen(false);
    document.body.classList.remove('lock');
  }, []);

  // Real sign-out — same call the site chrome's account sheet makes.
  const handleSignOut = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // sign-out is best-effort; the session cookie is the truth
    }
    setSessionUser(null);
    closeAccount();
    // Tell every mounted chrome/listener (original behavior).
    window.dispatchEvent(new Event('pawz:session-changed'));
    triggerToast('Signed out');
    router.refresh();
  };

  // Keyboard: Escape closes the account drawer (search + mega live in the
  // ONE global header component now).
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isAccountOpen) closeAccount();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAccountOpen, closeAccount]);

  // Mockup parallax: the collection tile photos drift slightly against
  // scroll (the mockup's own script, ported; reduced-motion respected).
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const layers = Array.from(
      document.querySelectorAll<HTMLElement>('.pawz-landing [data-parallax]'),
    );
    if (!layers.length) return;
    let queued = false;
    const update = () => {
      const vh = window.innerHeight;
      layers.forEach((el) => {
        const rect = el.parentElement?.getBoundingClientRect();
        if (!rect || rect.bottom < -100 || rect.top > vh + 100) return;
        const strength = Number(el.dataset.parallax || 0.1);
        const offset = rect.top + rect.height / 2 - vh / 2;
        const shift = Math.max(-18, Math.min(18, -offset * strength));
        el.style.transform = `translate3d(0, ${shift}px, 0) scale(1.02)`;
      });
      queued = false;
    };
    const onScroll = () => {
      if (!queued) {
        queued = true;
        requestAnimationFrame(update);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    update();
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  // Quick-look is retired — cards are REAL /products/<slug> links now.

  // The bag icon opens the REAL bag page — same route the site chrome's
  // bag link targets, with the real shared cart count above.
  const handleCartClick = () => {
    router.push('/shop/bag');
  };

  // The active filter's bucket — REAL catalog items, exactly the grid's
  // 8 (4 columns × 2 rows) under every filter, All included.
  const filteredProducts = products[activeFilter] ?? [];

  return (
    <MarketChromeProvider toast={triggerToast} openPawzsly={openPawzsly}>
    <div className="pawz-landing">
      {/* 1. ANNOUNCEMENT BAR */}
      {/* 1. GLOBAL CHROME — the ONE global header (announcement + header
          + real search + nav + zip strip + mobile bar), the same
          component every other page mounts. */}
      <GlobalSiteHeader sessionUser={sessionUser} onOpenAccount={openAccount} />
      {/* Legacy #product-<slug> hash URLs (the retired quick-look) migrate
          once to the REAL /products/<slug> page. */}
      <HashProductRedirect />


      <main>
        {/* SECTION 1: IMAGE HERO (owner mockup home-mockup__6, 2026-10-23 —
            full-bleed photo with a dark left gradient and white copy;
            replaces the two-column hero above the intent section). */}
        <section className="hero-flat" aria-label="Every part of their world">
          <div
            className="hero-bg"
            style={{ backgroundImage: 'url(/images/home-hero.jpg)' }}
          />
          <div className="hero-inner">
            <h1>
              Every part of
              <br />
              their world.
              <br />
              <span className="teal">
                One better
                <br />
                place.
              </span>
            </h1>
            <p>
              Find the right care, the right products, and the right answers
              for the animals who make your life better.
            </p>
            <div className="hero-ctas">
              <a className="cta-dark" href="#start">
                FIND YOUR NEXT STEP&nbsp;&nbsp;↗
              </a>
              <button
                className="cta-light"
                id="heroAsk"
                onClick={openPawzsly}
              >
                ASK PAWZSLY&nbsp;&nbsp;✳
              </button>
            </div>
          </div>
        </section>

        {/* COLLECTION GRID — PAWZ letter tiles (owner mockup home-mockup__6;
            part of the one connected hero, between the photo hero and the
            campaign band). */}
        <section
          className="collection-grid"
          aria-label="PAWZ letter collection"
        >
          <span className="grid-title">PAWZ letter collection</span>
          <a className="tile" href="/shop">
            <img
              src="/images/home-tile-p.jpg"
              alt="Person wearing a cream shirt with a large P"
              data-parallax="0.09"
            />
            <span className="tile-label">
              <small>Shop now ↗</small>
            </span>
          </a>
          <a className="tile" href="/shop">
            <img
              src="/images/home-tile-a.jpg"
              alt="Person wearing an olive shirt with a large A"
              data-parallax="0.12"
            />
            <span className="tile-label">
              <small>Shop now ↗</small>
            </span>
          </a>
          <a className="tile" href="/shop">
            <img
              src="/images/home-tile-w.jpg"
              alt="Person wearing a blue shirt with a large W"
              data-parallax="0.08"
            />
            <span className="tile-label">
              <small>Shop now ↗</small>
            </span>
          </a>
          <a className="tile" href="/shop">
            <img
              src="/images/home-tile-z.jpg"
              alt="Person wearing a rose shirt with a large Z"
              data-parallax="0.1"
            />
            <span className="tile-label">
              <small>Shop now ↗</small>
            </span>
          </a>
        </section>

        {/* CAMPAIGN BAND (owner mockup — part of the hero). */}
        <section className="campaign">
          <div className="campaign-copy">
            <span className="eyebrow">MEET THE NEW OBSESSION</span>
            <h2>
              BIG
              <br />
              PERSONALITY.
              <br />
              BETTER FINDS.
            </h2>
            <p>
              For the zoomies, the slow mornings, the long walks, and every
              moment in between.
            </p>
            <a className="pill" href="/shop">
              DISCOVER THE EDIT&nbsp;&nbsp;↗
            </a>
          </div>
        </section>

        {/* INTRO / NEEDS BAND (TEAL — the mockup hero stops at this green
            band; same four needs and destinations as the intent section it
            replaces). */}
        <section className="intro" id="start">
          <div className="intro-head">
            <h2>What brings you here today?</h2>
            <p>
              Start with what you need. We&apos;ll shape the next step around
              you.
            </p>
          </div>
          <div className="needs">
            <a className="need" href="/book/appointment">
              <div className="need-top">
                <span className="need-num">01</span>
                <h3>I need care</h3>
                <span className="arrow">↗</span>
              </div>
              <p>Grooming, veterinary services, appointments</p>
            </a>
            <a className="need" href="/shop">
              <div className="need-top">
                <span className="need-num">02</span>
                <h3>I&apos;m shopping</h3>
                <span className="arrow">↗</span>
              </div>
              <p>Find essentials for your animal</p>
            </a>
            <a className="need" href="/e-triage/onboard">
              <div className="need-top">
                <span className="need-num">03</span>
                <h3>I have a concern</h3>
                <span className="arrow">↗</span>
              </div>
              <p>Start guided pet-care triage</p>
            </a>
            <a className="need" href="/learn">
              <div className="need-top">
                <span className="need-num">04</span>
                <h3>I want to learn</h3>
                <span className="arrow">↗</span>
              </div>
              <p>Clear answers, useful lessons, better care</p>
            </a>
          </div>
        </section>

        {/* home_hero_secondary (Ads v2) — below the complete hero unit:
            hero + letter tiles + campaign band + needs band stay one
            composition (owner correction 2026-10-23); the ad sits under it. */}
        <AdSlot placement="home_hero_secondary" />

        {/* SECTION 2 (CONVERTED TO WHITE BACKGROUND): SHOP BY ANIMAL */}
        <section className="content section" id="shop">
          <div className="container">
            <div className="sectionhead">
              <div>
                <h2>
                  Shop by <em>animal.</em>
                </h2>
              </div>
              <p>
                Different animals. Different needs. A more thoughtful way to
                find what belongs in their world.
              </p>
            </div>
          </div>

            <div
              className="animals"
              role="group"
              aria-label="Shop by animal"
            >
              <button
                className="animal"
                data-animal="Dog"
                onClick={() => router.push(ANIMAL_SHOP_HREF['Dog'])}
              >
                <div className="animalimg">
                  <img
                    src="https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=1000&q=80"
                    alt="Golden retriever"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="animalname">
                  <strong>Dog</strong>
                  <span>↗</span>
                </div>
                <div className="animalnote">Food · Walk · Play · Care</div>
              </button>

              <button
                className="animal"
                data-animal="Cat"
                onClick={() => router.push(ANIMAL_SHOP_HREF['Cat'])}
              >
                <div className="animalimg">
                  <img
                    src="https://images.unsplash.com/photo-1573865526739-10659fec78a5?auto=format&fit=crop&w=1000&q=80"
                    alt="Cat looking toward camera"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="animalname">
                  <strong>Cat</strong>
                  <span>↗</span>
                </div>
                <div className="animalnote">
                  Nutrition · Litter · Enrichment
                </div>
              </button>

              <button
                className="animal"
                data-animal="Bird"
                onClick={() => router.push(ANIMAL_SHOP_HREF['Bird'])}
              >
                <div className="animalimg">
                  <img
                    src="https://images.unsplash.com/photo-1552728089-57bdde30beb3?auto=format&fit=crop&w=1000&q=80"
                    alt="Colorful parrot"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="animalname">
                  <strong>Bird</strong>
                  <span>↗</span>
                </div>
                <div className="animalnote">Feed · Habitat · Enrichment</div>
              </button>

              <button
                className="animal"
                data-animal="Reptiles"
                onClick={() => router.push(ANIMAL_SHOP_HREF['Reptiles'])}
              >
                <div className="animalimg">
                  <img
                    src="https://images.unsplash.com/photo-1610629651605-0b181ad69aab?auto=format&fit=crop&w=1000&q=80"
                    alt="Green iguana"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="animalname">
                  <strong>Reptiles</strong>
                  <span>↗</span>
                </div>
                <div className="animalnote">Habitat · Heat · Nutrition</div>
              </button>

              <button
                className="animal"
                data-animal="Small Animal"
                onClick={() => router.push(ANIMAL_SHOP_HREF['Small Animal'])}
              >
                <div className="animalimg">
                  <img
                    src="https://images.unsplash.com/photo-1425082661705-1834bfd09dca?auto=format&fit=crop&w=1000&q=80"
                    alt="Small hamster"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="animalname">
                  <strong>Small animal</strong>
                  <span>↗</span>
                </div>
                <div className="animalnote">Bedding · Habitat · Feed</div>
              </button>

              <button
                className="animal"
                data-animal="Aquatics"
                onClick={() => router.push(ANIMAL_SHOP_HREF['Aquatics'])}
              >
                <div className="animalimg">
                  <img
                    src="https://images.unsplash.com/photo-1720001586147-0bfee9e5dba2?auto=format&fit=crop&w=1000&q=80"
                    alt="Goldfish swimming in an aquarium"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="animalname">
                  <strong>Aquatics</strong>
                  <span>↗</span>
                </div>
                <div className="animalnote">Food · Tanks · Habitat</div>
              </button>
            </div>
        </section>

        {/* SHOP BY CATEGORY — full-bleed department mosaic (owner add
            2026-10-25, her Shop by Category reference: tall feature tile,
            labels on the photo, hairline gaps, edge to edge). Tiles are
            REAL taxonomy departments with their live hero images and
            shop paths — censused 2026-10-25: Dog Toys 1,274 items, Dog
            Treats & Chews 1,993, Cat Litter 56, Cat Toys 44, Dog Beds &
            Bedding 189, Cat Beds 18, Flea & Tick for Cats 19. */}
        <section className="content section" id="categories">
          <div className="container">
            <div className="sectionhead">
              <div>
                <h2>
                  Shop by <em>category.</em>
                </h2>
              </div>
              <div className="railnav" role="group" aria-label="Scroll categories">
                <button type="button" aria-label="Scroll categories back" onClick={() => scrollCatRail(-1)}>
                  ‹
                </button>
                <button type="button" aria-label="Scroll categories forward" onClick={() => scrollCatRail(1)}>
                  ›
                </button>
              </div>
            </div>
          </div>
          <div className="catmosaic" ref={catRailRef}>
            <Link className="cattile tall" href="/shop/dog/dog-toys">
              <img
                src="https://qdgfkxbkqcnuhckhvhzd.supabase.co/storage/v1/object/public/category-images/32f6d9f6-aa26-4e9b-85e5-b2e4b0c7dcca/hero.jpg"
                alt="Dog toys"
                referrerPolicy="no-referrer"
              />
              <span className="catlabel">Dog Toys</span>
            </Link>
            <Link className="cattile wide" href="/shop/dog/dog-treats-and-chews">
              <img
                src="https://cdn.shopify.com/s/files/1/0561/6120/6467/products/076344102359-2.jpg?v=1693179439"
                alt="Dog treats and chews"
                referrerPolicy="no-referrer"
              />
              <span className="catlabel">Dog Treats & Chews</span>
            </Link>
            <Link className="cattile" href="/shop/cat/cat-litter">
              <img
                src="https://qdgfkxbkqcnuhckhvhzd.supabase.co/storage/v1/object/public/category-images/2c442d19-91eb-4bd7-ae68-10386806eef6/hero.jpg"
                alt="Cat litter"
                referrerPolicy="no-referrer"
              />
              <span className="catlabel">Cat Litter</span>
            </Link>
            <Link className="cattile" href="/shop/cat/cat-toys">
              <img
                src="https://qdgfkxbkqcnuhckhvhzd.supabase.co/storage/v1/object/public/category-images/dfddad96-a7f2-497d-b28b-247548d7a11f/hero.jpg"
                alt="Cat toys"
                referrerPolicy="no-referrer"
              />
              <span className="catlabel">Cat Toys</span>
            </Link>
            <Link className="cattile wide" href="/shop/dog/dog-beds-and-bedding">
              <img
                src="https://cdn.shopify.com/s/files/1/0126/7249/9769/products/Replacement-Cover-for-Calming-Donut-Dog-Bed-in-Lux-Fur-45x45.jpg?v=1739475602"
                alt="Dog beds and bedding"
                referrerPolicy="no-referrer"
              />
              <span className="catlabel">Dog Beds</span>
            </Link>
            <Link className="cattile" href="/shop/cat/cat-beds">
              <img
                src="https://qdgfkxbkqcnuhckhvhzd.supabase.co/storage/v1/object/public/category-images/8356ffd9-cdf6-476a-bf55-94a2efc46326/hero.jpg"
                alt="Cat beds"
                referrerPolicy="no-referrer"
              />
              <span className="catlabel">Cat Beds</span>
            </Link>
            <Link className="cattile" href="/shop/cat/flea-tick-solutions-for-cats">
              <img
                src="https://qdgfkxbkqcnuhckhvhzd.supabase.co/storage/v1/object/public/category-images/f96f209a-71b5-4c75-ada1-24ffe34c07cc/hero.jpg"
                alt="Flea and tick solutions for cats"
                referrerPolicy="no-referrer"
              />
              <span className="catlabel">Flea & Tick</span>
            </Link>
            {/* Added with the rail arrows (2026-10-25): more cards, by
                shopping intent — real taxonomy nodes with their live
                hero images (censused 2026-10-25: Health & Wellness 382
                items, Grooming 349, Collars, Leashes & Apparel 254).
                Dog Food (1,729) and Cat Food (1,119) join this rail the
                moment their taxonomy nodes carry hero images — neither
                node has one today (named data debt, 2026-10-25 audit). */}
            <Link className="cattile" href="/shop/dog/health-wellness">
              <img
                src="https://qdgfkxbkqcnuhckhvhzd.supabase.co/storage/v1/object/public/category-images/e15213ef-3a27-510e-8ed3-717239228ea9/hero.jpg"
                alt="Dog health and wellness"
                referrerPolicy="no-referrer"
              />
              <span className="catlabel">Health & Wellness</span>
            </Link>
            <Link className="cattile" href="/shop/dog/grooming">
              <img
                src="https://cdn.shopify.com/s/files/1/0513/3411/9586/files/Group_Travel_Hypo.png?v=1775745495"
                alt="Dog grooming"
                referrerPolicy="no-referrer"
              />
              <span className="catlabel">Grooming</span>
            </Link>
            <Link className="cattile" href="/shop/dog/collars-leashes-harnesses">
              <img
                src="https://qdgfkxbkqcnuhckhvhzd.supabase.co/storage/v1/object/public/category-images/8579fb24-05fd-5c9e-926a-8fd097acc288/hero.jpg"
                alt="Collars, leashes and apparel for dogs"
                referrerPolicy="no-referrer"
              />
              <span className="catlabel">Collars & Leashes</span>
            </Link>
          </div>
        </section>

        {/* SECTION 3: PRODUCTS — the REAL catalog grid (owner directive
            2026-10-20: 4 columns × max 2 rows, capped at 8 — the ONE shared
            MarketProductCard with exactly 7 elements, no description on the
            card; clicking a card opens the shared PDP quick-look).
            OWNER MOVE 2026-10-28: the grid renders directly beneath the
            Shop-by-category section. */}
        <section className="content section" id="products">
          <div className="container">
            <div className="sectionhead">
              <div>
                <h2>
                  Good choices for <em>everyday care.</em>
                </h2>
              </div>
              <p>
                Real products from the live marketplace — pricing and stock
                straight from the catalog, with quick checkout.
              </p>
            </div>

            <div className="toolbar">
              <div
                className="filters"
                role="group"
                aria-label="Filter products"
              >
                {(
                  [
                    'All',
                    'Dog',
                    'Cat',
                    'Bird',
                    'Reptiles',
                    'Small Animal',
                  ] as FilterKey[]
                ).map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`chip ${activeFilter === f ? 'active' : ''}`}
                    onClick={() => setActiveFilter(f)}
                  >
                    {f === 'All'
                      ? 'All products'
                      : f === 'Small Animal'
                      ? 'Small animal'
                      : f}
                  </button>
                ))}
              </div>
              <span
                className="productcount"
                id="productCount"
                aria-live="polite"
              >
                {String(filteredProducts.length).padStart(2, '0')} product
                {filteredProducts.length === 1 ? '' : 's'}
              </span>
            </div>

          </div>

          {filteredProducts.length > 0 ? (
            /* .pawz-market scopes the ONE shared card's stylesheet — the
               same MarketProductCard the /shop grid and every category
               page render; the provider bridges the landing's toast + the
               real AI opener into the shared card/overlay. FULL-BLEED
               (owner reimagine 2026-10-25): the grid sits OUTSIDE the
               container and runs edge to edge like her Shop the Latest
               reference; the head and toolbar above stay containered.
               #latestMarket — the Shop the Latest margin treatment
               (landing.css) targets THIS wrapper by id, not by
               .pawz-market, so the MarketEditorial wrapper (same class,
               no margin) stays full bleed (owner fix 2026-10-29). */
            <div className="pawz-market" id="latestMarket">
              <div className="products marketgrid" id="productGrid">
                {filteredProducts.slice(0, 8).map((p) => (
                  <MarketProductCard key={`${p.id}-${p.slug}`} item={p} />
                ))}
              </div>
            </div>
          ) : (
            <div className="container">
              <div className="findempty" role="status">
                <p>
                  Browse every department in the{' '}
                  <Link href="/shop">full marketplace</Link>.
                </p>
              </div>
            </div>
          )}

          <div className="container">
            <div className="center">
              <Link className="btn primary" href="/shop">
                Explore the marketplace <span>↗</span>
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
                Pawzsly connects the question you have with a next step that
                makes sense—whether that&apos;s a care professional, a product, or a
                trusted lesson.
              </p>
              <button
                className="btn primary"
                id="storyAsk"
                onClick={openPawzsly}
              >
                Meet Pawzsly <span>↗</span>
              </button>
            </div>
            <div className="steps">
              <article className="step">
                <span className="stepno">01 / ASK</span>
                <div>
                  <h3>Start with the real question.</h3>
                  <p>
                    Describe what you need in your own words. You don&apos;t have to
                    know which service or category to look for first.
                  </p>
                </div>
                <span className="stepmark">↗</span>
              </article>
              <article className="step">
                <span className="stepno">02 / UNDERSTAND</span>
                <div>
                  <h3>Get a clearer path forward.</h3>
                  <p>
                    Use guided prompts to add context about your animal and
                    what you&apos;re trying to solve.
                  </p>
                </div>
                <span className="stepmark">↗</span>
              </article>
              <article className="step">
                <span className="stepno">03 / CONNECT</span>
                <div>
                  <h3>Move from answer to action.</h3>
                  <p>
                    Continue to relevant products, learning resources, or
                    available care options without starting over.
                  </p>
                </div>
                <span className="stepmark">↗</span>
              </article>
              <article className="step">
                <span className="stepno">04 / CONTINUE</span>
                <div>
                  <h3>Keep the bigger picture in view.</h3>
                  <p>
                    A connected experience can make each visit more useful as
                    your pet&apos;s needs change.
                  </p>
                </div>
                <span className="stepmark">↗</span>
              </article>
            </div>
          </div>
        </section>

        {/* FEATURE DARK TRIAGE SECTION */}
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
                When something seems off, it can be hard to know what to do
                first. A guided triage helps gather context and point toward
                appropriate next steps—not replace a veterinarian.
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
              <button
                className="btn"
                id="triageOpen"
                onClick={openPawzsly}
              >
                Start a triage <span>↗</span>
              </button>
              <div className="disclaimer">
                URGENT? CONTACT AN EMERGENCY VETERINARY PROVIDER IMMEDIATELY.
              </div>
            </div>
          </div>
        </section>

        {/* THREE SERVICE PROMISE CARDS: ORDERING, SHIPPING & DELIVERY GUARANTEE */}
        <section className="white py-14 md:py-20 border-b border-[var(--line)]" id="promises">
          <div className="container">
            <div className="sectionhead">
              <div>
                <div className="eyebrow">Dependable Care Logistics</div>
                <h2>
                  Ordering, shipping &amp; our <em>promise.</em>
                </h2>
              </div>
              <p>
                From thoughtful checkout to your pet&apos;s doorstep, every order is backed by dependable logistics and a 100% care guarantee.
              </p>
            </div>

            <div className="servicegrid">
              {/* CARD 1: ORDERING */}
              <article className="service">
                <div className="servicetop">
                  <span className="serviceno">01 / ORDERING</span>
                  <PackageCheck className="w-5 h-5 text-[var(--teal)] stroke-[1.8]" />
                </div>
                <h3>Simple, flexible ordering.</h3>
                <p>
                  Order on demand or schedule automatic recurring deliveries with subscriber perks. Pause, swap flavors, or bundle nutrition and care supplies in one seamless basket.
                </p>
                <a href="#care" className="textlink">
                  Explore auto-ordering <span>↗</span>
                </a>
              </article>

              {/* CARD 2: SHIPPING */}
              <article className="service">
                <div className="servicetop">
                  <span className="serviceno">02 / SHIPPING</span>
                  <Truck className="w-5 h-5 text-[var(--teal)] stroke-[1.8]" />
                </div>
                <h3>Fast, climate-care transit.</h3>
                <p>
                  Temperature-monitored nutrition and sensitive wellness items packed with care. Free standard shipping on orders over $49 with live door-to-door transit notifications.
                </p>
                <button
                  type="button"
                  onClick={() => triggerToast('Orders over $49 ship free. Standard delivery takes 2-3 business days.')}
                  className="textlink"
                >
                  Shipping &amp; tracking <span>↗</span>
                </button>
              </article>

              {/* CARD 3: DELIVERY GUARANTEE PROMISE */}
              <article className="service">
                <div className="servicetop">
                  <span className="serviceno">03 / DELIVERY GUARANTEE</span>
                  <ShieldCheck className="w-5 h-5 text-[var(--teal)] stroke-[1.8]" />
                </div>
                <h3>100% delivery guarantee.</h3>
                <p>
                  If an item arrives damaged, doesn&apos;t agree with your animal, or isn&apos;t what you expected, we make it right. Free 30-day returns and fresh batch guarantee.
                </p>
                <button
                  type="button"
                  onClick={() => triggerToast('Our promise: 100% satisfaction guarantee with free 30-day returns.')}
                  className="textlink"
                >
                  Our care guarantee <span>↗</span>
                </button>
              </article>
            </div>
          </div>
        </section>

        {/* CARE SERVICES SECTION (WHITE) */}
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
                Move from discovery to a useful next step, with the right kind of
                support for the moment.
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
                  Explore grooming services and appointment options, starting with
                  Memphis and expanding to the wider marketplace.
                </p>
                <a className="textlink" href="#start">
                  Explore grooming <span>↗</span>
                </a>
              </article>

              <article className="service">
                <div className="servicetop">
                  <span className="serviceno">02 / VETERINARY</span>
                  <span className="serviceicon">＋</span>
                </div>
                <h3>Care when you have questions.</h3>
                <p>
                  Find the appropriate veterinary pathway, from general guidance
                  to professional care and urgent escalation.
                </p>
                <button
                  type="button"
                  className="textlink"
                  data-open="triage"
                  onClick={openPawzsly}
                >
                  Explore vet care <span>↗</span>
                </button>
              </article>

              <article className="service">
                <div className="servicetop">
                  <span className="serviceno">03 / PERSONALIZED</span>
                  <span className="serviceicon">↗</span>
                </div>
                <h3>A little help choosing.</h3>
                <p>
                  Use Pawzsly to navigate products, services, and education based
                  on the question you came in with.
                </p>
                <button
                  type="button"
                  className="textlink"
                  data-open="ask"
                  onClick={openPawzsly}
                >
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
              <div className="eyebrow" style={{ color: '#171916' }}>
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
                Make learning a natural part of pet care—from quick answers to
                deeper lessons through the Learning Academy, Pawzsly U, and Pet
                Education Center.
              </p>
              <Link className="btn" href="/learn">
                Explore learning <span>↗</span>
              </Link>
            </div>
          </div>
        </section>

        {/* SECTION 4 (CONVERTED TO WHITE BACKGROUND): EDUCATION SECTION */}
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
                Helpful information should meet people where they are, then give
                them a way to go deeper.
              </p>
            </div>
            <div className="servicegrid">
              <article className="service">
                <div className="servicetop">
                  <span className="serviceno">01 / LEARNING ACADEMY</span>
                  <span className="serviceicon">↗</span>
                </div>
                <h3>Learn what matters now.</h3>
                <p>
                  Practical explainers and learning paths for everyday pet
                  ownership.
                </p>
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
                <p>
                  Structured lessons designed to make animal care easier to
                  understand.
                </p>
                <Link className="textlink" href="/learn">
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
                <button
                  type="button"
                  className="textlink"
                  data-open="ask"
                  onClick={openPawzsly}
                >
                  Ask a question <span>↗</span>
                </button>
              </article>
            </div>
          </div>
        </section>

        {/* OWNER PLACEMENT 2026-10-28: the three /shop editorial bands
            ("More ways to care." / "A little refresh." / "The details
            matter.") close the HOME page too — the same journey every
            shop category page ends with (MarketEditorial, single source).
            The wrapper class comes from MarketEditorial itself
            (.pawz-market) since this landing's root only carries
            .pawz-landing. */}
        <MarketEditorial />

        {/* NEWSLETTER — REMOVED here (owner directive 2026-10-22: the page
            rendered the teal band TWICE — a double email bar). The ONE
            newsletter lives inside MarketFooter below (single source, same
            endpoint, same copy). Never re-add a local band. */}
      </main>

      {/* FOOTER — the ONE global footer component (owner-approved spec:
          Support / Seller-U · Services · Shop · Partners · Education ·
          Corporate + the marketplace tagline + © 2026 + Privacy ·
          Accessibility · Legal). Rendered from market/chrome.tsx so a
          single change updates the landing, /shop, and every category
          page — never edit locally. */}
      <MarketFooter onOpenPawzsly={openPawzsly} />

      {/* MOBILE BOTTOM NAVIGATION BAR — the hamburger entry here is the
          AI too (same rule as the header: the nav lives in the header).
          Shop, Search, and Account hit the real routes. */}

      {/* ACCOUNT DRAWER BACKDROP */}
      <div
        className={`backdrop ${isAccountOpen ? 'open' : ''}`}
        id="accountBackdrop"
        onClick={closeAccount}
      />

      {/* ACCOUNT DRAWER MATCHING SPECIFICATIONS */}
      <aside
        className={`drawer account-drawer bg-white ${isAccountOpen ? 'open' : ''}`}
        id="accountDrawer"
        role="dialog"
        aria-modal="true"
        aria-label="Account management"
        aria-hidden={!isAccountOpen}
        style={{ backgroundColor: '#ffffff' }}
      >
<div className="p-6 md:p-8 flex flex-col h-full overflow-y-auto bg-white text-[#171916]">
          {/* Header — the REAL session (name + email from
              /api/auth/portal-session, same as the site chrome). */}
          <div className="flex items-start justify-between mb-6">
            <div>
              <p className="font-serif text-2xl font-normal tracking-wide text-[#171916] uppercase">
                HI, {((sessionUser?.name || 'there').trim().split(/\s+/)[0] || 'THERE').toUpperCase()}
              </p>
              <p className="text-xs text-[var(--muted)] font-mono mt-1">
                {sessionUser?.email || 'Your account'}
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
                style={{ backgroundColor: '#171916', color: '#ffffff' }}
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
                  <div key={group.category || 'core'}>
                    {group.category && (
                      <div className="font-mono text-[10px] tracking-[0.12em] uppercase text-[#888e86] font-bold mb-2">
                        {group.category}
                      </div>
                    )}
                    <div className="space-y-0.5">
                      {group.items.map((item) => {
                        const Icon = item.icon;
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
                        );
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

              {/* REAL sign-out — POST /api/auth/logout, same call the site
                  chrome account sheet makes. */}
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
                Sign in to see your orders, appointments, pets, and learning in
                one place.
              </p>
              <Link
                href="/access-customer"
                onClick={closeAccount}
                style={{ backgroundColor: '#171916', color: '#ffffff' }}
                className="w-full py-3.5 px-4 flex items-center justify-center font-mono text-[11px] tracking-wider uppercase hover:bg-[var(--teal)] transition-colors"
              >
                SIGN IN
              </Link>
            </>
          )}
        </div>
      </aside>


      {/* PRODUCT ROUTING — the quick-look SPA overlay is retired (owner
          directive 2026-10-22): every card is a REAL /products/<slug> link
          carrying its own metadata, canonical, and JSON-LD. */}

      {/* TOAST NOTIFICATION — also confirms real quick-adds from the grid
          and the quick-checkout modal ("Added … to your bag ✓") */}

      <div
        className={`toast ${toastVisible ? 'show' : ''}`}
        id="toast"
        role="status"
        aria-live="polite"
      >
        {toastMessage}
      </div>

      {/* QUICK ADD / QUICK CHECKOUT MODAL — the landing carries its own
          chrome; mount the same ONE modal so the home grid's quick add
          opens it (useQuickAdd store). */}
      <QuickAddModal />
    </div>
    </MarketChromeProvider>
  );
}
