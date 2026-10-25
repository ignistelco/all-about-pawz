'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard, Inbox, Video, HeartPulse, Pill, Building2, ScrollText,
  ArrowLeftRight, FolderOpen, CalendarClock, BadgeCheck, Magnet, FileWarning,
  TriangleAlert, Receipt, LogOut, Menu, X, Stethoscope, GraduationCap,
  ClipboardList, MessageSquare,
} from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { PortalShellSkeleton } from '@/components/pawz/_shared/PortalShellSkeleton';
import { useSessionQuery } from '@/lib/hooks/useSessionQuery';
import { TELEMED_SECTIONS, type TelemedRole } from '@/lib/telemed/surfaces';
import { cn } from '@/lib/utils';

// ============================================================================
// Telemedicine portal layout (/vet/*) — Master Tree B.12 + B.13.
//
// Its OWN shell identity (TELEMEDICINE), following the seller/customer
// pattern: stale-while-revalidate session gate over resolvePortalUser,
// scope enforcement once the server session has spoken. Admitted:
// scope vet (telemedicine partners), scope pharmacy (pharmacy partners),
// and scope admin (the owner bypasses every door of their own platform).
// Everyone else is routed to their own portal; signed-out visitors go
// to the sign-in door. Vet/pharmacy accounts are admin-provisioned
// (portal_users) — there is no self-registration, per the standing rule.
//
// Navigation is generated from the section registry filtered by the
// resolved role and the user's granted portal modules as returned by
// GET /api/vet/modules (portal_module_permissions): the portal is the
// native shell for its two module codes (vet, telemed), so a section
// shows when the role matches and — once an admin has assigned module
// grants to the user — its module is among them. Action permissions
// (portal_action_permissions) gate actions inside surfaces, never the
// shell itself.
// ============================================================================

const SECTION_ICONS: Record<string, typeof LayoutDashboard> = {
  messages: MessageSquare,
  queue: Inbox,
  sessions: Video,
  triage: HeartPulse,
  prescriptions: Pill,
  pharmacy: Building2,
  'pharmacy-audit': ScrollText,
  referrals: ArrowLeftRight,
  records: FolderOpen,
  availability: CalendarClock,
  listings: ClipboardList,
  calendar: CalendarClock,
  teach: GraduationCap,
  credentials: BadgeCheck,
  leads: Magnet,
  claims: FileWarning,
  incidents: TriangleAlert,
  billing: Receipt,
};

interface VetModules {
  role: string;
  modules: { key: string; level: string }[];
  actions: { key: string; allowed: boolean }[];
}

