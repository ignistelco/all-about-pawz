import type { Metadata } from "next";
import { legalCenterData } from "@/lib/help-center/data";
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
  const view = legalCenterData();
  const s = view.sections.find((x) => x.slug === section);
  return {
    title: s ? `${s.title} | Legal Center | All About Pawz` : "Legal Center | All About Pawz",
    description: s
      ? `${s.title}: policies and agreements in the All About Pawz Legal Center.`
      : "Terms, policies and agreements for All About Pawz.",
    alternates: { canonical: `${SITE_URL}/legal/${section}` },
  };
}

export default async function LegalSectionPage({ params }: { params: Promise<Params> }) {
  const { section } = await params;
  const view = legalCenterData();
  const s = view.sections.find((x) => x.slug === section);
  const articles = view.articles.filter((a) => a.sectionSlug === section);

  return (
    <main className="w-full px-6 py-10 lg:px-10">
      <div className="grid gap-10 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <HCSidebar
          groups={[{ domainSlug: "legal", label: "Legal & Policies" }]}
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
                  { label: "Legal Center", href: "/legal" },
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
