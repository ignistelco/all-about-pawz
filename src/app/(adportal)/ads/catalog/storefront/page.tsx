import { redirect } from "next/navigation";

// Storefront commerce formats live with the other commerce ad formats.
export default function Page() {
  redirect("/ads/catalog/formats");
}
