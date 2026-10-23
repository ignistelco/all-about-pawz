import { redirect } from "next/navigation";

// This dashboard view lives on the Business Command Center itself —
// the standalone mock that stood here showed fabricated numbers.
export default function Page() {
  redirect("/ads/dashboard");
}
