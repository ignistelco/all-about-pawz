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
import type { LandingProduct } from '@/components/site/landing/landing-products';
import { displayTitle, RatingLine } from '@/components/site/market/market-ui';

type IntentKey = 'care' | 'shop' | 'question' | 'learn';
type AnimalKey = 'Dog' | 'Cat' | 'Bird' | 'Reptiles' | 'Small Animal';
type FilterKey = 'All' | AnimalKey;

const INTENT_DATA: Record<
  IntentKey,
  { title: string; text: string; action: string }
> = {
  care: {
    title: "Let's find the right care.",
    text: "Choose a service and we'll help you find a sensible next step for your pet.",
    action: 'Explore care',
  },
  shop: {
    title: "Let's shop for your animal.",
    text: 'Choose an animal first, then explore products selected for their everyday needs.',
    action: 'Choose an animal',
  },
  question: {
    title: "Start with what you've noticed.",
    text: 'Pawzsly can guide you through a few questions and help identify an appropriate next step.',
    action: 'Start a triage',
  },
  learn: {
    title: 'Find a useful place to begin.',
    text: 'Explore lessons, quick explainers, and pet-care education built around your questions.',
    action: 'Explore learning',
  },
};

const ANIMAL_SHOP_HREF: Record<AnimalKey, string> = {
  Dog: '/shop/dog',
  Cat: '/shop/cat',
  Bird: '/shop/bird',
  Reptiles: '/shop/reptile',
  'Small Animal': '/shop/small-pet',
};

