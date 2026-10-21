import { redirect } from "next/navigation";
import { devdocsHref } from "@/lib/devdocs/data";

type Params = { rest: string[] };

// Legacy center-scoped developer URLs (/docs/developers/api/…,
// /docs/developers/legal/…) forward to the Developer Portal's canonical
// addresses. The Developer Portal is its own surface: nothing developer
// renders inside the Help Center anymore.
export default async function DevelopersPathRedirect({ params }: { params: Promise<Params> }) {
  const { rest } = await params;
  const segs = rest ?? [];

  if (!segs.length) redirect("/developers");

  const [domain, section, ...more] = segs;

  // Article deep link.
  if (more.length > 0) {
    redirect(devdocsHref(domain, section, more[more.length - 1]));
  }

  // Section landing.
  if (section === "api-reference") redirect("/developers/api-reference");
  if (section === "developers-partners") redirect("/developers/legal");
  if (section === "developer-guide") redirect("/developers/guides");
  if (domain === "api") redirect("/developers/guides");
  if (domain === "legal") redirect("/developers/legal");
  redirect("/developers");
}
