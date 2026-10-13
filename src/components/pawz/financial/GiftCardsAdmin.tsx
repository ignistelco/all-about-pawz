'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  useIssueGiftCard,
  useAddGiftCardValue,
  useDeactivateGiftCard,
  useReactivateGiftCard,
  useExpireGiftCard,
  useCheckGiftCardBalance,
  useRedeemGiftCard,
} from '@/hooks/admin/useActions';

type Card = {
  id: string; card_number: string; initial_value: string; balance: string; status: string; card_format: string;
  recipient_name: string | null; recipient_email: string | null; sender_name: string | null;
  issued_at: string; last_used_at: string | null; design_name: string | null;
};
type Kpi = { total: number; active: number; liability: number; sold: number };
type Design = { id: string; name: string; imageUrl: string; published: boolean };

const money = (n: number | string) => `$${Number(n).toFixed(2)}`;
const btn = 'h-8 px-3 rounded-md border border-border bg-background text-[12px] font-medium hover:bg-accent cursor-pointer disabled:opacity-50';

export function GiftCardsAdmin() {
  const [tab, setTab] = useState<'cards' | 'designs'>('designs');
  const [cards, setCards] = useState<Card[]>([]);
  const [kpi, setKpi] = useState<Kpi>({ total: 0, active: 0, liability: 0, sold: 0 });
  const [designs, setDesigns] = useState<Design[]>([]);
  const [q, setQ] = useState('');
  const [name, setName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const issueGiftCard = useIssueGiftCard();
  const addGiftCardValue = useAddGiftCardValue();
  const deactivateGiftCard = useDeactivateGiftCard();
  const reactivateGiftCard = useReactivateGiftCard();
  const expireGiftCard = useExpireGiftCard();
  const checkGiftCardBalance = useCheckGiftCardBalance();
  const redeemGiftCard = useRedeemGiftCard();
  const [cardBusy, setCardBusy] = useState<string | null>(null);

  const runCardAction = async (cardId: string, label: string, fn: () => Promise<unknown>) => {
    setCardBusy(`${cardId}:${label}`);
    try {
      await fn();
      await load();
    } catch (e: any) {
      setMsg(e?.message || `${label} failed`);
    } finally {
      setCardBusy(null);
    }
  };

  const handleIssueCard = async () => {
    const email = window.prompt('Recipient email:');
    if (!email) return;
    const amountStr = window.prompt('Card value (USD):', '50');
    const cents = Math.round(parseFloat(amountStr || '0') * 100);
    if (!cents || cents <= 0) { setMsg('Enter a valid amount'); return; }
    setBusy(true);
    try {
      await issueGiftCard.mutateAsync({ recipient_email: email, amount_cents: cents } as never);
      setMsg('Gift card issued.');
      await load();
    } catch (e: any) { setMsg(e?.message || 'Issue failed'); } finally { setBusy(false); }
  };

  const load = useCallback(async () => {
    const [c, d] = await Promise.all([
      fetch('/api/admin/gift-cards').then((r) => r.json()).catch(() => null),
      fetch('/api/admin/gift-card-designs').then((r) => r.json()).catch(() => null),
    ]);
    if (c) { setCards(c.cards || []); setKpi(c.kpi); }
    if (d) setDesigns(d.designs || []);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function addDesign(e: React.FormEvent) {
    e.preventDefault();
    if (!file || !name.trim()) return;
    setBusy(true); setMsg('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('path', 'gift-cards');
      const up = await fetch('/api/admin/media', { method: 'POST', body: fd });
      const upj = await up.json();
      if (!up.ok) throw new Error(upj.error || 'Upload failed');
      const res = await fetch('/api/admin/gift-card-designs', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, imageUrl: upj.url }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'Could not save design');
      setName(''); setFile(null);
      (document.getElementById('gc-design-file') as HTMLInputElement | null)?.value && ((document.getElementById('gc-design-file') as HTMLInputElement).value = '');
      setMsg('Design saved as a draft. Publish it to show it on the gift card page.');
      await load();
    } catch (e: any) { setMsg(e.message); } finally { setBusy(false); }
  }

  async function patch(id: string, body: object) {
    await fetch('/api/admin/gift-card-designs', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...body }) });
    await load();
  }
  async function remove(id: string) {
    if (!window.confirm('Delete this design? Cards already sold keep working.')) return;
    await fetch(`/api/admin/gift-card-designs?id=${id}`, { method: 'DELETE' });
    await load();
  }

  const shown = cards.filter((c) => {
    const s = q.trim().toLowerCase();
    return !s || [c.card_number, c.recipient_name, c.recipient_email, c.sender_name].some((v) => (v || '').toLowerCase().includes(s));
  });

  return (
    <div className="w-full p-6 text-foreground">
      <h1 className="text-xl font-semibold">Gift Cards</h1>
      <div className="mt-4 flex gap-2 items-center">
        {(['designs', 'cards'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`${btn} ${tab === t ? 'bg-primary text-primary-foreground' : ''}`}>
            {t === 'designs' ? 'Designs' : 'Issued cards'}
          </button>
        ))}
        {tab === 'cards' && (
          <button onClick={handleIssueCard} disabled={busy} className={`${btn} ml-auto bg-primary text-primary-foreground`}>
            + Issue Gift Card
          </button>
        )}
      </div>

      {tab === 'designs' && (
        <div className="mt-6 space-y-6">
          <form onSubmit={addDesign} className="rounded-xl border border-border bg-card p-4 space-y-3 max-w-xl">
            <h2 className="text-sm font-semibold">Add a design</h2>
            <p className="text-[12px] text-muted-foreground">
              Upload artwork at 1600 × 1009 px (credit-card shape), JPG or WebP under 300 KB. Keep the bottom-left calm: the amount and names print there.
            </p>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Design name, e.g. Spring Paws" className="w-full h-9 rounded-md border border-input bg-background px-3 text-[13px]" />
            <input id="gc-design-file" type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] || null)} className="text-[12px]" />
            <div><button disabled={busy || !file || !name.trim()} className={btn}>{busy ? 'Uploading…' : 'Save design'}</button></div>
            {msg && <p className="text-[12px] text-muted-foreground">{msg}</p>}
          </form>

          {designs.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">No designs yet. Until one is published, buyers see the default card.</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {designs.map((d) => (
                <div key={d.id} className="rounded-xl border border-border bg-card overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={d.imageUrl} alt={d.name} className="aspect-[1.586/1] w-full object-cover" />
                  <div className="p-3 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[13px] font-semibold">{d.name}</p>
                      <p className={`text-[11px] ${d.published ? 'text-success' : 'text-muted-foreground'}`}>{d.published ? 'Published' : 'Draft'}</p>
                    </div>
                    <div className="flex gap-2">
                      <button className={btn} onClick={() => patch(d.id, { published: !d.published })}>{d.published ? 'Unpublish' : 'Publish'}</button>
                      <button className={btn} onClick={() => remove(d.id)}>Delete</button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'cards' && (
        <div className="mt-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Outstanding balance', money(kpi.liability)],
              ['Active cards', String(kpi.active)],
              ['Total sold', money(kpi.sold)],
              ['Cards issued', String(kpi.total)],
            ].map(([l, v]) => (
              <div key={l} className="rounded-xl border border-border bg-card p-4">
                <p className="text-[11px] uppercase text-muted-foreground">{l}</p>
                <p className="mt-1 text-xl font-semibold tabular-nums">{v}</p>
              </div>
            ))}
          </div>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search card number, recipient, sender…" className="mt-4 w-full max-w-sm h-9 rounded-md border border-input bg-background px-3 text-[13px]" />
          <div className="mt-3 overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-[12px]">
              <thead className="text-left text-muted-foreground">
                <tr>{['Card', 'Recipient', 'From', 'Value', 'Balance', 'Status', 'Design', 'Issued', 'Actions'].map((h) => <th key={h} className="p-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {shown.map((c) => {
                  const busyKey = (label: string) => cardBusy === `${c.id}:${label}`;
                  const smallBtn = 'h-7 px-2 rounded-md border border-border bg-background text-[11px] font-medium hover:bg-accent cursor-pointer disabled:opacity-50 whitespace-nowrap';
                  return (
                  <tr key={c.id} className="border-t border-border">
                    <td className="p-3 font-semibold tabular-nums">{c.card_number}</td>
                    <td className="p-3">{c.recipient_name || '—'}<div className="text-[10px] text-muted-foreground">{c.recipient_email}</div></td>
                    <td className="p-3">{c.sender_name || '—'}</td>
                    <td className="p-3 tabular-nums">{money(c.initial_value)}</td>
                    <td className="p-3 tabular-nums">{money(c.balance)}</td>
                    <td className="p-3 capitalize">{c.status.replace('_', ' ')}</td>
                    <td className="p-3">{c.design_name || 'Default'}</td>
                    <td className="p-3 tabular-nums">{new Date(c.issued_at).toLocaleDateString()}</td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-1">
                        <button className={smallBtn} disabled={!!cardBusy}
                          onClick={() => {
                            const amt = window.prompt('Add value (USD):', '25');
                            const cents = Math.round(parseFloat(amt || '0') * 100);
                            if (cents > 0) runCardAction(c.id, 'Add value', () => addGiftCardValue.mutateAsync({ card_id: c.id, amount_cents: cents }));
                          }}>
                          {busyKey('Add value') ? '…' : '+ Value'}
                        </button>
                        <button className={smallBtn} disabled={!!cardBusy}
                          onClick={() => runCardAction(c.id, 'Balance', () => checkGiftCardBalance.mutateAsync({ card_code: c.card_number }).then((r: any) => { setMsg(`Balance: ${money(r?.data?.balance ?? c.balance)}`); }))}>
                          {busyKey('Balance') ? '…' : 'Balance'}
                        </button>
                        {c.status === 'active' ? (
                          <>
                            <button className={smallBtn} disabled={!!cardBusy}
                              onClick={() => window.confirm(`Deactivate card ${c.card_number}?`) && runCardAction(c.id, 'Deactivate', () => deactivateGiftCard.mutateAsync({ card_id: c.id }))}>
                              {busyKey('Deactivate') ? '…' : 'Deactivate'}
                            </button>
                            <button className={smallBtn} disabled={!!cardBusy}
                              onClick={() => window.confirm(`Expire card ${c.card_number}?`) && runCardAction(c.id, 'Expire', () => expireGiftCard.mutateAsync({ card_id: c.id }))}>
                              {busyKey('Expire') ? '…' : 'Expire'}
                            </button>
                          </>
                        ) : (
                          <button className={smallBtn} disabled={!!cardBusy}
                            onClick={() => runCardAction(c.id, 'Reactivate', () => reactivateGiftCard.mutateAsync({ card_id: c.id }))}>
                            {busyKey('Reactivate') ? '…' : 'Reactivate'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
                {shown.length === 0 && <tr><td colSpan={9} className="p-6 text-center text-muted-foreground">No gift cards yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
