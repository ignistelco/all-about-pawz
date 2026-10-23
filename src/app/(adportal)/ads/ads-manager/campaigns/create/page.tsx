import { redirect } from "next/navigation";

// Campaign creation is the one wizard at /ads/campaigns/create.
export default function Page() {
  redirect("/ads/campaigns/create");
}
