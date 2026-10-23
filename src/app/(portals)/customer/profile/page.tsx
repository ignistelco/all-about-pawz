'use client';

// My Profile — the hub the profile tree hangs from. The Header's
// "Personal Settings" routes here (navigate('profile')), and the profile
// subpages (payment methods, address book, communication preferences)
// link "Back to profile" here — until now this route had no page and
// every one of those clicks 404'd. Identity comes from the real account
// endpoint (the same one Settings edits); editing lives in Settings,
// this page is the hub + summary.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, Bot, CreditCard, House, Loader2, Settings, UserCog } from 'lucide-react';

interface Account {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
}

const CARDS = [
  {
    href: '/customer/profile/payment-methods',
    icon: CreditCard,
    title: 'Payment Methods',
    blurb: 'Cards saved for faster checkout, managed securely through Stripe.',
  },
  {
    href: '/customer/profile/address-book',
    icon: House,
    title: 'Address Book',
    blurb: 'Delivery and pickup addresses used across your orders.',
  },
  {
    href: '/customer/profile/communication-preferences',
    icon: Bell,
    title: 'Communication Preferences',
    blurb: 'How and when we reach you about appointments, orders, and offers.',
  },
  {
    href: '/customer/profile/ai-preferences',
    icon: Bot,
    title: 'Pawzsly & AI',
    blurb: 'Choose what Pawzsly may help with — and what it may do for you.',
  },
  {
    href: '/customer/settings',
    icon: Settings,
    title: 'Account Settings',
    blurb: 'Name, phone, notifications, appearance, and security.',
  },
];

export default function CustomerProfilePage() {
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/customer/account', { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not load your profile');
        // The API returns { profile, account }: name/email/phone live
        // on profile (crm_customers); account is the commerce record
        // and carries none of them. Reading account here rendered
        // Name/Email/Phone permanently blank (census fix 2026-10-23).
        setAccount(data.profile || {});
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not load your profile');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const name = account
    ? [account.firstName, account.lastName].filter(Boolean).join(' ').trim()
    : '';

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <UserCog className="size-5" />
          My Profile
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Your account at a glance, and everything that belongs to it.
        </p>
      </div>

      <section className="rounded-lg border bg-card p-6">
        <h2 className="mb-4 text-lg font-semibold">Account</h2>
        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Loading your profile…
          </p>
        ) : error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : (
          <dl className="grid gap-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Name</dt>
              <dd className="font-medium">{name || '—'}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Email</dt>
              <dd className="font-medium">{account?.email || '—'}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Phone</dt>
              <dd className="font-medium">{account?.phone || '—'}</dd>
            </div>
          </dl>
        )}
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        {CARDS.map((c) => (
          <Link
            key={c.href}
            href={c.href}
            className="rounded-lg border bg-card p-5 transition-colors hover:border-foreground/40"
          >
            <c.icon className="size-5" />
            <h3 className="mt-2 font-semibold">{c.title}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{c.blurb}</p>
          </Link>
        ))}
      </section>
    </div>
  );
}
