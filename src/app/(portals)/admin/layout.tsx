'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAppStore } from '@/lib/store';
import { Sidebar } from '@/components/pawz/Sidebar';
import { Header } from '@/components/pawz/Header';
import { QuickActionModals } from '@/components/pawz/Modals/QuickActionModals';
import { ModuleNav } from '@/components/pawz/_shared/ModuleNav';
import { PortalShellSkeleton } from '@/components/pawz/_shared/PortalShellSkeleton';
import { useSessionQuery } from '@/lib/hooks/useSessionQuery';
import { allowedSectionIds } from '@/lib/admin/portal-nav';
import { cn } from '@/lib/utils';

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
    appointments,
    customers,
    pets,
    staffSchedules,
    groomingRecords,
    activeModal,
    setActiveModal,
    addLocation,
    deleteLocation,
  } = useAppStore();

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
    () => allowedSectionIds(allowedModules, isOwner),
    [allowedModules, isOwner],
  );

  if (!hasHydrated || !currentUser || currentUser.role !== 'admin') {
    return <PortalShellSkeleton />;
  }

  const generateId = (prefix: string) => `${prefix}-${Math.random().toString(36).substring(2, 9)}`;

  const handleAddAppointment = (newAppt: Partial<AppointmentItem>) => {
    useAppStore.getState().setAppointments((prev) => [
      {
        id: generateId('appt'),
        time: newAppt.time || '2:30 PM',
        date: newAppt.date || '2026-09-18',
        petName: newAppt.petName || 'Coco',
        breed: newAppt.breed || 'Poodle',
        customerName: newAppt.customerName || 'New Client',
        phone: newAppt.phone || '(214) 555-0000',
        serviceName: newAppt.serviceName || 'Full Groom',
        staffName: newAppt.staffName || 'Sarah M.',
        status: newAppt.status || 'Scheduled',
        price: newAppt.price || 95,
        ...newAppt,
      } as AppointmentItem,
      ...prev,
    ]);
  };

  const handleAddCustomer = (newCust: Partial<Customer>) => {
    useAppStore.getState().setCustomers((prev) => [
      {
        id: generateId('cust'),
        name: newCust.name || 'New Customer',
        email: newCust.email || '',
        phone: newCust.phone || '',
        address: newCust.address || '',
        pets: newCust.pets || [],
        status: newCust.status || 'Active',
        ...newCust,
      } as Customer,
      ...prev,
    ]);
  };

  const handleAddPet = (newPet: Partial<PetRecord>) => {
    useAppStore.getState().setPets((prev) => [
      {
        id: generateId('pet'),
        name: newPet.name || 'New Pet',
        breed: newPet.breed || 'Mixed',
        age: newPet.age || '1 year',
        weight: newPet.weight || '10 lbs',
        ownerName: newPet.ownerName || 'Owner',
        vaccinationStatus: newPet.vaccinationStatus || 'Up to date',
        lastGroomDate: newPet.lastGroomDate || 'N/A',
        specialNotes: newPet.specialNotes || '',
        emoji: newPet.emoji || '🐕',
        ...newPet,
      } as PetRecord,
      ...prev,
    ]);
  };

  const handleAddLocation = () => {
    const name = prompt('Enter location name:');
    if (name) {
      addLocation({
        id: generateId('loc'),
        name: `All About Pawz – ${name}`,
        address: '',
        phone: '',
      });
    }
  };

  return (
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
      />

      <main className={cn(
        'flex-1 flex flex-col h-full overflow-hidden bg-background text-foreground',
        isSidebarCollapsed ? 'lg:ml-16' : 'lg:ml-64',
        'transition-[margin] duration-200 ease-in-out'
      )}>
        <Header
          onOpenMobileMenu={() => setMobileOpen(true)}
          onOpenSearch={() => setActiveModal('search')}
          currentDate="May 12, 2025"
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
          locationsList={switchableTenants.length > 0 ? switchableTenants.map((t) => t.name) : locations.map((l) => l.name)}
          allowedModules={allowedModules}
          isOwner={isOwner}
          tenantName={activeTenantName}
        />

        <div className="flex-1 overflow-y-auto custom-scrollbar bg-background">
          {/* Module icon navigation */}
          <ModuleNav activeSection={activeSection} onNavigate={navigate} allowedSections={allowedSections} />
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
    </div>
  );
}

// Type imports for handlers
import type { AppointmentItem, Customer, PetRecord, DawgNavSection } from '@/lib/types';
