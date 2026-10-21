import type { Metadata } from "next";
import { hcArticle, hcPrevNextFrom, helpCenterData } from "@/lib/help-center/data";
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
  const found = hcArticle("help", article);
  return {
    title: found ? `${found.title} | Help | All About Pawz` : "Help | All About Pawz",
    description: found
      ? `${found.title} (${found.sectionTitle})`
      : "How-to guides and buyer help for All About Pawz.",
    alternates: { canonical: `${SITE_URL}/help/${section}/${article}` },
  };
}

export default async function HelpArticlePage({ params }: { params: Promise<Params> }) {
  const { article } = await params;
  const view = helpCenterData();
  const inCenter = view.articles.find((a) => a.slug === article);
  const found = inCenter ? hcArticle("help", article) : null;

  return (
    <main className="w-full px-6 py-10 lg:px-10">
      <div className="grid gap-10 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <HCSidebar
          groups={[{ domainSlug: "help", label: "Help Guides" }]}
          sections={view.sections}
          articles={view.articles}
        />
        {!found ? (
          <div className="min-w-0">
            <HCNotFound />
          </div>
        ) : (
          <PortalArticleView
            article={found}
            breadcrumb={[
              { label: "Home", href: "/" },
              { label: "Help", href: "/help" },
              { label: found.sectionTitle, href: `/help/${found.sectionSlug}` },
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
