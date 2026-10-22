import { permanentRedirect } from "next/navigation";
// Owner routing doctrine 2026-10-22: a true move forwards PERMANENTLY (308), never 307.

type Params = { rest: string[] };

// Step 15: developer & partner legal terms read in the Legal Center.
export default async function DevelopersLegalRestRedirect({
  params,
}: {
  params: Promise<Params>;
}) {
  const { rest } = await params;
  const slug = rest[rest.length - 1];
  permanentRedirect(slug ? `/legal/developers-partners/${slug}` : "/legal/developers-partners");
}
