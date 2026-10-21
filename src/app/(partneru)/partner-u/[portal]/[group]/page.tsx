import type { Metadata } from "next";
import { partnerPortalData } from "@/lib/help-center/data";
import { PartnerSidebar } from "@/components/help-center/partner-sidebar";
import { HCBreadcrumb, HCArticleList, HCNotFound } from "@/components/help-center/views";
import { SITE_URL } from "@/lib/site-url";
import { PartnerTopNav, portalMeta } from "../page";

type Params = { portal: string; group: string };

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const { portal, group } = await params;
  const meta = portalMeta(portal);
  const g = partnerPortalData(portal).groups.find((x) => x.slug === group);
  return {
    title:
      meta && g
        ? `${g.title} | ${meta.label} | Partner U | All About Pawz`
        : "Partner U | All About Pawz",
    description: meta
      ? `${g?.title ?? "Guides"} for ${meta.label.toLowerCase()} on All About Pawz.`
      : "Education and operating guides for All About Pawz partners.",
    alternates: { canonical: `${SITE_URL}/partner-u/${portal}/${group}` },
  };
}

export default async function PartnerGroupPage({ params }: { params: Promise<Params> }) {
  const { portal, group } = await params;
  const meta = portalMeta(portal);
  const { groups } = partnerPortalData(portal);
  const g = groups.find((x) => x.slug === group);

  if (!meta || !g) {
    return (
      <main className="w-full px-6 py-10 lg:px-10">
        <HCNotFound />
      </main>
    );
  }

  return (
    <main className="w-full px-6 py-10 lg:px-10">
      <PartnerTopNav active={portal} />
      <div className="grid gap-10 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <PartnerSidebar portal={portal} portalLabel={meta.label} groups={groups} />
        <div className="min-w-0">
          <HCBreadcrumb
            items={[
              { label: "Home", href: "/" },
              { label: "Partner U", href: "/partner-u" },
              { label: meta.label, href: `/partner-u/${portal}` },
              { label: g.title },
            ]}
          />
          <h1 className="hc-display mt-6 max-w-3xl text-4xl leading-[0.95] tracking-wide text-foreground sm:text-5xl">
            {g.title}
          </h1>
          {g.articles.length > 0 ? (
            <div className="mt-8">
              <HCArticleList articles={g.articles} />
            </div>
          ) : (
            <p className="mt-6 text-sm text-muted-foreground">
              No guides published in this section yet.
            </p>
          )}
          {g.external && (
            <p className="mt-6 max-w-2xl text-sm text-muted-foreground">
              These documents live in the Legal Center, the authoritative home
              for terms and agreements.
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
