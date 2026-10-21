import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { hcArticle, hcPrevNextFrom, partnerPortalData } from "@/lib/help-center/data";
import { PARTNER_PORTAL_BY_AUDIENCE, partnerGroupForSlug } from "@/components/help-center/text";
import { PartnerSidebar } from "@/components/help-center/partner-sidebar";
import { HCNotFound } from "@/components/help-center/views";
import { PortalArticleView, portalRelated } from "@/components/help-center/portal-article";
import { SITE_URL } from "@/lib/site-url";
import { PartnerTopNav, portalMeta } from "../../page";

type Params = { portal: string; group: string; article: string };

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const { portal, group, article } = await params;
  const meta = portalMeta(portal);
  const found = hcArticle("help", article);
  return {
    title: found
      ? `${found.title} | ${meta?.label ?? "Partner U"} | All About Pawz`
      : "Partner U | All About Pawz",
    description: found
      ? `${found.title} (${found.sectionTitle})`
      : "Education and operating guides for All About Pawz partners.",
    alternates: { canonical: `${SITE_URL}/partner-u/${portal}/${group}/${article}` },
  };
}

export default async function PartnerArticlePage({ params }: { params: Promise<Params> }) {
  const { portal, article } = await params;
  const meta = portalMeta(portal);

  // The veterinary & pharmacy portal owns no local guides yet; its
  // compliance articles are Legal Center documents and read there.
  if (portal === "veterinary-pharmacy") {
    redirect(`/legal/vet-pharmacy/${article}`);
  }

  const { groups, articles } = partnerPortalData(portal);
  const inPortal = articles.find((a) => a.slug === article);
  const found = inPortal ? hcArticle("help", article) : null;

  if (!meta) {
    return (
      <main className="w-full px-6 py-10 lg:px-10">
        <HCNotFound />
      </main>
    );
  }

  // An article filed under another portal canonicalizes there.
  if (!found) {
    const raw = hcArticle("help", article);
    if (raw && PARTNER_PORTAL_BY_AUDIENCE[raw.audience]) {
      redirect(
        `/partner-u/${PARTNER_PORTAL_BY_AUDIENCE[raw.audience]}/${partnerGroupForSlug(raw.slug)}/${raw.slug}`,
      );
    }
  }

  const groupTitle =
    groups.find((g) => g.slug === partnerGroupForSlug(article))?.title ?? "Guides";

  return (
    <main className="w-full px-6 py-10 lg:px-10">
      <PartnerTopNav active={portal} />
      <div className="grid gap-10 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <PartnerSidebar portal={portal} portalLabel={meta.label} groups={groups} />
        {!found ? (
          <div className="min-w-0">
            <HCNotFound />
          </div>
        ) : (
          <PortalArticleView
            article={found}
            breadcrumb={[
              { label: "Home", href: "/" },
              { label: "Partner U", href: "/partner-u" },
              { label: meta.label, href: `/partner-u/${portal}` },
              {
                label: groupTitle,
                href: `/partner-u/${portal}/${partnerGroupForSlug(found.slug)}`,
              },
              { label: found.title },
            ]}
            {...hcPrevNextFrom(articles, found)}
            related={portalRelated(articles, found)}
          />
        )}
      </div>
    </main>
  );
}
