import { redirect } from "next/navigation";

// Campaign actions (pause, resume, duplicate, delete) run on the
// campaign page itself, against the real campaigns API.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/ads/campaigns/${id}`);
}
