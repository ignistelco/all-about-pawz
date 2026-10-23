import { redirect } from "next/navigation";

// Lead detail and follow-up run on the Lead Management dashboard.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await params;
  redirect("/ads/leads");
}
