import { redirect } from "next/navigation"

// Legacy route — listing creation now lives under /seller/catalog/listings/new.
export default function LegacyNewProductPage() {
  redirect("/seller/catalog/listings/new")
}
