import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { hcArticle, hcPrevNextFrom, legalCenterData } from "@/lib/help-center/data";
import { HCSidebar } from "@/components/help-center/sidebar";
import { HCNotFound } from "@/components/help-center/views";
import { PortalArticleView, portalRelated } from "@/components/help-center/portal-article";
import { SITE_URL } from "@/lib/site-url";

type Params = { section: string; article: string };

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const { section, article } = await params;
  const found = hcArticle("legal", article);
  return {
    title: found
      ? `${found.title} | Legal Center | All About Pawz`
      : "Legal Center | All About Pawz",
    description: found
      ? `${found.title} (${found.sectionTitle})`
      : "Terms, policies and agreements for All About Pawz.",
    alternates: { canonical: `${SITE_URL}/legal/${section}/${article}` },
  };
}

export default async function LegalArticlePage({ params }: { params: Promise<Params> }) {
  const { article } = await params;
  const view = legalCenterData();
  const inCenter = view.articles.find((a) => a.slug === article);
  const found = inCenter ? hcArticle("legal", article) : null;

  // Staff-scoped legal docs (internal policies, admin regulatory) never
  // render publicly: their readers live behind the portals.
  if (!found) {
    const raw = hcArticle("legal", article);
    if (raw && (raw.audience === "employee" || raw.audience === "internal")) redirect("/employee");
    if (raw && raw.audience === "admin") redirect(`/admin/docs/guides/${raw.slug}`);
  }

  const sidebar = (
    <HCSidebar
      groups={[{ domainSlug: "legal", label: "Legal & Policies" }]}
      sections={view.sections}
      articles={view.articles}
    />
  );

  return (
    <main className="w-full px-6 py-10 lg:px-10">
      <div className="grid gap-10 lg:grid-cols-[20rem_minmax(0,1fr)]">
        {sidebar}
        {!found ? (
          <div className="min-w-0">
            <HCNotFound />
          </div>
        ) : (
          <PortalArticleView
            article={found}
            breadcrumb={[
              { label: "Home", href: "/" },
              { label: "Legal Center", href: "/legal" },
              { label: found.sectionTitle, href: `/legal/${found.sectionSlug}` },
              { label: found.title },
            ]}
            {...hcPrevNextFrom(view.articles, found)}
            related={portalRelated(view.articles, found)}
          />
        )}
      </div>
    </main>
  );
}
