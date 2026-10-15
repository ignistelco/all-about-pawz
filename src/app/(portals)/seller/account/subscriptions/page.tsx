"use client"

// ============================================================================
// Seller Account — My Subscriptions (Sunny, 2026-10-14): the same one
// platform subscription surface every user type gets in My Account,
// rendered here for sellers. Identity and catalog are resolved by
// /api/account/subscriptions; this page is only the door.
// ============================================================================

import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import MySubscriptions from "@/components/subscriptions/MySubscriptions"

export default function AccountSubscriptionsPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <SellerPageHeader
        title="My Subscriptions"
        description="Platform subscriptions for your seller account — shipping services, AI services, and anything else the platform offers."
      />
      <MySubscriptions />
    </div>
  )
}
