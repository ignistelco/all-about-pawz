'use client';

import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useAppStore } from '@/lib/store';
import { Sidebar } from '@/components/pawz/Sidebar';
import { Header } from '@/components/pawz/Header';
import { PortalShellSkeleton } from '@/components/pawz/_shared/PortalShellSkeleton';
import { SellerQuickActionsBar } from '@/components/pawz/seller/SellerQuickActionsBar';
import { SellerSectionNav } from '@/components/pawz/seller/SellerSectionNav';
import { useSessionQuery } from '@/lib/hooks/useSessionQuery';
import { useTenantLocations } from '@/lib/useTenantLocations';
import {
  SELLER_SECTION_HREFS,
  SELLER_NAV_SECTIONS,
  sellerLockedSections,
  sellerSectionBadges,
  type SellerShellData,
} from '@/lib/sellers/nav';
import type { DawgNavSection } from '@/lib/types';
import { cn } from '@/lib/utils';
import FlagAnnouncement from "@/components/pawz/admin/FlagAnnouncement";

// ============================================================================
// Seller portal layout — its OWN sidebar identity (SELLER).
//
// Seller employees resolve with role='admin' + membershipRole in
// SELLER_ROLES (seller | seller | reception). They are NOT real
// admins — they get their own portal at /seller/* so they never see the
// admin OS CRM/Orders/Accounting nav. Real admins (membershipRole='owner'
// | 'admin' | 'platform_admin') are redirected to /admin/dashboard.
//
// Per the owner's spec, seller is email/password only (no Google OAuth).
// ============================================================================

const SELLER_ROLES = ['seller', 'seller', 'reception'];

