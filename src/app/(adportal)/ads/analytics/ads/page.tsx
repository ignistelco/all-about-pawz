import { redirect } from "next/navigation";

// Ad-level delivery is reported per campaign in Analytics; creative
// performance lives in the library.
export default function Page() {
  redirect("/ads/analytics/campaigns");
}
