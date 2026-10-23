import { redirect } from "next/navigation";

// Notification categories are filters on the one inbox; the tab mock
// that stood here showed fabricated items.
export default function Page() {
  redirect("/ads/account/notifications");
}
