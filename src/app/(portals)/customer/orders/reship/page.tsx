'use client';

// Reship — My Orders tree (spec §7.3).
// The reship program: if an order that reached you was lost, damaged,
// or wrong, request a no-charge replacement here. The request creates
// a real replacement order (POST /api/customer/orders/reship → a
// commerce_orders row with flow_type 'reship') that fulfillment picks
// up like any other order, and its progress shows below and in Order
// History. One reship per original order.

import { useCallback, useEffect, useState } from 'react';
import { PackageCheck, Repeat, Send } from 'lucide-react';
import { PortalEmptyState } from '@/components/pawz/PortalEmptyState';

interface Item { productId: string; name: string; quantity: number }
interface Eligible {
  id: string; placedAt: string; total: string; fulfillmentStatus: string | null;
  trackingNumber: string | null; carrier: string | null; items: Item[];
}
interface Request {
  id: string; placedAt: string; status: string; fulfillmentStatus: string | null;
  reshipOf: string | null; reason: string | null; items: Item[];
}

export default function ReshipPage() {
  const [eligible, setEligible] = useState<Eligible[]>([]);
  const [requests, setRequests] = useState<Request[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<Record<string, Set<string>>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/customer/orders/reship');
      const d = await r.json().catch(() => ({}));
      setEligible(Array.isArray(d.eligible) ? d.eligible : []);
      setRequests(Array.isArray(d.requests) ? d.requests : []);
    } catch {
      setEligible([]);
      setRequests([]);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const submit = async (order: Eligible) => {
    const reason = (reasons[order.id] || '').trim();
    if (!reason) {
      setError('Tell us what happened (lost, damaged, or wrong item) so the replacement is packed right.');
      return;
    }
    const chosen = picked[order.id];
    setBusyId(order.id);
    setError(null);
    try {
      const r = await fetch('/api/customer/orders/reship', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: order.id,
          reason,
          ...(chosen && chosen.size > 0 && chosen.size < order.items.length
            ? { productIds: [...chosen] }
            : {}),
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'The reship could not be requested.');
      setNotice('Reship requested — your replacement is being prepared. Its progress shows below and in Order History.');
      await load();
    } catch (e: any) {
      setError(e?.message || 'The reship could not be requested.');
    } finally {
      setBusyId(null);
    }
  };

  if (!loaded) {
    return <p className="p-6 text-[13px] text-muted-foreground">Loading reship…</p>;
  }

  if (eligible.length === 0 && requests.length === 0) {
    return (
      <PortalEmptyState
        icon={Repeat}
        title="No Reship Orders Yet!"
        description="Nothing here yet. Once an order has shipped to you, it becomes eligible for a no-charge replacement if it arrives lost, damaged, or wrong — you'll be able to request it from this page."
        cta={{ label: 'View Order History', href: '/customer/orders' }}
      />
    );
  }

  return (
    <div className="p-6 space-y-8">
      <div>
        <h1 className="text-[20px] font-bold flex items-center gap-2">
          <Repeat className="size-5" /> Reship
        </h1>
        <p className="text-[13px] text-muted-foreground mt-0.5">
          A lost, damaged, or wrong delivery gets a no-charge replacement. One reship per order.
        </p>
      </div>

      {error && <p className="text-[13px] font-medium text-destructive">{error}</p>}
      {notice && <p className="text-[13px] font-medium text-emerald-700">{notice}</p>}

      {eligible.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-[14px] font-bold">Request a reship</h2>
          {eligible.map((o) => {
            const chosen = picked[o.id] || new Set(o.items.map((i) => i.productId));
            return (
              <div key={o.id} className="border border-border rounded-2xl bg-card p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[13px] font-semibold">
                    Order from {new Date(o.placedAt).toLocaleDateString()} · {o.total}
                  </p>
                  <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                    {o.fulfillmentStatus || 'shipped'}
                    {o.trackingNumber ? ` · ${o.carrier || ''} ${o.trackingNumber}` : ''}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {o.items.map((i) => (
                    <label key={i.productId} className="flex items-center gap-2 text-[13px]">
                      <input
                        type="checkbox"
                        checked={chosen.has(i.productId)}
                        onChange={(e) => {
                          const next = new Set(chosen);
                          if (e.target.checked) next.add(i.productId); else next.delete(i.productId);
                          setPicked((p) => ({ ...p, [o.id]: next }));
                        }}
                        className="size-4"
                      />
                      <span>{i.name} × {i.quantity}</span>
                    </label>
                  ))}
                </div>
                <textarea
                  value={reasons[o.id] || ''}
                  onChange={(e) => setReasons((p) => ({ ...p, [o.id]: e.target.value }))}
                  placeholder="What happened? (arrived damaged, never arrived, wrong item…)"
                  rows={2}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-[13px]"
                />
                <button
                  type="button"
                  disabled={busyId === o.id || chosen.size === 0}
                  onClick={() => void submit(o)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-card px-4 text-[12px] font-bold uppercase tracking-wide text-brand-teal transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Send className="size-3.5" /> {busyId === o.id ? 'Requesting…' : 'Request reship'}
                </button>
              </div>
            );
          })}
        </section>
      )}

      {requests.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-[14px] font-bold flex items-center gap-2">
            <PackageCheck className="size-4" /> My reship requests
          </h2>
          {requests.map((r) => (
            <div key={r.id} className="border border-border rounded-2xl bg-card p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[13px] font-semibold">
                  Replacement · requested {new Date(r.placedAt).toLocaleDateString()}
                </p>
                <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  {r.fulfillmentStatus || r.status}
                </span>
              </div>
              <p className="mt-1 text-[12px] text-muted-foreground">
                {r.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}
                {r.reason ? ` — “${r.reason}”` : ''}
              </p>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
