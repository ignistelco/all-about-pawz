import { redirect } from "next/navigation"

// The seller root lands on the real dashboard.
export default function SellerRootPage() {
  redirect("/seller/dashboard")
}
