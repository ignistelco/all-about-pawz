import { permanentRedirect } from "next/navigation";
// Owner routing doctrine 2026-10-22: a true move forwards PERMANENTLY (308), never 307.
import { devdocsHref } from "@/lib/devdocs/data";

type Params = { rest: string[] };

// Legacy center-scoped developer URLs (/docs/developers/api/…,
// /docs/developers/legal/…) forward to the Developer Portal's canonical
// addresses. The Developer Portal is its own surface: nothing developer
// renders inside the Help Center anymore.
export default async function DevelopersPathRedirect({ params }: { params: Promise<Params> }) {
  const { rest } = await params;
  const segs = rest ?? [];

  if (!segs.length) permanentRedirect("/developers");

  const [domain, section, ...more] = segs;

  // Article deep link.
  if (more.length > 0) {
    permanentRedirect(devdocsHref(domain, section, more[more.length - 1]));
  }

  // Section landing.
  if (section === "api-reference") permanentRedirect("/developers/api-reference");
  if (section === "developers-partners") permanentRedirect("/developers/legal");
  if (section === "developer-guide") permanentRedirect("/developers/guides");
  if (domain === "api") permanentRedirect("/developers/guides");
  if (domain === "legal") permanentRedirect("/developers/legal");
  permanentRedirect("/developers");
}
