'use client';

// ============================================================================
// Customer Portal — My Subscriptions (Sunny, 2026-10-14): platform
// subscriptions live in My Account for EVERY user type. This is the
// customer door onto the one audience-agnostic surface — the seller
// account renders the same component, and the API resolves identity.
// ============================================================================

import MySubscriptions from '@/components/subscriptions/MySubscriptions';

export default function CustomerSubscriptionsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold">My Subscriptions</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Subscriptions you hold with All About Pawz, and the ones available to your account.
        </p>
      </div>
      <MySubscriptions />
    </div>
  );
}
