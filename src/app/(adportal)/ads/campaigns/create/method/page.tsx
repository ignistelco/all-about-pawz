import { redirect } from "next/navigation";

// This step lives inside the real campaign creation wizard
// (/ads/campaigns/create) — the standalone mock step that stood here
// saved nothing. Send the advertiser to the surface that performs it.
export default function Page() {
  redirect("/ads/campaigns/create");
}
