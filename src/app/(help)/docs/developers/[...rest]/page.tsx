import { notFound, redirect } from "next/navigation";
import { articleMode, hcArticle, hcSection } from "@/lib/help-center/data";

type Params = { rest: string[] };

// Center-scoped developer URLs (/docs/developers/api/api-reference…).
// Pure developer sections render identically at their canonical URL, so
// these addresses simply redirect there: one canonical surface per article,
// the portal frame travels with the audience.
export default async function DeveloperPortalPath({ params }: { params: Promise<Params> }) {
  const { rest } = await params;
  const segs = rest ?? [];

  if (segs.length === 0) redirect("/docs/developers");
  if (segs.length === 1) redirect("/docs/developers");

  const [domain, section, ...more] = segs;
  if (domain !== "api" && domain !== "legal") notFound();

  // Article: redirect to the canonical deep link (its audience brings the
  // developer chrome with it).
  if (more.length > 0) {
    const article = hcArticle(domain, more[more.length - 1]);
    if (!article || articleMode(article.audience) !== "developer") notFound();
    redirect(`/docs/${domain}/${section}/${article.slug}`);
  }

  // Section: canonical URL renders the developer chrome for pure sections.
  const data = hcSection(domain, section);
  if (!data) notFound();
  redirect(`/docs/${domain}/${section}`);
}
