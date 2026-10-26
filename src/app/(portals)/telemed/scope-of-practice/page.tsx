'use client';

import { useEffect, useMemo, useState } from 'react';
import { Scale, Search } from 'lucide-react';

// ============================================================================
// Scope of practice (§1.5) — the per-state practice rules, read straight
// off GET /api/telemed/state-rules (clinical.state_vcpr_rules, all 51
// rows). This is the same substrate the §19 booking gate enforces: a
// state's virtual-VCPR rule decides whether a new telemedicine consult
// can start at all. Read-only here — the rules are platform data,
// maintained with legal review (the Legal reviewed column is part of
// the record), never edited from this surface.
// ============================================================================

interface StateRule {
  state_code: string;
  state_name: string;
  virtual_vcpr_allowed: boolean;
  requires_synchronous_video: boolean;
  max_non_antimicrobial_days: number | null;
  max_antimicrobial_days: number | null;
  max_flea_tick_days: number | null;
  allows_controlled_substances: boolean;
  allows_compounding: boolean;
  allows_extra_label_use: boolean;
  notes: string | null;
  legal_reviewed: boolean;
  legal_reviewed_at: string | null;
}

function YesNo({ value, yes = 'Yes', no = 'No' }: { value: boolean; yes?: string; no?: string }) {
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
        value ? 'bg-emerald-100 text-emerald-800' : 'bg-neutral-100 text-neutral-600'
      }`}
    >
      {value ? yes : no}
    </span>
  );
}

export default function ScopeOfPracticePage() {
  const [rules, setRules] = useState<StateRule[]>([]);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/telemed/state-rules', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('load'))))
      .then((d) => {
        setRules((d.rules || []) as StateRule[]);
        setTotal(d.total || 0);
      })
      .catch(() => setError('The state practice rules could not be loaded.'));
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rules;
    return rules.filter(
      (r) => r.state_name.toLowerCase().includes(q) || r.state_code.toLowerCase() === q,
    );
  }, [rules, query]);

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
          <Scale className="size-6" /> Scope of Practice
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          What each state allows in telemedicine practice — virtual VCPR, synchronous video, prescribing
          limits. These are the same rules the booking gate enforces for pet owners.
        </p>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <label className="relative block">
          <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search states…"
            className="rounded-lg border bg-background pl-9 pr-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </label>
        <span className="text-sm text-muted-foreground">
          Showing {shown.length} of {total} states
        </span>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="rounded-lg border bg-card overflow-x-auto">
        <table className="w-full text-sm min-w-[960px]">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground border-b bg-muted/40">
              <th className="py-2.5 px-4 font-medium">State</th>
              <th className="py-2.5 px-3 font-medium">Virtual VCPR</th>
              <th className="py-2.5 px-3 font-medium">Sync video req.</th>
              <th className="py-2.5 px-3 font-medium">Controlled subst.</th>
              <th className="py-2.5 px-3 font-medium">Compounding</th>
              <th className="py-2.5 px-3 font-medium">Extra-label</th>
              <th className="py-2.5 px-3 font-medium">Day caps (general / antimicrobial / flea-tick)</th>
              <th className="py-2.5 px-3 font-medium">Legal reviewed</th>
              <th className="py-2.5 px-4 font-medium">Notes</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.state_code} className="border-b last:border-0 align-top">
                <td className="py-2.5 px-4 font-medium text-foreground whitespace-nowrap">
                  {r.state_name} <span className="text-muted-foreground">({r.state_code})</span>
                </td>
                <td className="py-2.5 px-3">
                  <YesNo value={r.virtual_vcpr_allowed} yes="Allowed" no="Barred" />
                </td>
                <td className="py-2.5 px-3">
                  <YesNo value={r.requires_synchronous_video} />
                </td>
                <td className="py-2.5 px-3">
                  <YesNo value={r.allows_controlled_substances} yes="Allowed" no="Barred" />
                </td>
                <td className="py-2.5 px-3">
                  <YesNo value={r.allows_compounding} yes="Allowed" no="Barred" />
                </td>
                <td className="py-2.5 px-3">
                  <YesNo value={r.allows_extra_label_use} yes="Allowed" no="Barred" />
                </td>
                <td className="py-2.5 px-3 text-muted-foreground whitespace-nowrap">
                  {r.max_non_antimicrobial_days ?? '—'} / {r.max_antimicrobial_days ?? '—'} /{' '}
                  {r.max_flea_tick_days ?? '—'}
                </td>
                <td className="py-2.5 px-3">
                  <YesNo value={r.legal_reviewed} />
                </td>
                <td className="py-2.5 px-4 text-muted-foreground">{r.notes || '—'}</td>
              </tr>
            ))}
            {shown.length === 0 && !error && (
              <tr>
                <td colSpan={9} className="py-6 px-4 text-center text-muted-foreground">
                  {rules.length === 0 ? 'Loading the state rules…' : 'No states match your search.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
