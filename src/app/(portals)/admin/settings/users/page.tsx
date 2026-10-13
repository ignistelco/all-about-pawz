'use client';

/* Admin → Settings → Users: module-level permission management.
 * Owner selects a staff user, drills into modules, sets None / Read / Write / Full
 * per module. Owner toggle on crm_staff bypasses every requireModuleApi check.
 * Grants persist in public.platform_module_permissions (owner's table). */

import { useEffect, useMemo, useState } from 'react';

type ModuleDef = { code: string; label: string; module: string };
type StaffRow = {
  id: string; display_name: string | null; email: string | null;
  role: string | null; is_active: boolean; user_id: string | null; grant_count: number;
};

const LEVELS = [
  { value: 'none', label: 'None' },
  { value: 'read', label: 'Read' },
  { value: 'write', label: 'Write' },
  { value: 'full', label: 'All' },
] as const;

const LEVEL_COLORS: Record<string, string> = {
  none: 'bg-muted text-muted-foreground',
  read: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200',
  write: 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200',
  full: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200',
};

export default function UsersPermissionsPage() {
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [modules, setModules] = useState<ModuleDef[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [perms, setPerms] = useState<Record<string, string>>({});
  const [isOwner, setIsOwner] = useState(false);
  const [loading, setLoading] = useState(true);
  const [editorLoading, setEditorLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [search, setSearch] = useState('');

  // Load roster (modules come back with the first detail fetch; fetch once here too)
  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const r = await fetch('/api/admin/permissions?list=1');
        const j = await r.json();
        if (j.staff) setStaff(j.staff);
        // Prime module list from any staff row detail
        const d = await fetch('/api/admin/permissions?userId=none');
        const dj = await d.json().catch(() => ({}));
        if (dj.modules) setModules(dj.modules);
      } catch { setMsg('Failed to load staff roster.'); }
      setLoading(false);
    })();
  }, []);

  // Load selected user's permissions
  useEffect(() => {
    if (!selectedId) return;
    const row = staff.find((s) => s.id === selectedId);
    const userId = row?.user_id;
    if (!userId) { setPerms({}); setIsOwner(false); return; }
    (async () => {
      setEditorLoading(true);
      try {
        const r = await fetch(`/api/admin/permissions?userId=${encodeURIComponent(userId)}`);
        const j = await r.json();
        if (j.modules) setModules(j.modules);
        setPerms(j.userPermissions || {});
        setIsOwner(!!j.isOwner);
      } catch { setMsg('Failed to load permissions.'); }
      setEditorLoading(false);
    })();
  }, [selectedId, staff]);

  const grouped = useMemo(() => {
    const g: Record<string, ModuleDef[]> = {};
    for (const m of modules) {
      if (!g[m.module]) g[m.module] = [];
      g[m.module].push(m);
    }
    return g;
  }, [modules]);

  const filteredStaff = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return staff;
    return staff.filter((s) =>
      (s.display_name || '').toLowerCase().includes(q) ||
      (s.email || '').toLowerCase().includes(q) ||
      (s.role || '').toLowerCase().includes(q),
    );
  }, [staff, search]);

  const setLevel = (code: string, level: string) =>
    setPerms((p) => ({ ...p, [code]: level }));

  const setAll = (level: string) => {
    const next: Record<string, string> = {};
    for (const m of modules) next[m.code] = level;
    setPerms(next);
  };

  const save = async () => {
    const row = staff.find((s) => s.id === selectedId);
    if (!row?.user_id) { setMsg('This staff record has no linked auth user yet.'); return; }
    setSaving(true); setMsg('');
    try {
      const r = await fetch('/api/admin/permissions', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: row.user_id, permissions: perms, isOwner }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Save failed');
      setMsg('Permissions saved.');
      // Refresh grant counts
      const lr = await fetch('/api/admin/permissions?list=1');
      const lj = await lr.json();
      if (lj.staff) setStaff(lj.staff);
    } catch (e: any) { setMsg(`Save failed: ${e.message}`); }
    setSaving(false);
  };

  const selected = staff.find((s) => s.id === selectedId);

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Users & Permissions</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Select a user, then set None / Read / Write / All per module. Owners bypass all checks.
          </p>
        </div>
      </div>

      {msg && (
        <div className="mb-4 text-sm px-3 py-2 rounded border border-border bg-muted">{msg}</div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Roster */}
        <div className="border border-border rounded-lg overflow-hidden">
          <div className="p-3 border-b border-border">
            <input
              value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Search users…"
              className="w-full border border-border rounded px-3 py-1.5 text-sm bg-background"
            />
          </div>
          <div className="max-h-[70vh] overflow-y-auto">
            {loading && <div className="p-4 text-sm text-muted-foreground">Loading…</div>}
            {!loading && filteredStaff.length === 0 && (
              <div className="p-4 text-sm text-muted-foreground">No users found.</div>
            )}
            {filteredStaff.map((s) => (
              <button
                key={s.id}
                onClick={() => { setSelectedId(s.id); setMsg(''); }}
                className={`w-full text-left px-4 py-3 border-b border-border hover:bg-muted/50 ${selectedId === s.id ? 'bg-muted' : ''}`}
              >
                <div className="flex items-center justify-between">
                  <div className="font-medium text-sm">{s.display_name || s.email || 'Unnamed'}</div>
                  {s.role === 'owner' && (
                    <span className="text-xs px-2 py-0.5 rounded bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200">Owner</span>
                  )}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">{s.email || '—'}</div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  {s.grant_count} grant{s.grant_count === 1 ? '' : 's'} · {s.is_active ? 'Active' : 'Inactive'}
                  {!s.user_id && ' · no login linked'}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Editor */}
        <div className="lg:col-span-2 border border-border rounded-lg p-4">
          {!selected && (
            <div className="text-sm text-muted-foreground py-12 text-center">
              Select a user to manage their module permissions.
            </div>
          )}
          {selected && (
            <>
              <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
                <div>
                  <div className="font-semibold">{selected.display_name || selected.email}</div>
                  <div className="text-xs text-muted-foreground">{selected.email} · role: {selected.role || 'staff'}</div>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox" checked={isOwner}
                    onChange={(e) => setIsOwner(e.target.checked)}
                    className="h-4 w-4"
                  />
                  <span className="font-medium">Owner <span className="text-muted-foreground">(full control, bypasses all checks)</span></span>
                </label>
              </div>

              <div className="flex gap-2 mb-4">
                <button onClick={() => setAll('full')} className="text-xs px-3 py-1.5 border border-border rounded hover:bg-muted">Grant all</button>
                <button onClick={() => setAll('read')} className="text-xs px-3 py-1.5 border border-border rounded hover:bg-muted">Read all</button>
                <button onClick={() => setAll('none')} className="text-xs px-3 py-1.5 border border-border rounded hover:bg-muted">Clear all</button>
              </div>

              {editorLoading && <div className="text-sm text-muted-foreground">Loading permissions…</div>}

              {!editorLoading && Object.entries(grouped).map(([group, mods]) => (
                <div key={group} className="mb-5">
                  <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">{group}</div>
                  <div className="border border-border rounded divide-y divide-border">
                    {mods.map((m) => {
                      const level = perms[m.code] || 'none';
                      return (
                        <div key={m.code} className="flex items-center justify-between px-4 py-2.5">
                          <div>
                            <div className="text-sm font-medium">{m.label}</div>
                            <div className="text-xs text-muted-foreground font-mono">{m.code}</div>
                          </div>
                          <div className="flex gap-1">
                            {LEVELS.map((l) => (
                              <button
                                key={l.value}
                                onClick={() => setLevel(m.code, l.value)}
                                className={`text-xs px-2.5 py-1 rounded-full border ${level === l.value ? LEVEL_COLORS[l.value] + ' border-transparent font-semibold' : 'border-border text-muted-foreground hover:bg-muted'}`}
                              >
                                {l.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}

              <div className="mt-4 flex justify-end">
                <button
                  onClick={save} disabled={saving}
                  className="px-5 py-2 bg-primary text-primary-foreground rounded text-sm font-medium disabled:opacity-50"
                >
                  {saving ? 'Saving…' : 'Save permissions'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
