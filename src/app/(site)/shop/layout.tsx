import { ShopUtilityStrip } from "@/components/site/shop/shop-utility-strip"

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ShopUtilityStrip />
      {children}
    </>
  )
}
