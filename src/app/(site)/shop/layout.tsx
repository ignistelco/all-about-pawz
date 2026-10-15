import { ShopUtilityStrip } from "@/components/site/shop/shop-utility-strip"

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-white">
      <ShopUtilityStrip />
      {children}
    </div>
  )
}
