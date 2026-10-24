'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, KeyRound, Loader2 } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import {
  ModuleTreeRows,
  type TreeModule,
} from '@/components/pawz/employee/ModuleDoors';

// ============================================================================
// My modules — the FULL §7 tree, always (owner doctrine: nav shows the
// full tree; a grant controls whether a module OPENS, never whether it
// shows). Assigned modules render as doors into their scoped surfaces;
// unassigned modules render locked — visible, labelled, not enterable.
// Data: GET /api/employee/modules (modules = granted doors, allModules =
// the whole tree with each module's assignment state).
// ============================================================================

export default function EmployeeModulesPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [allModules, setAllModules] = useState<TreeModule[]>([]);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    fetch(`/api/employee/modules?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { modules: [] }))
      .then((j) => {
        if (alive) {
          if (Array.isArray(j.allModules)) {
            setAllModules(j.allModules);
          } else if (Array.isArray(j.modules)) {
            // Older response shape: only granted modules known.
            setAllModules(
              j.modules.map((m: { code: string; label: string; accessLevel: string }) => ({
                code: m.code, label: m.label, assigned: true, accessLevel: m.accessLevel,
              })),
            );
          }
          setLoading(false);
        }
      })
      .catch((err) => {
        // Straight-line: a failed read throws to the error boundary —
        // never a designed failure state, never a fake empty tree.
        if (alive) setLoadError(err instanceof Error ? err : new Error('Failed to load modules'));
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  if (loadError) throw loadError;

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">My modules</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Every area of the portal. The ones assigned to your role open; the rest stay visible
          and locked until management assigns them.
        </p>
      </div>

      <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
        {loading ? (
          <p className="p-6 text-[13px] text-muted-foreground flex items-center gap-2">
            <Loader2 className="size-4 animate-spin" /> Loading your modules…
          </p>
        ) : allModules.length > 0 ? (
          <ModuleTreeRows allModules={allModules} />
        ) : (
          <p className="p-6 text-[13px] text-muted-foreground">
            No modules are configured for this portal yet.
          </p>
        )}
      </div>

      {/* §7.13 Permission Settings stands for everyone — it is the view OF
          the assignments, so it can't itself be an assignment. */}
      <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
        <Link
          href="/employee/modules/permission-settings"
          className="flex items-center gap-4 px-4 py-3 hover:bg-muted/40 transition-colors"
        >
          <div className="size-9 rounded-lg bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
            <KeyRound className="size-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium text-foreground">Permission Settings</div>
            <div className="text-[12px] text-muted-foreground">
              See every area of your portal and the level you hold in each.
            </div>
          </div>
          <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
        </Link>
      </div>
    </div>
  );
}
