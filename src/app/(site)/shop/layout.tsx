import { ShopUtilityStrip } from "@/components/site/shop/shop-utility-strip"
import MarketplaceGate from "@/components/site/marketplace-gate"

// The shop tree exists only on the master tenant (owner tier rule:
// franchise tenants get a template or WordPress site, never the
// marketplace). See components/site/marketplace-gate.tsx.
export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return (
    <MarketplaceGate>
      <div className="bg-white">
        <ShopUtilityStrip />
        {children}
      </div>
    </MarketplaceGate>
  )
}
