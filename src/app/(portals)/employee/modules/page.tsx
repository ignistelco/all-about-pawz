'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import {
  ModuleDoorRows,
  moduleDoors,
  type AssignedModule,
} from '@/components/pawz/employee/ModuleDoors';

// ============================================================================
// My modules — the areas assigned to this person's role, as ordinary
// pages in their own portal. Only modules with a real scoped surface get
// a door; an assigned module whose surface hasn't been built yet stays
// absent (no door to nothing), and a person with no assignments sees the
// plain native-only state. Data: GET /api/employee/modules (the grant
// store's own resolution — unchanged).
// ============================================================================

export default function EmployeeModulesPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [modules, setModules] = useState<AssignedModule[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    fetch(`/api/employee/modules?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { modules: [] }))
      .then((j) => {
        if (alive) {
          setModules(Array.isArray(j.modules) ? j.modules : []);
          setLoading(false);
        }
      })
      .catch(() => {
        if (alive) {
          setModules([]);
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  const doors = moduleDoors(modules);

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">My modules</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          The areas assigned to your role, as regular pages in your portal.
        </p>
      </div>

      <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
        {loading ? (
          <p className="p-6 text-[13px] text-muted-foreground flex items-center gap-2">
            <Loader2 className="size-4 animate-spin" /> Loading your modules…
          </p>
        ) : doors.length > 0 ? (
          <ModuleDoorRows modules={modules} />
        ) : modules.length > 0 ? (
          <p className="p-6 text-[13px] text-muted-foreground">
            The areas assigned to you don’t have pages in the portal yet — they’ll appear here as
            regular pages as they’re added.
          </p>
        ) : (
          <p className="p-6 text-[13px] text-muted-foreground">
            No areas beyond your station tools are assigned to you right now. Anything management
            assigns to you — customers, invoices, inventory — appears here as a regular page.
          </p>
        )}
      </div>
    </div>
  );
}
