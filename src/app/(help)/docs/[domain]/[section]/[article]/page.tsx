import { permanentRedirect } from "next/navigation";
import { DesignChrome } from "@/components/site/design-chrome";
import { SearchHome, queryFromSegments } from "@/components/site/shop/search-home";
import { hcArticle } from "@/lib/help-center/data";
import { docHref } from "@/lib/library/references";
import { devdocsHref } from "@/lib/devdocs/data";

type Params = { domain: string; section: string; article: string };

// Step 15 bifurcation: every legacy /docs article address forwards to
// the article's canonical home — Legal, Help, a Partner U portal, the
// Developer Portal, or the signed-in portal that owns staff/customer
// guides. docHref is the single source of truth for that routing.
// Owner routing doctrine 2026-10-22: true moves forward PERMANENTLY
// (308), never 307; an article that matches nothing is an unmatched
// path and gets the search home in place instead of a bounce.
export default async function ArticleRedirect({ params }: { params: Promise<Params> }) {
  const { domain, section, article } = await params;
  const found = hcArticle(domain, article);
  if (!found) {
    return (
      <DesignChrome>
        <SearchHome query={queryFromSegments([domain, section, article])} />
      </DesignChrome>
    );
  }
  if (found.audience === "developer" && found.domainSlug !== "legal") {
    permanentRedirect(devdocsHref(found.domainSlug, found.sectionSlug, found.slug));
  }
  permanentRedirect(
    docHref({
      domain: found.domainSlug,
      sectionSlug: found.sectionSlug,
      slug: found.slug,
      audience: found.audience,
    }),
  );
}
