import MarketplaceGate from "@/components/site/marketplace-gate"

// Filtered category views are part of the shop surface — same
// master-tenant-only rule as /shop (see components/site/marketplace-gate.tsx).
export default function ShopFilteredLayout({ children }: { children: React.ReactNode }) {
  return <MarketplaceGate>{children}</MarketplaceGate>
}
