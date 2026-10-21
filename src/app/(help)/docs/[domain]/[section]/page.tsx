import { redirect } from "next/navigation";
import { hcSection } from "@/lib/help-center/data";
import { hcSectionHref } from "@/components/help-center/text";
import { devdocsHref } from "@/lib/devdocs/data";

type Params = { domain: string; section: string };

// Step 15 bifurcation: section landings forward to the canonical section
// address in the owning portal (Legal, Help, or a Partner U portal).
export default async function SectionRedirect({ params }: { params: Promise<Params> }) {
  const { domain, section } = await params;

  if (domain === "api") redirect(devdocsHref(domain, section, ""));
  if (domain === "operations") redirect("/admin/docs");
  if (domain === "help" && section === "customer-portal") redirect("/customer/support/docs");
  if (domain === "help" && section === "admin-portal") redirect("/admin/docs/guides");
  if (domain === "legal" && section === "internal") redirect("/employee");

  const data = hcSection(domain, section);
  if (!data) redirect(domain === "legal" ? "/legal" : "/help");
  redirect(hcSectionHref(domain, section));
}
