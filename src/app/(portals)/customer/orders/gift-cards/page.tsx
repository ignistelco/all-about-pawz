'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Gift } from 'lucide-react';
import { PortalEmptyState } from '@/components/pawz/PortalEmptyState';

type Card = {
  id: string; cardNumber: string; initialValue: number; balance: number; status: string; issuedAt: string;
  recipientName: string | null; senderName: string | null; message: string | null; received: boolean; designUrl: string | null;
};

export default function MyGiftCardsPage() {
  const [cards, setCards] = useState<Card[] | null>(null);

  useEffect(() => {
    fetch('/api/customer/gift-cards')
      .then((r) => r.json())
      .then((d) => setCards(d.cards || []))
      .catch(() => setCards([]));
  }, []);

  if (cards === null) return <div className="p-10 text-sm text-ink-soft">Loading…</div>;
  if (cards.length === 0) {
    return (
      <PortalEmptyState
        icon={Gift}
        title="Gift Cards"
        description="Gift cards you receive or buy appear here, matched to the email on your account."
        cta={{ label: 'Buy a Gift Card', href: '/gift-cards' }}
      />
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 lg:px-10">
      <div className="flex items-center justify-between">
        <h1 className="text-[26px] font-semibold text-ink" style={{ fontFamily: 'var(--font-display)' }}>Gift Cards</h1>
        <Link href="/gift-cards" className="text-sm font-semibold text-gold-deep hover:underline">Buy a gift card</Link>
      </div>
      <div className="mt-6 grid gap-5 sm:grid-cols-2">
        {cards.map((c) => (
          <div key={c.id} className="overflow-hidden rounded-xl border border-ink/10 bg-white">
            <div
              className="relative aspect-[1.586/1] bg-gradient-to-br from-gold-deep to-ink bg-cover bg-center p-5 text-cream"
              style={c.designUrl ? { backgroundImage: `url(${c.designUrl})` } : undefined}
            >
              <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/55 to-transparent" />
              <p className="relative text-xs font-bold uppercase tracking-[0.25em]">All About Pawz</p>
              <p className="absolute bottom-12 left-5 font-display text-4xl">${c.balance.toFixed(2)}</p>
              <p className="absolute bottom-5 left-5 text-xs tracking-widest">{c.cardNumber}</p>
            </div>
            <div className="p-4 text-[13px] text-ink-soft">
              <p>
                {c.received ? `From ${c.senderName || 'a friend'}` : `For ${c.recipientName || 'a friend'}`} · ${c.initialValue.toFixed(2)} originally · <span className="capitalize">{c.status.replace('_', ' ')}</span>
              </p>
              {c.message && <p className="mt-2 italic">“{c.message}”</p>}
              {c.received && <p className="mt-2 text-xs">Show this number at checkout in store.</p>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
