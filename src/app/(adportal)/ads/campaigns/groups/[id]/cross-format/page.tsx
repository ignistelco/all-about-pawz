import { redirect } from "next/navigation";

// The group's budget, delivery, frequency, and format settings are
// edited together on the group detail page; the standalone mock
// sub-pages that stood here saved nothing.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/ads/campaigns/groups/${id}`);
}
