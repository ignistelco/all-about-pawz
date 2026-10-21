import type { Metadata } from "next";
import { helpCenterData } from "@/lib/help-center/data";
import { HCSidebar } from "@/components/help-center/sidebar";
import { HCBreadcrumb, HCArticleList, HCNotFound } from "@/components/help-center/views";
import { SITE_URL } from "@/lib/site-url";

type Params = { section: string };

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const { section } = await params;
  const view = helpCenterData();
  const s = view.sections.find((x) => x.slug === section);
  return {
    title: s ? `${s.title} | Help | All About Pawz` : "Help | All About Pawz",
    description: s
      ? `${s.title}: guides in the All About Pawz Help portal.`
      : "How-to guides and buyer help for All About Pawz.",
    alternates: { canonical: `${SITE_URL}/help/${section}` },
  };
}

export default async function HelpSectionPage({ params }: { params: Promise<Params> }) {
  const { section } = await params;
  const view = helpCenterData();
  const s = view.sections.find((x) => x.slug === section);
  const articles = view.articles.filter((a) => a.sectionSlug === section);

  return (
    <main className="w-full px-6 py-10 lg:px-10">
      <div className="grid gap-10 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <HCSidebar
          groups={[{ domainSlug: "help", label: "Help Guides" }]}
          sections={view.sections}
          articles={view.articles}
        />
        <div className="min-w-0">
          {!s ? (
            <HCNotFound />
          ) : (
            <>
              <HCBreadcrumb
                items={[
                  { label: "Home", href: "/" },
                  { label: "Help", href: "/help" },
                  { label: s.title },
                ]}
              />
              <h1 className="hc-display mt-6 max-w-3xl text-4xl leading-[0.95] tracking-wide text-foreground sm:text-5xl">
                {s.title}
              </h1>
              <div className="mt-8">
                <HCArticleList articles={articles} />
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
