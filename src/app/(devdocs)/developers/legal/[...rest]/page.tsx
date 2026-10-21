import { redirect } from "next/navigation";

type Params = { rest: string[] };

// Step 15: developer & partner legal terms read in the Legal Center.
export default async function DevelopersLegalRestRedirect({
  params,
}: {
  params: Promise<Params>;
}) {
  const { rest } = await params;
  const slug = rest[rest.length - 1];
  redirect(slug ? `/legal/developers-partners/${slug}` : "/legal/developers-partners");
}
