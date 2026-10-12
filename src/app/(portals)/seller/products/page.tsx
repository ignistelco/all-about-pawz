import { redirect } from "next/navigation"

// Legacy route — the seller catalog moved to /seller/catalog/*.
export default function LegacySellerProductsPage() {
  redirect("/seller/catalog/listings")
}
