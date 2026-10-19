// Owner ruling 2026-10-19: the marketplace belongs to EVERY tenant —
// filtered category views render for every host, same as /shop. No gate.
export default function ShopFilteredLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
