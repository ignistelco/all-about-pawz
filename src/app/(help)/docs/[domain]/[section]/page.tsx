import { permanentRedirect } from "next/navigation";
import { DesignChrome } from "@/components/site/design-chrome";
import { SearchHome, queryFromSegments } from "@/components/site/shop/search-home";
import { hcSection } from "@/lib/help-center/data";
import { hcSectionHref } from "@/components/help-center/text";
import { devdocsHref } from "@/lib/devdocs/data";

type Params = { domain: string; section: string };

// Step 15 bifurcation: section landings forward to the canonical section
// address in the owning portal (Legal, Help, or a Partner U portal).
// Owner routing doctrine 2026-10-22: true moves forward PERMANENTLY
// (308), never 307; a section that matches nothing is an unmatched
// path and gets the search home in place instead of a bounce.
export default async function SectionRedirect({ params }: { params: Promise<Params> }) {
  const { domain, section } = await params;

  if (domain === "api") permanentRedirect(devdocsHref(domain, section, ""));
  if (domain === "operations") permanentRedirect("/admin/docs");
  if (domain === "help" && section === "customer-portal") permanentRedirect("/help/customer-portal");
  if (domain === "help" && section === "admin-portal") permanentRedirect("/admin/docs/guides");
  if (domain === "legal" && section === "internal") permanentRedirect("/employee");

  const data = hcSection(domain, section);
  if (!data) {
    return (
      <DesignChrome>
        <SearchHome query={queryFromSegments([domain, section])} />
      </DesignChrome>
    );
  }
  permanentRedirect(hcSectionHref(domain, section));
}
