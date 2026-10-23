import { redirect } from "next/navigation";

// The function this mock page stood in for lives on the real surface.
export default function Page() {
  redirect("/ads/billing/payment-methods");
}
