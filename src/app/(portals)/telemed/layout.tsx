'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LayoutGrid, UserPlus, Scale, ShieldCheck, LogOut, X } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { Header } from '@/components/pawz/Header';
import { PortalShellSkeleton } from '@/components/pawz/_shared/PortalShellSkeleton';
import { useSessionQuery } from '@/lib/hooks/useSessionQuery';
import { useTenantLocations } from '@/lib/useTenantLocations';
import { cn } from '@/lib/utils';
import FlagAnnouncement from "@/components/pawz/admin/FlagAnnouncement";
import type { TelemedRole, TelemedSection } from '@/lib/telemed/shared';

// ============================================================================
// Telemedicine portal layout — ONE portal, four user types (veterinarians,
// pharmacies, pet owners, admin), inside the one shared (portals) shell:
// same frame, same Header, same sidebar design tokens as every other
// portal. Pet owners meet telemedicine from their customer portal (§19);
// this tree is the partner + network face.
//
// Navigation is DB-DRIVEN: the rail renders the section list returned by
// GET /api/telemed/modules, which resolves the signed-in person's role
// from their records (portal_users grants, veterinarians roster row,
// partner profiles, partner applications). The shared Sidebar component
// renders fixed per-door nav variants and cannot express a role-resolved
// section list, so the rail is rendered here from that API data — in the
// shell's own sidebar tokens, so the portal theme and design system apply
// unchanged. The parked telemed-foundation branch's bespoke /vet chrome is
// discarded; this layout replaces it.
//
// Sign-in: any signed-in person may enter (the session cookie is
// portal-agnostic); WHAT they see is decided by their records. Applicants
// are customer-scope accounts with an application — the join track is
// their surface. Signed-out visitors go to the customer door.
// ============================================================================

const SECTION_ICONS: Record<string, React.ElementType> = {
  overview: LayoutGrid,
  join: UserPlus,
  scope: Scale,
  desk: ShieldCheck,
};

const ROLE_LABELS: Record<TelemedRole, string> = {
  admin: 'Platform Admin',
  vet: 'Veterinarian',
  pharmacy: 'Pharmacy Partner',
  vet_applicant: 'Vet Applicant',
  pharmacy_applicant: 'Pharmacy Applicant',
  none: 'Network Visitor',
};

interface ModulesState {
  role: TelemedRole;
  sections: TelemedSection[];
}

