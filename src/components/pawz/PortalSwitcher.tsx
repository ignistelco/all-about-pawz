'use client';

import React, { useEffect, useState } from 'react';
import {
  Check,
  LayoutGrid,
  Megaphone,
  Pill,
  Scissors,
  ShieldCheck,
  Stethoscope,
  Users,
} from 'lucide-react';
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { loadSessionBootstrap } from '@/lib/session-bootstrap';

// ============================================================================
// PortalSwitcher (X1) — the account menu's portal switcher.
//
// ONE identity, many portals: the signed session's grant set
// (public.identity_grants, exposed by GET /api/auth/portal-session) decides
// what renders here. ONLY held grants appear as switch targets — an unheld
// portal never renders as a door (house grant doctrine). Clicking a target
// POSTs /api/auth/switch, which re-primaries the signed session server-side
// and returns the portal's destination; this component never decides access,
// it only offers what the identity already holds.
//
// Rendered inside the shared Header's user dropdown, so every portal shell
// (admin / customer / employee / seller / telemed) carries the same
// switcher. Renders nothing when the identity holds a single portal, when
// signed out, or when the session read fails — no mock doors, ever.
// ============================================================================

type HeldGrant = { scope: string; role: string };

const SCOPE_META: Record<string, { label: string; icon: React.ElementType }> = {
  admin: { label: 'Admin', icon: ShieldCheck },
  employee: { label: 'Employee Portal', icon: Scissors },
  customer: { label: 'Customer Portal', icon: Users },
  seller: { label: 'Seller Center', icon: LayoutGrid },
  vet: { label: 'Vet Portal', icon: Stethoscope },
  pharmacy: { label: 'Pharmacy Portal', icon: Pill },
  ads: { label: 'Ad Center', icon: Megaphone },
};

// Mirrors autoDestination in lib/pawz-auth — used ONLY if a switch response
// ever arrives without its redirectTo (the route returns one today).
const FALLBACK_DESTINATION: Record<string, string> = {
  admin: '/admin/dashboard',
  employee: '/employee/dashboard',
  customer: '/customer/dashboard',
  seller: '/seller/dashboard',
  vet: '/vet/dashboard',
  pharmacy: '/vet/dashboard',
  ads: '/ads',
};

export function PortalSwitcher() {
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [activeScope, setActiveScope] = useState<string | null>(null);
  const [grants, setGrants] = useState<HeldGrant[]>([]);
  const [switching, setSwitching] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        // Slice 2: grants come from the page's shared bootstrap call
        // (one per pageview); parsing is unchanged because bootstrap's
        // user IS the portal-session user.
        const data = await loadSessionBootstrap();
        if (!alive) return;
        const user = (data as { user?: { scope?: string; grants?: HeldGrant[] } | null })?.user;
        if (!user) {
          setFailed(true);
          return;
        }
        // portal-session returns one {scope, role} per held grant; a scope
        // can repeat across tenants — the switch acts on scope, so dedupe.
        const seen = new Set<string>();
        const held: HeldGrant[] = [];
        for (const g of (user.grants ?? []) as HeldGrant[]) {
          if (g?.scope && !seen.has(g.scope)) {
            seen.add(g.scope);
            held.push({ scope: g.scope, role: g.role || '' });
          }
        }
        setActiveScope(user.scope || null);
        setGrants(held);
      } catch {
        if (alive) setFailed(true);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const doSwitch = async (scope: string) => {
    setError(null);
    setSwitching(scope);
    try {
      const res = await fetch('/api/auth/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'That switch was refused.');
      }
      window.location.href = data.redirectTo || FALLBACK_DESTINATION[scope] || '/';
    } catch (e: any) {
      setError(e?.message || 'That switch was refused.');
      setSwitching(null);
    }
  };

  if (loading) {
    return (
      <>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground px-2 py-1.5">
          Switch Portal
        </DropdownMenuLabel>
        <DropdownMenuItem disabled className="text-[13px] text-muted-foreground">
          Loading portals…
        </DropdownMenuItem>
      </>
    );
  }

  // Signed out, unreadable session, or a single-portal identity: no
  // switcher. The one held portal is where the user already is.
  if (failed || grants.length < 2) return null;

  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuLabel className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground px-2 py-1.5">
        Switch Portal
      </DropdownMenuLabel>
      {grants.map((g) => {
        const meta = SCOPE_META[g.scope] ?? { label: g.scope, icon: Users };
        const Icon = meta.icon;
        const isActive = g.scope === activeScope;
        if (isActive) {
          return (
            <DropdownMenuItem
              key={g.scope}
              disabled
              className="text-[13px] text-muted-foreground"
            >
              <Icon className="size-4" />
              <span className="flex-1">{meta.label}</span>
              <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider">
                <Check className="size-3" /> Current
              </span>
            </DropdownMenuItem>
          );
        }
        return (
          <DropdownMenuItem
            key={g.scope}
            onSelect={(e) => {
              // Keep the menu open while the switch is in flight (and if it
              // is refused, so the refusal can be read).
              e.preventDefault();
              if (!switching) void doSwitch(g.scope);
            }}
            className="cursor-pointer text-[13px]"
          >
            <Icon className="size-4" />
            <span className="flex-1">
              {switching === g.scope ? `Switching to ${meta.label}…` : meta.label}
            </span>
            {g.role && (
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground/70">
                {g.role}
              </span>
            )}
          </DropdownMenuItem>
        );
      })}
      {error && (
        <DropdownMenuItem
          disabled
          className="text-[12px] text-destructive whitespace-normal"
        >
          {error}
        </DropdownMenuItem>
      )}
    </>
  );
}
