'use client';

import { useEffect, useState } from 'react';
import { Search, UserPlus, CalendarClock } from 'lucide-react';

type Lead = {
  id: string;
  contact_name: string;
  email: string;
  phone: string | null;
  lead_source: string;
  lead_type: string | null;
  status: string;
  notes: string | null;
  next_follow_up_at: string | null;
  created_at: string;
};

const STATUSES = ['all', 'new', 'contacted', 'qualified', 'converted', 'closed'] as const;

const SOURCE_LABELS: Record<string, string> = {
  partner_grooming: 'Grooming Partner',
  partner_vet: 'Vet Partner',
  partner_pharmacy: 'Pharmacy Partner',
  partner_seller: 'Seller Partner',
};

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    new: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300',
    contacted: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
    qualified: 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300',
    converted: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
    closed: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${styles[status] || styles.closed}`}>
      {status.replace('_', ' ')}
    </span>
  );
}

export default function LeadsPage() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('all');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [selected, setSelected] = useState<Lead | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (status !== 'all') params.set('status', status);
      if (q) params.set('q', q);
      const r = await fetch(`/api/admin/leads?${params}`);
      const j = await r.json();
      setLeads(j.leads || []);
      setMissing(!!j.missing);
      const c: Record<string, number> = { all: 0 };
      (j.counts || []).forEach((x: { status: string; n: string }) => {
        c[x.status] = parseInt(x.n, 10);
        c.all += parseInt(x.n, 10);
      });
      setCounts(c);
    } catch {
      setLeads([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const save = async (patch: Partial<Lead>) => {
    if (!selected) return;
    setSaving(true);
    try {
      await fetch('/api/admin/leads', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: selected.id, ...patch }),
      });
      setSelected(null);
      load();
    } finally {
      setSaving(false);
    }
  };

  if (missing) {
    return (
      <div className="p-8">
        <h1 className="text-xl font-bold">Leads</h1>
        <p className="mt-2 text-sm text-zinc-500">
          The <code>crm_leads</code> table has not been created yet. Run the SQL from the 2.4 gaps package in the Supabase SQL Editor.
        </p>
      </div>
    );
  }

  return (
    <div className="p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <UserPlus className="h-5 w-5" /> Leads
          </h1>
          <p className="text-sm text-zinc-500">Partner applications and inbound leads with follow-up workflow.</p>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="Search name, email…"
            className="rounded-lg border border-zinc-200 bg-white py-2 pl-9 pr-3 text-sm dark:border-zinc-700 dark:bg-zinc-900"
          />
        </div>
      </div>

      <div className="mt-4 flex gap-2">
        {STATUSES.map((s) => (
          <button
            key={s}
            onClick={() => setStatus(s)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold capitalize ${
              status === s
                ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900'
                : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300'
            }`}
          >
            {s.replace('_', ' ')} ({counts[s] ?? 0})
          </button>
        ))}
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 dark:bg-zinc-900/60">
            <tr className="text-left text-xs uppercase tracking-wide text-zinc-500">
              <th className="px-4 py-3">Contact</th>
              <th className="px-4 py-3">Source</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Follow-up</th>
              <th className="px-4 py-3">Created</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-zinc-400">Loading…</td></tr>
            ) : leads.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-zinc-400">No leads yet. Partner applications will appear here automatically.</td></tr>
            ) : (
              leads.map((l) => (
                <tr
                  key={l.id}
                  onClick={() => setSelected(l)}
                  className="cursor-pointer border-t border-zinc-100 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900/40"
                >
                  <td className="px-4 py-3">
                    <div className="font-medium">{l.contact_name}</div>
                    <div className="text-xs text-zinc-500">{l.email}{l.phone ? ` · ${l.phone}` : ''}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">{SOURCE_LABELS[l.lead_source] || l.lead_source}</td>
                  <td className="px-4 py-3"><StatusBadge status={l.status} /></td>
                  <td className="px-4 py-3 text-xs text-zinc-500">
                    {l.next_follow_up_at ? (
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="h-3.5 w-3.5" />
                        {new Date(l.next_follow_up_at).toLocaleDateString()}
                      </span>
                    ) : '—'}
                  </td>
                  <td className="px-4 py-3 text-xs text-zinc-500">{new Date(l.created_at).toLocaleDateString()}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setSelected(null)}>
          <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl dark:bg-zinc-900" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold">{selected.contact_name}</h2>
            <p className="text-sm text-zinc-500">{selected.email}{selected.phone ? ` · ${selected.phone}` : ''}</p>
            {selected.notes && <p className="mt-3 rounded-lg bg-zinc-50 p-3 text-sm dark:bg-zinc-800">{selected.notes}</p>}

            <div className="mt-4">
              <label className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Status</label>
              <div className="mt-1 flex flex-wrap gap-2">
                {STATUSES.filter((s) => s !== 'all').map((s) => (
                  <button
                    key={s}
                    onClick={() => save({ status: s })}
                    disabled={saving}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold capitalize ${
                      selected.status === s
                        ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900'
                        : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300'
                    }`}
                  >
                    {s.replace('_', ' ')}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4">
              <label className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Next follow-up</label>
              <input
                type="date"
                defaultValue={selected.next_follow_up_at ? selected.next_follow_up_at.slice(0, 10) : ''}
                onChange={(e) => e.target.value && save({ next_follow_up_at: e.target.value })}
                className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-800"
              />
            </div>

            <button
              onClick={() => setSelected(null)}
              className="mt-6 w-full rounded-lg bg-zinc-100 py-2 text-sm font-semibold dark:bg-zinc-800"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
