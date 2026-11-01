'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAppStore } from '@/lib/store';
import { Sidebar } from '@/components/pawz/Sidebar';
import { Header } from '@/components/pawz/Header';
import { QuickActionModals } from '@/components/pawz/Modals/QuickActionModals';
import { ModuleNav } from '@/components/pawz/_shared/ModuleNav';
import { PortalChildrenNav } from '@/components/pawz/_shared/PortalChildrenNav';
import { PortalShellSkeleton } from '@/components/pawz/_shared/PortalShellSkeleton';
import { useSessionQuery } from '@/lib/hooks/useSessionQuery';
import { useTenantLocations } from '@/lib/useTenantLocations';
import { allowedSectionIds } from '@/lib/admin/portal-nav';
import { QuickActionProvider, useQuickActionPalette } from '@/providers/QuickActionProvider';
import TenantSubscriptionGate from '@/components/portal/TenantSubscriptionGate';
import { GlobalCommandPalette } from '@/components/common/GlobalCommandPalette';
import { cn } from '@/lib/utils';

// The Header's Search / ⌘K trigger opens the GLOBAL quick-action palette
// (the registry palette: every quick action + global search). It must live
// inside QuickActionProvider to reach the palette's open().
function PaletteHeader(props: Omit<React.ComponentProps<typeof Header>, 'onOpenSearch'>) {
  const { open } = useQuickActionPalette();
  return <Header {...props} onOpenSearch={open} />;
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
// eslint-disable-next-line react-hooks/set-state-in-effect
  const [hasHydrated, setHasHydrated] = useState(false);
  const {
    currentUser,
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

  // Shell locations = the ACTIVE tenant's real tenant_locations.
  // Switching tenant reloads the page (see switchTenant below), which
  // re-runs this and loads the newly active tenant's locations.
  useTenantLocations('admin');

  // Tenant switcher — real tenants from the API, replacing the mock
  // zustand locations (INITIAL_LOCATIONS, Frisco TX) in the header dropdown.
  const [switchableTenants, setSwitchableTenants] = useState<{ id: string; name: string; tenant_type: string; is_master: boolean }[]>([]);
  const [activeTenantId, setActiveTenantId] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/admin/tenants/switchable', { cache: 'no-store' });
        const json = await res.json().catch(() => ({}));
        if (cancelled || !res.ok) return;
        setSwitchableTenants(json.data || []);
        setActiveTenantId(json.current_tenant_id || null);
      } catch { /* header degrades to no switcher */ }
    })();
    return () => { cancelled = true; };
  }, []);

  const switchTenant = async (name: string) => {
    const t = switchableTenants.find((x) => x.name === name);
    if (!t) return;
    try {
      const res = await fetch('/api/admin/tenants/active', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenant_id: t.id }),
      });
      if (!res.ok) return;
      window.location.reload();
    } catch { /* ignore */ }
  };

  const activeTenantName =
    switchableTenants.find((t) => t.id === activeTenantId)?.name ||
    (switchableTenants.length === 1 ? switchableTenants[0].name : selectedLocation);

  // Franchise gating: is the ACTIVE tenant the master? Derived from the
  // same switchable-tenants payload (is_master per tenant). Unknown
  // (payload not yet loaded / tenant not listed) fails open to master —
  // the API-level guard in requireModuleApi is the enforcement; this
  // only shapes navigation. Child tenants lose the master-only nav
  // (Marketplace, Trust & Safety, AI Ops, policies, template assignment)
  // at every role, owner included.
  const isMasterTenant =
    switchableTenants.find((t) => t.id === activeTenantId)?.is_master ?? true;

  // Navigate to a section — updates state AND routes to the URL
  const navigate = (section: DawgNavSection) => {
    setActiveSection(section);
    router.push(`/admin/${section}`);
  };

  // Wait for Zustand persist to hydrate from localStorage
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
// eslint-disable-next-line react-hooks/set-state-in-effect
    const unsub = useAppStore.persist.onFinishHydration(() => setHasHydrated(true));
