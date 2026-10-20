// Owner ruling 2026-10-19: the marketplace belongs to EVERY tenant —
// grooming partners publish into it; the only thing the grooming-partner
// designation grants is an admin portal. No gate, no redirect: the shop
// tree renders for every host.
//
// The delivery-zip utility strip now rides in the ONE global header
// (GlobalSiteHeader → ShopUtilityStrip) on every page, so it is no longer
// mounted per-layout here (that would double it on bag/brands pages).
export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return <div className="bg-white">{children}</div>
}