export default function TelemedLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [hasHydrated, setHasHydrated] = useState(false);
  const [modules, setModules] = useState<ModulesState | null>(null);
  const {
    currentUser,
    setUser,
    mobileOpen,
    setMobileOpen,
    isSidebarCollapsed,
    toggleSidebar,
    selectedLocation,
    setSelectedLocation,
    locations,
    setActiveModal,
  } = useAppStore();

  useTenantLocations('public');

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    const unsub = useAppStore.persist.onFinishHydration(() => setHasHydrated(true));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (useAppStore.persist.hasHydrated()) setHasHydrated(true);
    return unsub;
  }, []);

  // The gate's memory (Journey L4 mechanism, applied to this portal by
  // the telemed build): a signed-out traveler is sent to the sign-in
  // door WITH the full destination (path + query) they were headed to,
  // carried as ?redirect= — /access-customer reads it into
  // AuthExperience, whose email door posts it to /api/auth/login and
  // whose Google door passes it as next=, so after sign-in the traveler
  // returns HERE instead of landing on a default home.
  const gateDestination = () => {
    if (typeof window === 'undefined') return '/access-customer';
    const here = window.location.pathname + window.location.search;
    return here.startsWith('/telemed')
      ? `/access-customer?redirect=${encodeURIComponent(here)}`
      : '/access-customer';
  };

  const session = useSessionQuery((serverUser) => {
    if (serverUser) {
      useAppStore.getState().setUser(serverUser);
    } else {
      useAppStore.getState().setUser(null);
      router.replace(gateDestination());
    }
  });

  useEffect(() => {
    if (!session.isResolved) return;
    if (!session.user) router.replace(gateDestination());
  }, [session.isResolved, session.user, router]);

  // The DB-driven rail: role + sections from the caller's own records.
  useEffect(() => {
    if (!session.isResolved || !session.user) return;
    let cancelled = false;
    fetch('/api/telemed/modules', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d) setModules({ role: d.role, sections: d.sections || [] });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [session.isResolved, session.user]);

  if (!hasHydrated || !currentUser) {
    return <PortalShellSkeleton />;
  }

  const signOut = () => {
    fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
    router.replace('/');
  };

  const today = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  const railLinkClass = (active: boolean) =>
    cn(
      'group/item relative flex w-full items-center rounded-lg text-[13px] leading-none transition-colors duration-150 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-sidebar',
      isSidebarCollapsed ? 'justify-center p-2.5' : 'gap-2.5 px-3 py-2',
      active
        ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium'
        : 'text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground'
    );

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-background text-foreground antialiased font-sans">
      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-40 bg-foreground/40 backdrop-blur-xs lg:hidden"
        />
      )}

      {/* Rail — sections resolved from the signed-in person's records. */}
      <aside
        className={cn(
          'fixed top-0 bottom-0 left-0 z-50 flex flex-col flex-shrink-0 h-screen overflow-hidden select-none bg-sidebar text-sidebar-foreground transition-[width,transform] duration-200 ease-in-out',
          mobileOpen ? 'translate-x-0 w-60' : '-translate-x-full lg:translate-x-0',
          isSidebarCollapsed ? 'lg:w-16' : 'lg:w-60'
        )}
      >
        <div
          className={cn(
            'sticky top-0 z-10 flex items-center justify-between flex-shrink-0 border-b border-sidebar-border bg-sidebar',
            isSidebarCollapsed ? 'flex-col gap-2 px-3 h-14' : 'h-14 px-5'
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/icon-512.png" alt="All About Pawz" className="h-9 w-9 shrink-0 rounded-full object-contain" />
            {!isSidebarCollapsed && (
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold tracking-tight leading-tight truncate">all about pawz</span>
                <span className="block text-[10px] font-medium text-sidebar-foreground/60 leading-tight">Telemedicine</span>
              </span>
            )}
          </div>
          <button
            onClick={() => setMobileOpen(false)}
            className="lg:hidden p-1.5 rounded-lg hover:bg-sidebar-accent cursor-pointer"
            aria-label="Close menu"
          >
            <X className="size-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto custom-scrollbar px-2 pb-2">
          {!isSidebarCollapsed && (
            <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-sidebar-foreground/50">
              Telemedicine
            </p>
          )}
          {(modules?.sections || []).map((s) => {
            const Icon = SECTION_ICONS[s.key] || LayoutGrid;
            const active = pathname === s.href || (s.href !== '/telemed' && pathname.startsWith(s.href + '/'));
            return (
              <Link
                key={s.key}
                href={s.href}
                onClick={() => setMobileOpen(false)}
                className={railLinkClass(active)}
                title={isSidebarCollapsed ? s.label : undefined}
              >
                <Icon className="size-4 shrink-0" />
                {!isSidebarCollapsed && <span className="truncate">{s.label}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="flex-shrink-0 border-t border-sidebar-border p-2">
          {!isSidebarCollapsed && modules && (
            <p className="px-3 pb-1.5 text-[11px] text-sidebar-foreground/60">
              Signed in as {ROLE_LABELS[modules.role]}
            </p>
          )}
          <button onClick={signOut} className={railLinkClass(false)}>
            <LogOut className="size-4 shrink-0" />
            {!isSidebarCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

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
          onNavigateSection={(section: string) => {
            // The Header's account menu routes "Personal Settings" to
            // 'profile' in every portal; this shell previously passed no
            // handler, so the item silently did nothing.
            if (section === 'profile') router.push('/telemed/profile');
          }}
          currentDate={today}
          activeSection="dashboard"
          isSidebarCollapsed={isSidebarCollapsed}
          onToggleSidebarCollapse={toggleSidebar}
          showPillars={false}
          onSignOut={signOut}
          currentUser={currentUser}
          selectedLocation={selectedLocation}
          onSelectLocation={setSelectedLocation}
          locationsList={locations.map((l) => l.name)}
        />

        <FlagAnnouncement flagKey="vet_announcement" />
        <div className="flex-1 overflow-y-auto custom-scrollbar bg-background">{children}</div>
      </main>
    </div>
  );
}