// eslint-disable-next-line react-hooks/set-state-in-effect
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (useAppStore.persist.hasHydrated()) setHasHydrated(true);
    return unsub;
  }, []);

  // Auth gate — STALE-WHILE-REVALIDATE. The persisted user (localStorage)
  // paints the shell INSTANTLY; the server session (/api/auth/portal-session,
  // pawz_session cookie) is the single source of truth and reconciles in the
  // background: a stale cached user is replaced by the server's answer, and
  // no server session at all sends the visitor to the Admin door — never the
  // public site. The shell NEVER waits on the network: only a first visit
  // with no cached user shows the static skeleton frame while the one check
  // runs.
  const session = useSessionQuery((serverUser) => {
    if (serverUser) {
      useAppStore.getState().setUser(serverUser);
    } else {
      useAppStore.getState().setUser(null);
      router.replace('/admin-login');
    }
  });

  // Scope enforcement — only after the server session has spoken.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!session.isResolved) return;
    const user = session.user;
    if (!user) {
      router.replace('/admin-login');
      return;
    }
    if (user.role === 'groomer') {
      router.replace('/employee/dashboard');
      return;
    }
    if (user.role === 'customer') {
      router.replace('/customer/dashboard');
      return;
    }
    // Seller employees resolve role='admin' with a seller membership —
    // they are NOT real admins and belong in THEIR portal, never the admin OS.
    if (
      user.role === 'admin' &&
      ['seller', 'seller', 'reception'].includes(String(user.membershipRole || '').toLowerCase())
    ) {
      router.replace('/seller/dashboard');
      return;
    }
  }, [session.isResolved, session.user, router]);

  // Module permissions — real grants from public.portal_module_permissions,
  // fetched in the same pattern as the switchable tenants above. The roster
  // lookup finds the portal_users row for the current user (auth user id,
  // falling back to email), then the detail fetch returns their
  // modulePermissions map plus is_owner.
  //
  // FAIL OPEN: allowedModules stays null when the fetch can't complete
  // (network, table missing, no portal row) — the header then shows
  // everything instead of locking an admin out. A successful fetch with an
  // empty grant set is real data and IS applied (deny). Owner bypasses.
  const [allowedModules, setAllowedModules] = useState<string[] | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const user = session.user || currentUser;
    if (!user?.id) return;
    (async () => {
      try {
        const listRes = await fetch('/api/admin/users/permissions?list=1', { cache: 'no-store' });
        if (!listRes.ok) return;
        const listJson = await listRes.json().catch(() => ({}));
        const roster: any[] = listJson.roster || [];
        const row =
          roster.find((r: any) => r.user_id === user.id) ||
          roster.find((r: any) => (r.email || '').toLowerCase() === (user.email || '').toLowerCase());
        if (!row) return; // no portal_users row for this user → fail open
        const dRes = await fetch(
          `/api/admin/users/permissions?portalUserId=${encodeURIComponent(row.id)}`,
          { cache: 'no-store' },
        );
        if (!dRes.ok) return;
        const dJson = await dRes.json().catch(() => ({}));
        const detail = dJson.detail;
        if (!detail || cancelled) return;
        if (detail.is_owner || detail.role_type === 'owner') {
          setIsOwner(true);
          return; // owner bypass — null grants mean "everything"
        }
        const perms: Record<string, string> = detail.modulePermissions || {};
        setAllowedModules(
          Object.entries(perms)
            .filter(([, level]) => level && level !== 'none')
            .map(([key]) => key),
        );
      } catch { /* fail open — header shows everything */ }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.user?.id, currentUser?.id]);

  const allowedSections = useMemo(
    () => allowedSectionIds(allowedModules, isOwner, isMasterTenant),
    [allowedModules, isOwner, isMasterTenant],
  );

  if (!hasHydrated || !currentUser || currentUser.role !== 'admin') {
    return <PortalShellSkeleton />;
  }

  // Appointment creation is a REAL write inside QuickActionModals
  // itself (it resolves the customer/pet/service/groomer against the
  // live lists, then POSTs to /api/admin/crm/appointments, which inserts
  // the crm_appointments row plus its pet/service join rows). Every
  // surface that paints appointments re-fetches that API — AppointmentsView
  // and the admin Calendar both load via fetchEnrichedAppointments — so
  // there is no local echo to update here; this seam only satisfies the
  // modal's callback contract. (The old handler fabricated a local row
  // with invented defaults — 'Coco', 'Sarah M.', '(214) 555-0000' — into
  // a store slice no surface paints; that fabrication is gone.)
  const handleAddAppointment = (_newAppt: Partial<AppointmentItem>) => {};

  // Customer creation is likewise a REAL write inside QuickActionModals
  // itself (action 'crm_add_customer' to /api/admin/crm/actions inserts
  // the crm_customers row). CustomersView self-fetches the directory
  // endpoint and never paints the store's customers slice, so there is
  // no local echo to update here; this seam only satisfies the modal's
  // callback contract.
  const handleAddCustomer = (_newCust: Partial<Customer>) => {};

  // Pet creation is a REAL write inside QuickActionModals itself (it
  // resolves the owner against the live customer list, then posts
  // action 'crm_add_pet' to /api/admin/crm/actions). The store no
  // longer holds a pets slice — /admin/pets fetches
  // /api/admin/crm/pets/profiles — so there is no local echo to update
  // here; this seam only satisfies the modal's callback contract.
  const handleAddPet = (_newPet: Partial<PetRecord>) => {};

  return (
    <QuickActionProvider>
    <TenantSubscriptionGate />
    <div className="h-screen w-screen flex overflow-hidden bg-background text-foreground antialiased font-sans">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={navigate}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        selectedLocation={selectedLocation}
        onSelectLocation={setSelectedLocation}
        locationsList={locations}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={toggleSidebar}
        variant="admin"
        tenantIsMaster={isMasterTenant}
      />

      <main className={cn(
        'flex-1 flex flex-col h-full overflow-hidden bg-background text-foreground',
        isSidebarCollapsed ? 'lg:ml-16' : 'lg:ml-60',
        'transition-[margin] duration-200 ease-in-out'
      )}>
        <PaletteHeader
          onOpenMobileMenu={() => setMobileOpen(true)}
          currentDate={new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
          onNavigateSection={navigate}
          activeSection={activeSection}
          isSidebarCollapsed={isSidebarCollapsed}
          onToggleSidebarCollapse={toggleSidebar}
          onOpenQuickAction={(action) => setActiveModal(action)}
          onSignOut={() => {
            fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
            useAppStore.getState().setUser(null);
            router.replace('/admin-login');
          }}
          currentUser={currentUser}
          selectedLocation={activeTenantName}
          onSelectLocation={switchTenant}
          locationsList={switchableTenants.map((t) => t.name)}
          allowedModules={allowedModules}
          isOwner={isOwner}
          isMasterTenant={isMasterTenant}
          tenantName={activeTenantName}
        />

        <div className="flex-1 overflow-y-auto custom-scrollbar bg-background">
          {/* Module icon navigation */}
          <ModuleNav activeSection={activeSection} onNavigate={navigate} allowedSections={allowedSections} />
          <PortalChildrenNav />
          {children}
        </div>
      </main>

      <QuickActionModals
        activeModal={activeModal}
        onClose={() => setActiveModal(null)}
        onSaveAppointment={handleAddAppointment}
        onSaveCustomer={handleAddCustomer}
        onSavePet={handleAddPet}
        onNavigateSection={navigate}
      />

      {/* Global quick actions — persistent across the whole admin portal:
          ⌘K or the Header's Search trigger opens the registry palette. */}
      <GlobalCommandPalette />
    </div>
    </QuickActionProvider>
  );
}

// Type imports for handlers
import type { AppointmentItem, Customer, PetRecord, DawgNavSection } from '@/lib/types';
