import { redirect } from "next/navigation";

// The campaigns list performs search and campaign actions; the mock
// list that stood here invented its rows.
export default function Page() {
  redirect("/ads/campaigns");
}
