'use client';

// Payment Methods — My Profile tree (SA-148). Cards live in Stripe and
// are managed through GET/DELETE/POST /api/customer/payment-methods —
// the portal never sees or stores a card number. Cards appear here
// after a payment where you chose to save the card.
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CreditCard, Loader2, Star, Trash2 } from 'lucide-react';
import { PortalEmptyState } from '@/components/pawz/PortalEmptyState';

interface Card {
  id: string;
  brand: string;
  last4: string;
  expMonth: number | null;
  expYear: number | null;
  isDefault: boolean;
}

export default function PaymentMethodsPage() {
  const [loading, setLoading] = useState(true);
  const [cards, setCards] = useState<Card[]>([]);
  const [state, setState] = useState<string>('ok');
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/customer/payment-methods', { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (res.status === 503) {
        setState('not_configured');
        setCards([]);
        return;
      }
      if (!res.ok) throw new Error(j.error || 'Could not load your cards');
      setCards(Array.isArray(j.cards) ? j.cards : []);
      setState(j.state || 'ok');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your cards');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const remove = async (id: string) => {
    setBusyId(id);
    setActionError(null);
    try {
      const res = await fetch(`/api/customer/payment-methods?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not remove that card');
      setCards(Array.isArray(j.cards) ? j.cards : []);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not remove that card');
    } finally {
      setBusyId(null);
    }
  };

  const makeDefault = async (id: string) => {
    setBusyId(id);
    setActionError(null);
    try {
      const res = await fetch('/api/customer/payment-methods', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action: 'set_default' }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not set your default card');
      setCards(Array.isArray(j.cards) ? j.cards : []);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not set your default card');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <Link href="/customer/profile" className="inline-flex items-center gap-1 text-[12px] font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" /> Back to profile
        </Link>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground mt-2">Payment Methods</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Cards are stored securely by Stripe — we never see or store your card number.
        </p>
      </div>

      {actionError && (
        <div className="rounded-xl border border-destructive/20 bg-destructive/10 px-4 py-3 text-[13px] text-destructive">{actionError}</div>
      )}

      {loading ? (
        <PortalEmptyState icon={Loader2} title="Loading your cards…" description="Checking Stripe for the cards on your account." />
      ) : error ? (
        <PortalEmptyState icon={CreditCard} title="We couldn’t load your cards" description={error} />
      ) : state === 'not_configured' ? (
        <PortalEmptyState
          icon={CreditCard}
          title="Card management isn’t available right now"
          description="Our payment provider connection is temporarily unavailable. You can still pay at checkout as usual."
        />
      ) : cards.length === 0 ? (
        <PortalEmptyState
          icon={CreditCard}
          title="No saved cards yet"
          description={
            state === 'no_stripe_customer'
              ? 'When you pay for a booking or order and choose to save your card, it will show up here so you can manage it.'
              : 'Cards you save at checkout will show up here so you can set a default or remove them.'
          }
        />
      ) : (
        <div className="rounded-xl border border-border bg-card divide-y divide-border">
          {cards.map((c) => (
            <div key={c.id} className="flex items-center gap-4 px-5 py-4">
              <div className="size-10 rounded-lg bg-muted border border-border flex items-center justify-center shrink-0">
                <CreditCard className="size-5 text-muted-foreground" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[14px] font-medium text-foreground capitalize">
                  {c.brand} ···· {c.last4}
                  {c.isDefault && (
                    <span className="ml-2 inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-primary/10 text-primary border-primary/20 uppercase align-middle">
                      <Star className="size-3" /> Default
                    </span>
                  )}
                </p>
                <p className="text-[12px] text-muted-foreground">
                  {c.expMonth && c.expYear ? `Expires ${String(c.expMonth).padStart(2, '0')}/${c.expYear}` : 'Expiry on file with Stripe'}
                </p>
              </div>
              {!c.isDefault && (
                <button
                  onClick={() => makeDefault(c.id)}
                  disabled={busyId === c.id}
                  className="text-[12px] font-semibold text-primary hover:text-primary/80 disabled:opacity-60 cursor-pointer shrink-0"
                >
                  Set default
                </button>
              )}
              <button
                onClick={() => remove(c.id)}
                disabled={busyId === c.id}
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-destructive hover:text-destructive/80 disabled:opacity-60 cursor-pointer shrink-0"
              >
                {busyId === c.id ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />} Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