export default function SellerLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [hasHydrated, setHasHydrated] = useState(false);
  // The shell's source of truth: the seller's own database state from
  // GET /api/seller/shell (record status + capability grants + counts).
  // The full tree renders from the first paint (the navigation IS the
  // tree); until the shell resolves, every section carries a "loading"
  // lock, and afterwards the locks reflect the seller's real access —
  // a section is never hidden, only locked with its reason.
  const [shell, setShell] = useState<SellerShellData | null>(null);
  const [shellLoaded, setShellLoaded] = useState(false);
  const {
    currentUser,
    setUser,
    activeSection,
    setActiveSection,
    mobileOpen,
    setMobileOpen,
    isSidebarCollapsed,
    toggleSidebar,
    selectedLocation,
    setSelectedLocation,
    locations,
    activeModal,
    setActiveModal,
  } = useAppStore();

  // Shell locations = the active tenant's real tenant_locations.
  useTenantLocations('public');

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    const unsub = useAppStore.persist.onFinishHydration(() => setHasHydrated(true));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (useAppStore.persist.hasHydrated()) setHasHydrated(true);
    return unsub;
  }, []);

  // The signed-out bounce carries the traveler's destination — the full
  // in-portal path + query — as ?redirect= through the seller access door
  // and back (the door + /api/auth/login already honor a same-site
  // ?redirect=; dropping it here stranded deep links at the portal home,
  // the same disease the customer gate's L4 fix closed).
  const accessSellerUrl = () => {
    const dest =
      typeof window !== 'undefined'
        ? window.location.pathname + window.location.search
        : pathname || '/seller';
    return dest.startsWith('/seller')
      ? `/access-seller?redirect=${encodeURIComponent(dest)}`
      : '/access-seller';
  };

  // Auth gate — STALE-WHILE-REVALIDATE.
  const session = useSessionQuery((serverUser) => {
    if (serverUser) {
      useAppStore.getState().setUser(serverUser);
    } else {
      useAppStore.getState().setUser(null);
      router.replace(accessSellerUrl());
    }
  });

  const isSeller = (u: any) =>
    !!u && SELLER_ROLES.includes(String(u.membershipRole || '').toLowerCase());

  // Scope enforcement — only after the server session has spoken.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!session.isResolved) return;
    const user = session.user as any;
    if (!user) {
      router.replace(accessSellerUrl());
      return;
    }
    if (isSeller(user)) return; // ✓ seller employee
    if (user.role === 'admin') return; // ✓ platform admin — operator entry (Sunny ruling 2026-10-15: admin is granted the portal, not bounced)
    if (user.role === 'groomer') {
      router.replace('/employee/dashboard');
      return;
    }
    router.replace('/access-customer');
  }, [session.isResolved, session.user, router]);

  // Load the seller shell once the session has admitted a seller. A failed
  // load still resolves shellLoaded with a null shell, which yields the
  // most restricted access (onboarding / communication / account / docs
  // open, everything else locked with the approval reason).
  useEffect(() => {
    if (!session.isResolved || !session.user || !(isSeller(session.user) || (session.user as any).role === 'admin')) return;
    let cancelled = false;
    // The shell payload is the ONLY source the lock map may derive
    // from. A failed fetch (a database timeout under load returned
    // 503 and the old code latched shell=null for the whole page
    // session — the owner watched an approved, fully-granted seller
    // portal render every section locked while its pages worked)
    // retries with backoff instead of settling as a verdict.
    const load = async (attempt: number) => {
      try {
        const r = await fetch('/api/seller/shell', { cache: 'no-store' });
        const d = r.ok ? await r.json() : null;
        if (cancelled) return;
        if (d) {
          setShell(d);
          setShellLoaded(true);
          return;
        }
        throw new Error('shell unavailable');
      } catch {
        if (cancelled) return;
        if (attempt < 3) {
          setTimeout(() => { if (!cancelled) void load(attempt + 1); }, 1500 * (attempt + 1));
        } else {
          // Retries exhausted: resolve loaded with the null shell —
          // the restricted map is then a real derived state, and the
          // focus listener below keeps trying to heal it.
          setShellLoaded(true);
        }
      }
    };
    void load(0);
    // Self-heal: a shell that failed under transient load refetches
    // when the seller comes back to the tab, no page reload needed.
    const heal = () => {
      if (!cancelled) {
        setShell((prev) => {
          if (!prev) void load(0);
          return prev;
        });
      }
    };
    window.addEventListener('focus', heal);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', heal);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.isResolved, session.user]);

  if (!hasHydrated || !currentUser || !(isSeller(currentUser) || currentUser.role === 'admin')) {
    return <PortalShellSkeleton />;
  }

  // Active section follows the route (segment after /seller) when it maps
  // to a seller-center section — direct visits and in-page links highlight
  // correctly, not just sidebar clicks. Tree A segment aliases map onto
  // their nav sections (products→catalog, messages→communication,
  // settings→account, catalog/account/communication keep their own ids).
  const SEGMENT_ALIASES: Partial<Record<string, DawgNavSection>> = {
    products: "catalog",
    messages: "communication",
    settings: "account",
    // The storefront editor hangs off the store's identity (Profile
    // links it twice) — without this alias its pages fell back to
    // whatever section the store last held, and its children bar
    // showed the wrong section's pages (or none).
    "shop-page": "account",
  };
  const rawSegment = (pathname || '').split('/')[2];
  const pathSection = (SEGMENT_ALIASES[rawSegment || ""] || rawSegment) as DawgNavSection | undefined;
  const effectiveSection: DawgNavSection =
    pathSection && SELLER_SECTION_HREFS[pathSection] ? pathSection : activeSection;

  // Until the shell payload actually arrives there is NO lock map —
  // presenting every section as locked-with-a-reason while the data
  // is still loading (or failed) states a verdict the platform never
  // reached. Navigation simply waits (see navigate) instead.
  const lockedSections: Partial<Record<DawgNavSection, string>> = shellLoaded
    ? sellerLockedSections(shell)
    : {};

  const navigate = (section: DawgNavSection) => {
    if (!shellLoaded || lockedSections[section]) return; // locked sections never navigate
    setActiveSection(section);
    router.push(SELLER_SECTION_HREFS[section] || `/seller/${section}`);
  };

  const visibleSections = SELLER_NAV_SECTIONS;
  const today = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-background text-foreground antialiased font-sans">
      <Sidebar
        activeSection={effectiveSection}
        onSelectSection={navigate}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        selectedLocation={selectedLocation}
        onSelectLocation={setSelectedLocation}
        locationsList={locations}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={toggleSidebar}
        variant="seller"
        visibleSections={visibleSections}
        lockedSections={lockedSections}
        sectionBadges={sellerSectionBadges(shell)}
      />

      <main
        className={cn(
          'flex-1 flex flex-col h-full overflow-hidden bg-background text-foreground',
          isSidebarCollapsed ? 'lg:ml-16' : 'lg:ml-60',
          'transition-[margin] duration-200 ease-in-out'
        )}
      >
        <Header
          onOpenMobileMenu={() => setMobileOpen(true)}
          onOpenSearch={() => setActiveModal('search')}
          currentDate={today}
          onNavigateSection={navigate}
          activeSection={effectiveSection}
          isSidebarCollapsed={isSidebarCollapsed}
          onToggleSidebarCollapse={toggleSidebar}
          showPillars={false}
          onSignOut={() => {
            fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
            setUser(null);
            router.replace('/access-seller');
          }}
          currentUser={currentUser}
          selectedLocation={selectedLocation}
          onSelectLocation={setSelectedLocation}
          locationsList={locations.map((l) => l.name)}
        />

        <FlagAnnouncement flagKey="seller_announcement" />
        <SellerQuickActionsBar section={effectiveSection} />
        <SellerSectionNav section={effectiveSection} />
        <div className="flex-1 overflow-y-auto custom-scrollbar bg-background">
          {children}
        </div>
      </main>
    </div>
  );
}
