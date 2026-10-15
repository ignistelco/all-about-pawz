'use client';

import { useCallback, useEffect, useState } from 'react';
import { Megaphone, RefreshCw, Info } from 'lucide-react';

type Customer = { id: string; name: string; email: string | null };
type Broadcast = { title: string; body: string | null; link: string | null; createdAt: string; recipients: number; readCount: number };

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function CustomerBroadcastPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [population, setPopulation] = useState(0);
  const [broadcasts, setBroadcasts] = useState<Broadcast[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [link, setLink] = useState('');
  const [audience, setAudience] = useState<'all' | 'selected'>('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch('/api/admin/notifications/customer-broadcast');
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Load failed');
      setCustomers(d.customers || []);
      setPopulation(d.population || 0);
      setBroadcasts(d.broadcasts || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const send = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await fetch('/api/admin/notifications/customer-broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          body: bodyText,
          link,
          audience,
          customerIds: audience === 'selected' ? [...selected] : undefined,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Send failed');
      setNotice(`Broadcast recorded for ${d.sent} customer${d.sent === 1 ? '' : 's'}.`);
      setTitle('');
      setBodyText('');
      setLink('');
      setSelected(new Set());
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-1">
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <Megaphone className="w-5 h-5" /> Broadcast to Customers
        </h1>
        <button onClick={load} className="inline-flex items-center gap-1.5 text-sm border rounded px-2.5 py-1.5 hover:bg-muted">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>
      <p className="text-sm text-muted-foreground mb-4">
        K3 · Notifications — one in-app notification per customer in <code>customer_notifications</code>, read by the
        customer in their portal. Population for this tenant: <strong>{population}</strong> shop customers.
      </p>

      <div className="flex items-start gap-2 text-sm border rounded p-3 mb-5 bg-muted/40">
        <Info className="w-4 h-4 mt-0.5 shrink-0" />
        <span>
          Population = the tenant&apos;s shop customers, including — under the platform tenant — legacy customer
          records that carry no tenant stamp (the platform&apos;s notification writer treats them as this
          tenant&apos;s). A broadcast writes the in-app store only; there is no broadcast email.
        </span>
      </div>

      {error && <div className="border border-red-300 bg-red-50 text-red-800 rounded p-3 mb-4 text-sm">{error}</div>}
      {notice && <div className="border rounded p-3 mb-4 text-sm bg-muted/40">{notice}</div>}

      <div className="border rounded p-4 mb-6">
        <div className="grid gap-3">
          <label className="block">
            <span className="text-xs uppercase text-muted-foreground">Title (required)</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full border rounded px-2 py-1.5" maxLength={200} />
          </label>
          <label className="block">
            <span className="text-xs uppercase text-muted-foreground">Body</span>
            <textarea value={bodyText} onChange={(e) => setBodyText(e.target.value)} rows={3} className="w-full border rounded px-2 py-1.5" maxLength={2000} />
          </label>
          <label className="block">
            <span className="text-xs uppercase text-muted-foreground">Link (internal path, optional)</span>
            <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="/customer/…" className="w-full border rounded px-2 py-1.5" maxLength={500} />
          </label>
          <div className="flex gap-1.5">
            {(['all', 'selected'] as const).map((a) => (
              <button
                key={a}
                onClick={() => setAudience(a)}
                className={`px-3 py-1.5 rounded border text-sm capitalize ${audience === a ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
              >
                {a === 'all' ? `All customers (${population})` : `Selected (${selected.size})`}
              </button>
            ))}
          </div>
          {audience === 'selected' && (
            <div className="border rounded divide-y max-h-56 overflow-y-auto">
              {customers.length === 0 ? (
                <p className="p-3 text-sm text-muted-foreground">No customers in this tenant.</p>
              ) : (
                customers.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 p-2.5 text-sm cursor-pointer hover:bg-muted/50">
                    <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
                    <span>{c.name}</span>
                    {c.email && <span className="text-muted-foreground text-xs">{c.email}</span>}
                  </label>
                ))
              )}
            </div>
          )}
          <button
            disabled={busy || !title.trim() || (audience === 'selected' && selected.size === 0)}
            onClick={send}
            className="px-3 py-1.5 rounded bg-primary text-primary-foreground text-sm disabled:opacity-50 w-fit"
          >
            Send broadcast
          </button>
        </div>
      </div>

      <h2 className="font-semibold mb-2">Recent broadcasts</h2>
      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : broadcasts.length === 0 ? (
        <p className="text-sm text-muted-foreground border rounded p-4">No customer broadcasts have been sent for this tenant.</p>
      ) : (
        <table className="w-full text-sm border rounded">
          <thead>
            <tr className="border-b bg-muted/40 text-left">
              <th className="p-2.5">When</th>
              <th className="p-2.5">Title</th>
              <th className="p-2.5">Recipients</th>
              <th className="p-2.5">Read</th>
            </tr>
          </thead>
          <tbody>
            {broadcasts.map((b, i) => (
              <tr key={i} className="border-b last:border-0">
                <td className="p-2.5">{when(b.createdAt)}</td>
                <td className="p-2.5">{b.title}</td>
                <td className="p-2.5">{b.recipients}</td>
                <td className="p-2.5">{b.readCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
