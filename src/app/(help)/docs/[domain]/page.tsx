import { permanentRedirect } from "next/navigation";
import { DesignChrome } from "@/components/site/design-chrome";
import { SearchHome, queryFromSegments } from "@/components/site/shop/search-home";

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
  return (
    <DesignChrome>
      <SearchHome query={queryFromSegments([domain])} />
    </DesignChrome>
  );
}
