import { permanentRedirect, notFound } from "next/navigation";

type Params = { domain: string };

// Step 15 bifurcation: domain landings forward to their portal homes.
// Owner routing doctrine 2026-10-22: these are true moves to canonical
// addresses, so the forward is PERMANENT (308), never a 307. A domain
// that matches nothing is an unmatched path — it gets a home in place:
// the shop search for the path's words, served at this address.
const DOMAIN_HOME: Record<string, string> = {
  legal: "/legal",
  help: "/help",
  api: "/developers",
  operations: "/admin/docs",
};

export default async function DomainRedirect({ params }: { params: Promise<Params> }) {
  const { domain } = await params;
  const home = DOMAIN_HOME[domain];
  if (home) permanentRedirect(home);
  // Unknown docs domain: no such page. Owner ruling 2026-10-23 (revokes the 2026-10-22 no-404 doctrine): an address that matches nothing is GONE - a true 404. No search page served in its place, no redirect.
  notFound();
}
