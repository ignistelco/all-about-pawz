import { redirect } from "next/navigation";
import { hcArticle } from "@/lib/help-center/data";
import { docHref } from "@/lib/library/references";
import { devdocsHref } from "@/lib/devdocs/data";

type Params = { domain: string; section: string; article: string };

// Step 15 bifurcation: every legacy /docs article address forwards to
// the article's canonical home — Legal, Help, a Partner U portal, the
// Developer Portal, or the signed-in portal that owns staff/customer
// guides. docHref is the single source of truth for that routing.
export default async function ArticleRedirect({ params }: { params: Promise<Params> }) {
  const { domain, section, article } = await params;
  const found = hcArticle(domain, article);
  if (!found) redirect(domain === "legal" ? "/legal" : "/help");
  if (found.audience === "developer" && found.domainSlug !== "legal") {
    redirect(devdocsHref(found.domainSlug, found.sectionSlug, found.slug));
  }
  redirect(
    docHref({
      domain: found.domainSlug,
      sectionSlug: found.sectionSlug,
      slug: found.slug,
      audience: found.audience,
    }),
  );
}