// Real destinations for the mega-menu links — the SPA mockup's in-page
// behaviors are gone; every entry routes to the live application. The
// 'pawzsly' sentinel opens the REAL Pawzsly chat drawer.
const MEGA_HREF: Record<string, string> = {
  Dog: '/shop/dog',
  Cat: '/shop/cat',
  Bird: '/shop/bird',
  Reptiles: '/shop/reptile',
  'Small Animal': '/shop/small-pet',
  All: '/shop',
  Grooming: '/book/appointment',
  Veterinary: '/book/vet',
  Virtual: '/book/consultation',
  Location: '/docs/help/contact/contact-us',
  Triage: 'pawzsly',
  AI: 'pawzsly',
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
      { label: 'Learn Courses', icon: GraduationCap, href: '/customer/learn' },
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

const ANIMAL_DATA: Record<AnimalKey, { title: string; text: string }> = {
  Dog: {
    title: 'Dog essentials, thoughtfully chosen.',
    text: 'Browse everyday nutrition, grooming, play, and wellness.',
  },
  Cat: {
    title: 'A better world for curious cats.',
    text: 'Find nutrition, litter, enrichment, grooming, and wellness essentials.',
  },
  Bird: {
    title: 'Good care takes the right environment.',
    text: 'Explore feed, habitat, enrichment, and accessories for birds.',
  },
  Reptiles: {
    title: 'Build the right habitat.',
    text: 'Explore habitat, heating, lighting, nutrition, and essential supplies.',
  },
  'Small Animal': {
    title: 'Small companions, considered care.',
    text: 'Browse bedding, habitat, nutrition, and enrichment essentials.',
  },
};

const MEGA_DATA = {
  shop: {
    k: 'Find their kind of good',
    h: 'Shop with your animal in mind.',
    p: 'Start with the animal, then discover the categories that belong in their world.',
    links: [
      ['Dog essentials', 'Dog'],
      ['Cat essentials', 'Cat'],
      ['Bird supplies', 'Bird'],
      ['Reptile habitat', 'Reptiles'],
      ['Small animal care', 'Small Animal'],
      ['Browse all products', 'All'],
    ] as [string, string][],
    f: 'A more thoughtful way to fill the basket.',
  },
  care: {
    k: 'Care, connected',
    h: 'The right support, at the right time.',
    p: 'Discover in-person services, veterinary pathways, and guided help.',
    links: [
      ['Dog grooming', 'Grooming'],
      ['Veterinary care', 'Veterinary'],
      ['Virtual guidance', 'Virtual'],
      ['Start a triage', 'Triage'],
      ['Find local care', 'Location'],
      ['Ask Pawzsly', 'AI'],
    ] as [string, string][],
    f: 'Start with what you need. We’ll help you find the next step.',
  },
};

export function AapawzLanding({ products = [] }: { products?: LandingProduct[] }) {
  const router = useRouter();

  // REAL bag — the same store the whole application shares
  // (lib/wizard/cart-store). The hydration gate keeps SSR markup stable
  // so the count never flashes or mismatches.
  const cartItems = useCart((s) => s.items);
  const emptySubscribe = () => () => {};
  const cartHydrated = useSyncExternalStore(emptySubscribe, () => true, () => false);
  const cartCount = cartHydrated ? cartItems.reduce((n, i) => n + i.quantity, 0) : 0;

  // REAL session — the same no-store fetch the site chrome's account
  // button uses (/api/auth/portal-session). Signed out => the account
  // icon routes to the real sign-in flow; signed in => the account drawer
  // opens with the real customer-portal routes.
  const [sessionUser, setSessionUser] = useState<{ name: string; email?: string } | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch('/api/auth/portal-session', { cache: 'no-store', signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setSessionUser(d && d.user ? { name: d.user.name, email: d.user.email } : null))
      .catch(() => {});
    return () => ctrl.abort();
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

  // Mega menu
  const [activeMega, setActiveMega] = useState<'shop' | 'care' | null>(null);

  // Intent selection
  const [selectedIntent, setSelectedIntent] = useState<IntentKey>('care');

  // Animal selection — the Shop-by-animal cards (they route to the real
  // department pages via ANIMAL_SHOP_HREF)
  const [selectedAnimal, setSelectedAnimal] = useState<AnimalKey>('Dog');

  // Product grid — REAL catalog products passed from the server page
  // (landing-products.ts loads them from the live taxonomy + enterprise
  // catalog). Filter pills follow the marketplace design (ALL FINDS + the
  // five animals).
  const [activeFilter, setActiveFilter] = useState<FilterKey>('All');

  // ♡ wish hearts on the grid cards (local wishlist state — same behavior
  // as the market cards).
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());

  // Quick-look modal — centered product + quick checkout (design intent:
  // click a product card, the modal opens in the middle of the page with
  // the product and an ADD TO BAG path).
  const [modalProduct, setModalProduct] = useState<LandingProduct | null>(null);
  const [modalQty, setModalQty] = useState(1);
  const [modalTab, setModalTab] = useState<'details' | 'shipping' | 'reviews'>('details');

  // Search Panel
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Newsletter Form
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterFeedback, setNewsletterFeedback] = useState<string | null>(null);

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
    closeSearch();
    window.dispatchEvent(new Event('pawzsly:open'));
  };

  const openSearch = () => {
    setIsSearchOpen(true);
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 50);
  };

  const closeSearch = React.useCallback(() => {
    setIsSearchOpen(false);
  }, []);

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
    triggerToast('Signed out');
    router.refresh();
  };

  // Keyboard shortcut for Cmd+K and Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openSearch();
      }
      if (e.key === 'Escape') {
        if (isAccountOpen) closeAccount();
        if (isSearchOpen) closeSearch();
        if (modalProduct) {
          setModalProduct(null);
          document.body.classList.remove('lock');
        }
        if (activeMega) setActiveMega(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAccountOpen, isSearchOpen, modalProduct, activeMega, closeAccount, closeSearch]);

  // Close mega menu on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('header')) {
        setActiveMega(null);
      }
    };
    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, []);

  const handleAnimalSelect = (animal: AnimalKey) => {
    setSelectedAnimal(animal);
    setActiveFilter(animal);
  };

  // REAL quick-add — the shared cart store (same add() the PLP cards and
  // the buy box use). Server re-verifies price at checkout.
  const addToBag = useCart((s) => s.add);

  // Quick-look modal — click a product card, the modal opens centered on
  // the page with the product and quick checkout (ADD TO BAG).
  const openModal = (p: LandingProduct) => {
    setModalProduct(p);
    setModalQty(1);
    setModalTab('details');
    document.body.classList.add('lock');
  };

  const closeModal = React.useCallback(() => {
    setModalProduct(null);
    document.body.classList.remove('lock');
  }, []);

  const handleModalAdd = () => {
    if (!modalProduct) return;
    const n = Math.max(1, Math.min(99, modalQty));
    for (let i = 0; i < n; i++) {
      addToBag({
        productId: modalProduct.id,
        name: modalProduct.name,
        price: `$${(modalProduct.priceCents / 100).toFixed(2)}`,
        image: modalProduct.image,
        alt: modalProduct.name,
        badge: modalProduct.badge,
        category: modalProduct.kind,
      });
    }
    triggerToast(`Added ${n} × ${modalProduct.name} to your bag ✓`);
  };

  // The bag icon opens the REAL bag page — same route the site chrome's
  // bag link targets, with the real shared cart count above.
  const handleCartClick = () => {
    router.push('/shop/bag');
  };

  const handleIntentAction = () => {
    if (selectedIntent === 'care') {
      // The REAL five-step booking flow.
      router.push('/book/appointment');
    } else if (selectedIntent === 'question') {
      // The REAL Pawzsly chat (tele-triage lives inside it).
      openPawzsly();
    } else if (selectedIntent === 'shop') {
      document.querySelector('#shop')?.scrollIntoView({ behavior: 'smooth' });
    } else if (selectedIntent === 'learn') {
      document.querySelector('#learn')?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  // REAL search — same destination the site-wide header search routes to
  // (the shop page's ?q= query, which runs the live product/content
  // catalog search).
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    closeSearch();
    setSearchQuery('');
    router.push(`/shop?q=${encodeURIComponent(q)}`);
  };

  // REAL newsletter capture — the same endpoint the site footer posts to.
  const handleNewsletterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newsletterEmail || !newsletterEmail.includes('@')) return;
    try {
      const r = await fetch('/api/newsletter/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: newsletterEmail, source: 'landing' }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        setNewsletterFeedback(data?.error || 'Could not subscribe right now. Please try again later.');
        return;
      }
      setNewsletterFeedback('Thanks — you are on the list.');
      setNewsletterEmail('');
    } catch {
      setNewsletterFeedback('Could not subscribe right now. Please try again later.');
    }
  };

  // Filtered products — REAL catalog items grouped by animal
  const filteredProducts = activeFilter === 'All'
    ? products
    : products.filter((p) => p.animal === activeFilter);

  return (
    <div className="pawz-landing">
      {/* 1. ANNOUNCEMENT BAR */}
      <div className="announcement">
        CARE, COMMERCE &amp; CURIOSITY — ALL IN ONE PLACE{' '}
        <a href="#start">Explore the experience ↗</a>
      </div>

      {/* 2. HEADER */}
      <header>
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
              aria-expanded={activeMega === 'shop'}
              onClick={() =>
                setActiveMega((prev) => (prev === 'shop' ? null : 'shop'))
              }
            >
              Shop
            </button>
            <button
              type="button"
              className="navlink bg-transparent border-0"
              aria-expanded={activeMega === 'care'}
              onClick={() =>
                setActiveMega((prev) => (prev === 'care' ? null : 'care'))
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
          <div className={`mega ${activeMega ? 'open' : ''}`} id="mega">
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
                        // Real routes — the SPA mockup's in-page behaviors
                        // are gone. 'pawzsly' opens the real chat drawer.
                        const href = MEGA_HREF[val];
                        if (href === 'pawzsly') {
                          openPawzsly();
                        } else if (href) {
                          router.push(href);
                        }
                        setActiveMega(null);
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

      <main>
        {/* SECTION 1 (CONVERTED TO WHITE BACKGROUND): HERO */}
        <section className="hero">
          <div className="container herogrid">
            <div className="herocopy">
              <div className="kicker">
                <span className="dot"></span>
                <span className="eyebrow">
                  The connected pet-care experience
                </span>
              </div>
              <h1>
                Every part of their world.
                <br />
                <em>One better place.</em>
              </h1>
              <p className="lede">
                Find the right care, the right products, and the right answers
                for the animals who make your life better.
              </p>
              <div className="actions">
                <a className="btn primary" href="#start">
                  Find your next step <span>↗</span>
                </a>
                <button
                  className="btn quiet"
                  id="heroAsk"
                  onClick={openPawzsly}
                >
                  Ask Pawzsly <span>✳</span>
                </button>
              </div>
              <div className="proof">
                <span className="proofmark">✳</span>
                <div>
                  <strong>Care that connects the dots.</strong>Shop, book, learn,
                  and get guidance in one place.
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
                <span>01 / The All About Pawz experience</span>
              </div>
            </div>
          </div>
        </section>

        {/* INTENT SECTION (TEAL) */}
        <section className="intent" id="start">
          <div className="container">
            <div className="intenthead">
              <h2>What brings you here today?</h2>
              <p>
                Start with what you need. We&apos;ll shape the next step around you.
              </p>
            </div>
            <div
              className="intentgrid"
              role="group"
              aria-label="Choose what you need"
            >
              <button
                className="intentcard"
                data-intent="care"
                aria-pressed={selectedIntent === 'care'}
                onClick={() => setSelectedIntent('care')}
              >
                <span className="intentnum">01</span>
                <span>
                  <strong>I need care</strong>
                  <small>Grooming, veterinary services, appointments</small>
                </span>
                <span className="arrow">↗</span>
              </button>
              <button
                className="intentcard"
                data-intent="shop"
                aria-pressed={selectedIntent === 'shop'}
                onClick={() => setSelectedIntent('shop')}
              >
                <span className="intentnum">02</span>
                <span>
                  <strong>I&apos;m shopping</strong>
                  <small>Find essentials for your animal</small>
                </span>
                <span className="arrow">↗</span>
              </button>
              <button
                className="intentcard"
                data-intent="question"
                aria-pressed={selectedIntent === 'question'}
                onClick={() => setSelectedIntent('question')}
              >
                <span className="intentnum">03</span>
                <span>
                  <strong>I have a concern</strong>
                  <small>Start guided pet-care triage</small>
                </span>
                <span className="arrow">↗</span>
              </button>
              <button
                className="intentcard"
                data-intent="learn"
                aria-pressed={selectedIntent === 'learn'}
                onClick={() => setSelectedIntent('learn')}
              >
                <span className="intentnum">04</span>
                <span>
                  <strong>I want to learn</strong>
                  <small>Clear answers, useful lessons, better care</small>
                </span>
                <span className="arrow">↗</span>
              </button>
            </div>

            <div className="intentresult" aria-live="polite">
              <div>
                <strong id="intentTitle">
                  {INTENT_DATA[selectedIntent].title}
                </strong>
                <p id="intentText">{INTENT_DATA[selectedIntent].text}</p>
              </div>
              <button
                className="btn"
                id="intentAction"
                onClick={handleIntentAction}
              >
                {INTENT_DATA[selectedIntent].action} <span>↗</span>
              </button>
            </div>
          </div>
        </section>

        {/* SECTION 2 (CONVERTED TO WHITE BACKGROUND): SHOP BY ANIMAL */}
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
                Different animals. Different needs. A more thoughtful way to
                find what belongs in their world.
              </p>
            </div>

            <div
              className="animals"
              role="group"
              aria-label="Shop by animal"
            >
              <button
                className="animal"
                data-animal="Dog"
                aria-pressed={selectedAnimal === 'Dog'}
                onClick={() => handleAnimalSelect('Dog')}
              >
                <div className="animalimg">
                  <img
                    src="https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=650&q=80"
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
                aria-pressed={selectedAnimal === 'Cat'}
                onClick={() => handleAnimalSelect('Cat')}
              >
                <div className="animalimg">
                  <img
                    src="https://images.unsplash.com/photo-1573865526739-10659fec78a5?auto=format&fit=crop&w=650&q=80"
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
                aria-pressed={selectedAnimal === 'Bird'}
                onClick={() => handleAnimalSelect('Bird')}
              >
                <div className="animalimg">
                  <img
                    src="https://images.unsplash.com/photo-1552728089-57bdde30beb3?auto=format&fit=crop&w=650&q=80"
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
                aria-pressed={selectedAnimal === 'Reptiles'}
                onClick={() => handleAnimalSelect('Reptiles')}
              >
                <div className="animalimg">
                  <img
                    src="https://images.unsplash.com/photo-1535591273668-578e31182c4f?auto=format&fit=crop&w=650&q=80"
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
                aria-pressed={selectedAnimal === 'Small Animal'}
                onClick={() => handleAnimalSelect('Small Animal')}
              >
                <div className="animalimg">
                  <img
                    src="https://images.unsplash.com/photo-1425082661705-1834bfd09dca?auto=format&fit=crop&w=650&q=80"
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
            </div>

            <div className="animalfeedback" aria-live="polite">
              <div>
                <strong id="animalTitle">
                  {ANIMAL_DATA[selectedAnimal].title}
                </strong>{' '}
                <span id="animalText">{ANIMAL_DATA[selectedAnimal].text}</span>
              </div>
              {/* Owner rule 2026-10-20: clicking an animal ROUTES to that
                  animal's shop department — the in-page anchor scroll is
                  gone; this is a real navigation to the live shop pages. */}
              <Link href={ANIMAL_SHOP_HREF[selectedAnimal] ?? '/shop'} id="animalLink">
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
              <article className="service" style={{ background: '#ffffff' }}>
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
              <article className="service" style={{ background: '#ffffff' }}>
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
              <article className="service" style={{ background: '#ffffff' }}>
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

        {/* SECTION 3: PRODUCTS — the REAL catalog grid (owner directive
            2026-10-20: the old sample product switcher is replaced by a
            product grid by category on white cards, wired to the live
            database. Clicking a card opens the centered quick-checkout
            modal with the product and ADD TO BAG). */}
        <section className="content section" id="products">
          <div className="container">
            <div className="sectionhead">
              <div>
                <div className="eyebrow">Useful things, well considered</div>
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
                      ? 'All finds'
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

            {filteredProducts.length > 0 ? (
              <div className="products" id="productGrid">
                {filteredProducts.map((p) => {
                  const title = displayTitle(p.name)
                  return (
                  <article key={p.id} className="product" data-kind={p.animal}>
                    <button
                      type="button"
                      className="findopen"
                      aria-label={`View ${title}`}
                      onClick={() => openModal(p)}
                    >
                      <div className="productphoto">
                        {p.image && (
                          <img
                            src={p.image}
                            alt={p.alt}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                          />
                        )}
                        {p.badge && <span className="badge">{p.badge}</span>}
                      </div>
                      <div className="productinfo">
                        <div className="kind">{p.kind}</div>
                        <h3>{title}</h3>
                        <RatingLine item={p} />
                      </div>
                    </button>
                    <div className="productbottom">
                      <strong>${(p.priceCents / 100).toFixed(2)}</strong>
                      <button
                        type="button"
                        className="plusbtn"
                        aria-label={`Quick add ${title} to bag`}
                        onClick={() => {
                          addToBag({
                            productId: p.id,
                            name: title,
                            price: `$${(p.priceCents / 100).toFixed(2)}`,
                            image: p.image,
                            alt: p.alt,
                            badge: p.badge,
                            category: p.kind,
                          });
                          triggerToast(`Added ${title} to your bag ✓`);
                        }}
                      >
                        +
                      </button>
                    </div>
                    <button
                      type="button"
                      className={`wish${likedIds.has(p.id) ? ' saved' : ''}`}
                      aria-pressed={likedIds.has(p.id)}
                      aria-label={`${likedIds.has(p.id) ? 'Remove' : 'Save'} ${title}`}
                      onClick={() => {
                        setLikedIds((prev) => {
                          const next = new Set(prev)
                          if (next.has(p.id)) {
                            next.delete(p.id)
                            triggerToast('Removed from your wishlist')
                          } else {
                            next.add(p.id)
                            triggerToast('Saved to your wishlist')
                          }
                          return next
                        })
                      }}
                    >
                      {likedIds.has(p.id) ? '♥' : '♡'}
                    </button>
                  </article>
                  )
                })}
              </div>
            ) : (
              <div className="findempty" role="status">
                <p>The marketplace catalog is loading its first picks.</p>
                <p>
                  Browse every department in the{' '}
                  <Link href="/shop">full marketplace</Link>.
                </p>
              </div>
            )}

            <div className="center">
              <Link className="btn primary" href="/shop">
                Explore the marketplace <span>↗</span>
              </Link>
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

        {/* NEWSLETTER SECTION (TEAL) */}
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
      </main>

      {/* FOOTER — THE DESIGN'S FOOTER, RESTORED (owner ruling 2026-10-20:
          "who authorized you to change my footer?"). This is the comp's
          footer verbatim — Support / Services / Shop / Partners / Education
          / Corporate, "A global marketplace for the animals who make life
          better." — every link wired to its real production route so the
          Help Center, Seller Center, Legal, and Pawzsly U stay reachable
          (they are covered HERE, per the owner: the marketplace nav
          doesn't need the editorial pages because the footer carries
          ABOUT US / SERVICES / OUR PROCESS / PRICING / GALLERY / BOOK /
          CONTACT / FAQ-POLICIES / LEARN). Pure #ffffff. Trademark logo
          hangs right at a restrained size. */}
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
        <button type="button" onClick={() => router.push('/shop')}>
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
            onClick={() => router.push('/access-customer')}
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
              <h2 className="font-serif text-2xl font-normal tracking-wide text-[#171916] uppercase">
                HI, {((sessionUser?.name || 'there').trim().split(/\s+/)[0] || 'THERE').toUpperCase()}
              </h2>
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

      {/* SEARCH PANEL OVERLAY */}
      <div
        className={`searchpanel ${isSearchOpen ? 'open' : ''}`}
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
              { label: 'Dog grooming', href: '/services' },
              { label: 'Cat essentials', href: '/shop/cat' },
              { label: 'Start a triage', href: 'pawzsly' },
              { label: 'Learning Academy', href: '/learn' },
            ] as { label: string; href: string }[]).map((s) => (
              <button
                key={s.label}
                type="button"
                data-search={s.label}
                onClick={() => {
                  closeSearch();
                  if (s.href === 'pawzsly') {
                    openPawzsly();
                  } else {
                    router.push(s.href);
                  }
                }}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* PRODUCT QUICK-LOOK MODAL — centered on the page with the product
          and quick checkout (owner directive). ADD TO BAG is the REAL
          shared cart; DETAILS / SHIPPING / REVIEWS tabs carry the real
          catalog data; the title links to the full PDP. */}
      {modalProduct && (
        <div
          className="findmodal"
          role="dialog"
          aria-modal="true"
          aria-label={`${modalProduct.name} quick checkout`}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <div className="findmodalpanel">
            <button
              type="button"
              className="findmodalclose"
              aria-label="Close product view"
              onClick={closeModal}
            >
              ×
            </button>
            <div className="findmodalgrid">
              <div className="findmodalmedia">
                {modalProduct.image && (
                  <img
                    src={modalProduct.image}
                    alt={modalProduct.alt}
                    referrerPolicy="no-referrer"
                  />
                )}
                {modalProduct.badge && (
                  <span className="badge">{modalProduct.badge}</span>
                )}
              </div>
              <div className="findmodalinfo">
                <div className="kind">{modalProduct.kind}</div>
                <h2>{modalProduct.name}</h2>
                <div className="findmodalprice">
                  ${(modalProduct.priceCents / 100).toFixed(2)}
                  {modalProduct.compareAtPriceCents && modalProduct.compareAtPriceCents > modalProduct.priceCents && (
                    <s>${(modalProduct.compareAtPriceCents / 100).toFixed(2)}</s>
                  )}
                </div>
                <p className="findmodalnote">
                  Transparent pricing · Shipping calculated before payment
                </p>

                <div className="findmodalbuy">
                  <div className="qty" aria-label="Quantity">
                    <button
                      type="button"
                      aria-label="Decrease quantity"
                      onClick={() => setModalQty((q) => Math.max(1, q - 1))}
                    >
                      −
                    </button>
                    <span>{modalQty}</span>
                    <button
                      type="button"
                      aria-label="Increase quantity"
                      onClick={() => setModalQty((q) => Math.min(99, q + 1))}
                    >
                      +
                    </button>
                  </div>
                  <button type="button" className="btn primary" onClick={handleModalAdd}>
                    Add to bag · ${(modalProduct.priceCents * modalQty / 100).toFixed(2)}
                  </button>
                </div>
                <div className="findmodalship">
                  <span>✓</span> Guest checkout · No account required
                  <br />
                  <span>✓</span> Shipping and delivery terms shown before payment
                </div>

                <div className="findmodaltabs" role="tablist" aria-label="Product information">
                  {(['details', 'shipping', 'reviews'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      role="tab"
                      aria-selected={modalTab === t}
                      className={modalTab === t ? 'active' : ''}
                      onClick={() => setModalTab(t)}
                    >
                      {t === 'details' ? 'Details' : t === 'shipping' ? 'Shipping' : 'Reviews'}
                    </button>
                  ))}
                </div>
                <div className="findmodaltabbody" role="tabpanel">
                  {modalTab === 'details' && (
                    <p>
                      {modalProduct.description?.trim() ||
                        'Full specifications, materials, and care guidance live on the product page.'}
                    </p>
                  )}
                  {modalTab === 'shipping' && (
                    <p>
                      Free standard shipping on orders over $49. Temperature-monitored transit
                      for nutrition and wellness items, with live door-to-door tracking. In-store
                      pickup available at 699 Waring Rd, Memphis.
                    </p>
                  )}
                  {modalTab === 'reviews' && (
                    <p>
                      {modalProduct.ratingAvg != null && modalProduct.ratingCount > 0
                        ? `${modalProduct.ratingAvg.toFixed(1)} out of 5 · ${modalProduct.ratingCount} verified buyer review${modalProduct.ratingCount === 1 ? '' : 's'}.`
                        : 'No reviews yet — be the first to review this product after your order arrives.'}
                    </p>
                  )}
                </div>

                <Link
                  className="findmodalfull"
                  href={`/products/${modalProduct.slug}`}
                  onClick={closeModal}
                >
                  View full product details <span>↗</span>
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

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
    </div>
  );
}
