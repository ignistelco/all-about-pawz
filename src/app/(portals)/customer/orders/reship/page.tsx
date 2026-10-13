'use client';

// Reship — My Orders tree (spec §7.3).
// Honest state: there is no auto-ship/reship program and no reship
// orders backend — earlier benefit cards ("5% off all orders", "free
// shipping over $39") promised terms nothing in the shop enforces, so
// they're gone. What IS real today: one-tap reordering lives in Buy
// Again, and recurring grooming runs through Bath Club subscriptions.
import { Repeat } from 'lucide-react';
import { PortalEmptyState } from '@/components/pawz/PortalEmptyState';

export default function ReshipPage() {
  return (
    <PortalEmptyState
      icon={Repeat}
      title="No Reship Orders Yet!"
      description="We don't run an automatic reship program yet. To reorder supplies in one tap, use Buy Again — everything you've purchased is waiting there. For recurring grooming, the Bath Club subscription keeps your pup on schedule."
      cta={{ label: 'Go to Buy Again', href: '/customer/orders/buy-again' }}
    />
  );
}
