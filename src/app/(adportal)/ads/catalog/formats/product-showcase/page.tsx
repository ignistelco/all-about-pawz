import { redirect } from "next/navigation";

// Format detail lives on the formats index, which reports honestly
// which shapes serve can run today.
export default function Page() {
  redirect("/ads/catalog/formats");
}
