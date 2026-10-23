'use client';

// Customer-facing display for a register (§3.8).
//
// A second screen (tablet/monitor) opened from the register's Display
// button at /admin/pos/display?register=<registerId>. It renders ONLY
// what the customer should see — the ticket as it is built, the total,
// and the thank-you state after a sale — fed live by the register page
// over a BroadcastChannel named 'pos-display'. It holds no data of its
// own and makes no API calls: if the register window closes, the
// display simply keeps its last frame with the waiting message.

import { useEffect, useState } from 'react';
import { CheckCircle2, ShoppingBag } from 'lucide-react';

type Line = { description: string; quantity: number; lineTotal: number };
type Frame =
  | { type: 'cart'; lines: Line[]; total: number; registerName?: string }
  | { type: 'complete'; saleNumber: string; total: number; changeDue: number };

export default function PosDisplayPage() {
  const [frame, setFrame] = useState<Frame | null>(null);
  const [registerId, setRegisterId] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setRegisterId(params.get('register'));
  }, []);

  useEffect(() => {
    if (!registerId || !('BroadcastChannel' in window)) return;
    const ch = new BroadcastChannel('pos-display');
    const onMsg = (e: MessageEvent) => {
      const data = e.data;
      if (!data || data.registerId !== registerId) return;
      if (data.type === 'cart') {
        setFrame({ type: 'cart', lines: data.lines || [], total: Number(data.total) || 0, registerName: data.registerName });
      } else if (data.type === 'complete') {
        setFrame({ type: 'complete', saleNumber: data.saleNumber, total: Number(data.total) || 0, changeDue: Number(data.changeDue) || 0 });
      }
    };
    ch.addEventListener('message', onMsg);
    return () => { ch.removeEventListener('message', onMsg); ch.close(); };
  }, [registerId]);

  // After a completed sale, hold the thank-you frame briefly, then fall
  // back to the waiting screen until the next ticket starts.
  useEffect(() => {
    if (frame?.type !== 'complete') return;
    const t = setTimeout(() => setFrame(null), 25000);
    return () => clearTimeout(t);
  }, [frame]);

  return (
    <div className="min-h-screen bg-[#171916] text-white flex flex-col">
      <header className="px-8 pt-8 pb-4 flex items-center gap-3">
        <ShoppingBag className="size-8 text-[#f05a24]" />
        <div>
          <h1 className="text-2xl font-bold tracking-tight">All About Pawz</h1>
          <p className="text-[13px] text-white/60">{frame?.type === 'cart' && frame.registerName ? frame.registerName : 'Welcome'}</p>
        </div>
      </header>

      <main className="flex-1 px-8 pb-8 flex flex-col">
        {frame?.type === 'complete' ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center gap-3">
            <CheckCircle2 className="size-16 text-emerald-400" />
            <p className="text-3xl font-bold">Thank you!</p>
            <p className="text-white/70 text-lg">Sale {frame.saleNumber} — ${frame.total.toFixed(2)}</p>
            {frame.changeDue > 0 && <p className="text-emerald-300 text-xl font-semibold">Your change: ${frame.changeDue.toFixed(2)}</p>}
          </div>
        ) : frame?.type === 'cart' && frame.lines.length > 0 ? (
          <>
            <div className="flex-1 space-y-3 overflow-hidden">
              {frame.lines.map((l, i) => (
                <div key={i} className="flex items-baseline justify-between gap-4 text-xl">
                  <span className="truncate">{l.description} <span className="text-white/50 text-base">× {l.quantity}</span></span>
                  <span className="font-semibold">${l.lineTotal.toFixed(2)}</span>
                </div>
              ))}
            </div>
            <div className="border-t border-white/20 mt-6 pt-4 flex items-baseline justify-between">
              <span className="text-lg text-white/70 uppercase tracking-wider">Total</span>
              <span className="text-4xl font-bold">${frame.total.toFixed(2)}</span>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center gap-2">
            <p className="text-3xl font-semibold">Welcome to All About Pawz</p>
            <p className="text-white/60 text-lg">Your ticket will appear here as items are added.</p>
          </div>
        )}
      </main>
    </div>
  );
}
