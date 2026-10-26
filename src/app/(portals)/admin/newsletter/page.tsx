'use client';

import { useEffect, useMemo, useState } from 'react';
import { Mail, Search } from 'lucide-react';

type Subscriber = {
  id: string;
  email: string;
  source: string;
  confirmed: boolean;
  created_at: string;
};

// The marketing list: newsletter_subscribers, written by the ONE
// subscribe writer (src/lib/newsletter.ts) behind the footer band and
// the site forms, read through the admin-gated GET /api/cms/newsletter.
// Before this page the rows landed but no admin surface could open or
// count them — the list existed only as a database table.
export default function NewsletterPage() {
  const [rows, setRows] = useState<Subscriber[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch('/api/cms/newsletter', { cache: 'no-store' });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data = await r.json();
        setRows(Array.isArray(data) ? data : []);
      } catch {
        setError('Could not load the subscriber list right now.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const bySource = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of rows) m.set(s.source || 'site', (m.get(s.source || 'site') ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((s) => s.email.toLowerCase().includes(needle) || (s.source || '').toLowerCase().includes(needle));
  }, [rows, q]);

  return (
    <div className="p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Mail className="h-5 w-5" /> Newsletter subscribers
          </h1>
          <p className="text-sm text-neutral-500">
            The marketing list — every signup from the footer band and the site forms, newest first.
          </p>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search email, source…"
            className="rounded-lg border border-neutral-200 bg-white py-2 pl-9 pr-3 text-sm dark:border-neutral-700 dark:bg-neutral-900"
          />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-neutral-900 px-3 py-1.5 text-xs font-semibold text-white dark:bg-white dark:text-neutral-900">
          {rows.length} total
        </span>
        {bySource.map(([source, n]) => (
          <span key={source} className="rounded-full bg-neutral-100 px-3 py-1.5 text-xs font-semibold text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
            {source} ({n})
          </span>
        ))}
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800">
        <table className="w-full text-sm">
          <thead className="bg-neutral-50 dark:bg-neutral-900/60">
            <tr className="text-left text-xs uppercase tracking-wide text-neutral-500">
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3">Source</th>
              <th className="px-4 py-3">Confirmed</th>
              <th className="px-4 py-3">Subscribed</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={4} className="px-4 py-8 text-center text-neutral-400">Loading…</td></tr>
            ) : error ? (
              <tr><td colSpan={4} className="px-4 py-8 text-center text-neutral-400">{error}</td></tr>
            ) : shown.length === 0 ? (
              <tr><td colSpan={4} className="px-4 py-8 text-center text-neutral-400">No subscribers match.</td></tr>
            ) : (
              shown.map((s) => (
                <tr key={s.id} className="border-t border-neutral-100 dark:border-neutral-800/60">
                  <td className="px-4 py-3 font-medium">{s.email}</td>
                  <td className="px-4 py-3 text-neutral-500">{s.source || 'site'}</td>
                  <td className="px-4 py-3 text-neutral-500">{s.confirmed ? 'Yes' : '—'}</td>
                  <td className="px-4 py-3 text-neutral-500">{new Date(s.created_at).toLocaleString()}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-neutral-400">Showing up to the 500 most recent subscribers.</p>
    </div>
  );
}
