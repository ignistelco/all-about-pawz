import { ShopUtilityStrip } from "@/components/site/shop/shop-utility-strip"

// Owner ruling 2026-10-19: the marketplace belongs to EVERY tenant —
// grooming partners publish into it; the only thing the grooming-partner
// designation grants is an admin portal. No gate, no redirect: the shop
// tree renders for every host.
export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-white">
      <ShopUtilityStrip />
      {children}
    </div>
  )
}
