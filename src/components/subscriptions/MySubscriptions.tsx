'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';

// ============================================================================
// MySubscriptions — the ONE My Subscriptions surface for every user type
// (Sunny, 2026-10-14). Renders the signed-in account's own enrollments
// and the platform offers available to their user type, from
// /api/account/subscriptions. Audience-agnostic: the customer portal,
// the seller account, and (when their account faces land) healthcare
// and employee portals all render this same component — the API
// resolves who is asking; the component never decides identity.
//
// Honest states throughout: an empty catalog reads as an empty state,
// never a fake plan. Subscribe and cancel are RECORDED acts — the copy
// says so: no charge is made by this surface.
// ============================================================================

interface Offer {
  id: string;
  name: string;
  category: string;
  description: string | null;
  priceCents: number;
  cadence: string;
  applicableUserTypes: string[];
}

interface Mine {
  id: string;
  offerId: string;
  status: string;
  offerName: string;
  offerCategory: string;
  offerPriceCents: number;
  offerCadence: string;
  currentPeriodEnd: string | null;
  canceledAt: string | null;
  cancelAtPeriodEnd: boolean;
  createdAt: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  shipping: 'Shipping',
  ai_services: 'AI Services',
  gift_cards: 'Gift Cards',
  platform: 'All About Pawz',
  other: 'Subscription',
};

const STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  trialing: 'Trial',
  active: 'Active',
  past_due: 'Past due',
  canceled: 'Canceled',
  ended: 'Ended',
};

const CADENCE_LABELS: Record<string, string> = {
  day: '/day',
  week: '/week',
  month: '/month',
  year: '/year',
};

function price(offer: { priceCents: number; cadence: string }): string {
  return `$${(offer.priceCents / 100).toFixed(2)}${CADENCE_LABELS[offer.cadence] ?? ''}`;
}

const CANCELABLE = ['pending', 'trialing', 'active', 'past_due'];

export default function MySubscriptions() {
  const [mine, setMine] = useState<Mine[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/account/subscriptions', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not load your subscriptions');
      setMine(data.mine ?? []);
      setOffers(data.offers ?? []);
      setLoadError(null);
    } catch (e: any) {
      setLoadError(e.message || 'Could not load your subscriptions');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function subscribe(offer: Offer) {
    setBusyId(offer.id);
    setActionError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/account/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'subscribe', offerId: offer.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          data.error === 'already_subscribed'
            ? 'You already have a subscription to this offer.'
            : data.error || 'Could not record your subscription',
        );
      }
      setNotice(
        `Your subscription to ${offer.name} is recorded as pending. No charge has been made — you'll complete payment at secure checkout.`,
      );
      await load();
    } catch (e: any) {
      setActionError(e.message || 'Could not record your subscription');
    } finally {
      setBusyId(null);
    }
  }

  async function cancel(sub: Mine) {
    setBusyId(sub.id);
    setActionError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/account/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel', subscriptionId: sub.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not cancel your subscription');
      setNotice(`Your subscription to ${sub.offerName} is canceled. The cancellation is recorded.`);
      setConfirmCancelId(null);
      await load();
    } catch (e: any) {
      setActionError(e.message || 'Could not cancel your subscription');
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return <p className="text-sm text-muted-foreground">Loading your subscriptions…</p>;
  }
  if (loadError) {
    return <p className="text-sm text-red-600">{loadError}</p>;
  }

  const liveOfferIds = new Set(
    mine.filter((m) => CANCELABLE.includes(m.status)).map((m) => m.offerId),
  );

  return (
    <div className="space-y-8">
      {notice && (
        <div className="rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-900">
          {notice}
        </div>
      )}
      {actionError && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          {actionError}
        </div>
      )}

      <section>
        <h2 className="text-lg font-semibold">My subscriptions</h2>
        {mine.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            You don&apos;t have any subscriptions yet.
          </p>
        ) : (
          <ul className="mt-3 divide-y rounded-md border">
            {mine.map((sub) => (
              <li key={sub.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div>
                  <p className="font-medium">{sub.offerName}</p>
                  <p className="text-sm text-muted-foreground">
                    {CATEGORY_LABELS[sub.offerCategory] ?? 'Subscription'} ·{' '}
                    {price({ priceCents: sub.offerPriceCents, cadence: sub.offerCadence })} ·{' '}
                    {STATUS_LABELS[sub.status] ?? sub.status}
                    {sub.currentPeriodEnd &&
                      (sub.status === 'active' || sub.status === 'trialing') &&
                      ` · renews ${new Date(sub.currentPeriodEnd).toLocaleDateString()}`}
                    {sub.canceledAt &&
                      ` · canceled ${new Date(sub.canceledAt).toLocaleDateString()}`}
                  </p>
                </div>
                {CANCELABLE.includes(sub.status) &&
                  (confirmCancelId === sub.id ? (
                    <span className="flex items-center gap-2">
                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={busyId === sub.id}
                        onClick={() => cancel(sub)}
                      >
                        Confirm cancel
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setConfirmCancelId(null)}
                      >
                        Keep
                      </Button>
                    </span>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busyId === sub.id}
                      onClick={() => setConfirmCancelId(sub.id)}
                    >
                      Cancel
                    </Button>
                  ))}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold">Available subscriptions</h2>
        {offers.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            No subscriptions are available for your account yet.
          </p>
        ) : (
          <ul className="mt-3 divide-y rounded-md border">
            {offers.map((offer) => (
              <li key={offer.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div>
                  <p className="font-medium">{offer.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {CATEGORY_LABELS[offer.category] ?? 'Subscription'} · {price(offer)}
                  </p>
                  {offer.description && (
                    <p className="mt-1 max-w-xl text-sm">{offer.description}</p>
                  )}
                </div>
                {liveOfferIds.has(offer.id) ? (
                  <span className="text-sm text-muted-foreground">Subscribed</span>
                ) : (
                  <Button
                    size="sm"
                    disabled={busyId === offer.id}
                    onClick={() => subscribe(offer)}
                  >
                    Subscribe
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
