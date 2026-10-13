'use client';

import { SupportIntake } from '@/components/pawz/SupportIntake';

// Seller support — files into the same Support Desk queue the admin
// works (requester_type 'seller', Seller Support department by
// default). Distinct from the buyer-message inbox: this is the seller
// asking the platform for help.
export default function SellerSupportPage() {
  return (
    <SupportIntake
      endpoint="/api/seller/support"
      title="Seller Support"
      intro="Payouts, listings, orders, fees — file a ticket and the platform support team will work it from the Support Desk."
      defaultCategory="seller_support"
      unlinkedMessage="No seller profile is linked to this sign-in, so support can't attach tickets to your store yet."
    />
  );
}