export default function VetLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [hasHydrated, setHasHydrated] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [grants, setGrants] = useState<VetModules | null>(null);
  const { currentUser, setUser } = useAppStore();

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
    return here.startsWith('/vet')
      ? `/access-customer?redirect=${encodeURIComponent(here)}`
      : '/access-customer';
  };

  // Auth gate — STALE-WHILE-REVALIDATE (same as the seller/customer shells).
  const session = useSessionQuery((serverUser) => {
    if (serverUser) {
      useAppStore.getState().setUser(serverUser);
    } else {
      useAppStore.getState().setUser(null);
      router.replace(gateDestination());
    }
  });

  // Scope enforcement — only after the server session has spoken.
  useEffect(() => {
    if (!session.isResolved) return;
    const user = session.user as any;
    if (!user) {
      router.replace(gateDestination());
      return;
    }
    const scope = String(user.scope || '');
    if (scope === 'vet' || scope === 'pharmacy' || scope === 'admin') return;
    // A HELD vet/pharmacy grant admits even when another portal is
    // primary (one identity, many portals — the grants ride on the
    // portal-session user). Judging the primary alone replaced a
    // grant-holding vet to another portal's dashboard.
    const grantScopes = ((user.grants ?? []) as any[]).map((g) => String(g?.scope || ''));
    if (grantScopes.includes('vet') || grantScopes.includes('pharmacy')) return;
    if (scope === 'seller') return router.replace('/seller/dashboard');
    if (scope === 'employee') return router.replace('/employee/dashboard');
    return router.replace('/customer/dashboard');
  }, [session.isResolved, session.user, router]);

  // Granted modules + action gates for nav generation.
  useEffect(() => {
    if (!session.isResolved || !session.user) return;
    const scope = String((session.user as any).scope || '');
    const grantScopes = (((session.user as any).grants ?? []) as any[]).map((g) => String(g?.scope || ''));
    if (
      !['vet', 'pharmacy', 'admin'].includes(scope) &&
      !grantScopes.includes('vet') &&
      !grantScopes.includes('pharmacy')
    )
      return;
    let alive = true;
    fetch('/api/vet/modules', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (alive && j) setGrants({ role: String(j.role || scope), modules: j.modules || [], actions: j.actions || [] });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [session.isResolved, session.user]);

  const user = (session.user as any) || currentUser;
  const scope = String(user?.scope || '');
  const grantScopes = ((user?.grants ?? []) as any[]).map((g) => String(g?.scope || ''));
  const admitted =
    scope === 'vet' ||
    scope === 'pharmacy' ||
    scope === 'admin' ||
    grantScopes.includes('vet') ||
    grantScopes.includes('pharmacy');
  // The role follows the ADMITTING identity: a pharmacy-grant holder
  // whose primary is another portal is pharmacy here, not vet.
  const roleScope = ['vet', 'pharmacy', 'admin'].includes(scope)
    ? scope
    : grantScopes.includes('pharmacy')
      ? 'pharmacy'
      : scope;
  const role: TelemedRole | 'admin' =
    grants?.role === 'pharmacy' || roleScope === 'pharmacy'
      ? 'pharmacy'
      : grants?.role === 'admin' || roleScope === 'admin'
        ? 'admin'
        : 'vet';

  const sections = useMemo(() => {
    const grantedCodes = new Set(
      (grants?.modules || []).filter((m) => m.level !== 'none').map((m) => m.key),
    );
    return TELEMED_SECTIONS.filter((s) => {
      if (role !== 'admin' && !s.roles.includes(role)) return false;
      // Once an admin has assigned module grants, they bound the nav.
      if (role !== 'admin' && grantedCodes.size > 0 && !grantedCodes.has(s.module)) return false;
      return true;
    });
  }, [grants, role]);

  if (!hasHydrated || !session.isResolved || !user || !admitted) {
    return <PortalShellSkeleton />;
  }

  const roleLabel = role === 'admin' ? 'Platform Admin' : role === 'pharmacy' ? 'Pharmacy Partner' : 'Veterinarian';

  const nav = (
    <nav className="flex-1 overflow-y-auto custom-scrollbar px-3 py-4 space-y-1">
      <Link
        href="/vet/dashboard"
        onClick={() => setMobileOpen(false)}
        className={cn(
          'flex items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium transition-colors',
          pathname === '/vet/dashboard'
            ? 'bg-[#007C7D]/10 text-[#007C7D]'
            : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
        )}
      >
        <LayoutDashboard className="size-4 shrink-0" /> Dashboard
      </Link>
      {sections.map((s) => {
        const Icon = SECTION_ICONS[s.slug] || LayoutDashboard;
        const href = `/vet/${s.slug}`;
        const active = pathname === href || pathname.startsWith(href + '/');
        return (
          <Link
            key={s.slug}
            href={href}
            onClick={() => setMobileOpen(false)}
            className={cn(
              'flex items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium transition-colors',
              active
                ? 'bg-[#007C7D]/10 text-[#007C7D]'
                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
            )}
          >
            <Icon className="size-4 shrink-0" /> {s.label}
          </Link>
        );
      })}
    </nav>
  );

  const sidebarBody = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 border-b border-border px-4 py-4">
        <span className="flex size-9 items-center justify-center rounded-lg bg-[#007C7D] text-white">
          <Stethoscope className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-bold leading-tight text-foreground">All About Pawz</p>
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Telemedicine</p>
        </div>
      </div>
      {nav}
      <div className="border-t border-border px-3 py-3">
        <button
          onClick={() => {
            fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
            setUser(null);
            router.replace(gateDestination());
          }}
          className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          <LogOut className="size-4 shrink-0" /> Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background font-sans text-foreground antialiased">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-border bg-card lg:block">{sidebarBody}</aside>

      {/* Mobile sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 bg-card shadow-xl">{sidebarBody}</aside>
        </div>
      )}

      <main className="flex h-full flex-1 flex-col overflow-hidden">
        <header className="flex items-center gap-3 border-b border-border bg-card px-4 py-3 sm:px-6">
          <button
            className="rounded-md border border-border p-1.5 lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
          >
            <Menu className="size-4" />
          </button>
          <button
            className="rounded-md border border-border p-1.5 lg:hidden"
            onClick={() => setMobileOpen(false)}
            aria-label="Close menu"
          >
            <X className="size-4" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-foreground">{user.name || user.email}</p>
            <p className="text-[11px] text-muted-foreground">{roleLabel} · Telemedicine Portal</p>
          </div>
          <span className="shrink-0 rounded-full bg-[#007C7D]/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#007C7D]">
            {roleLabel}
          </span>
        </header>
        <div className="flex-1 overflow-y-auto custom-scrollbar bg-background">{children}</div>
      </main>
    </div>
  );
}
