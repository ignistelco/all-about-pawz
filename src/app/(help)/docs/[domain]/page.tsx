import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { HC_CENTER_GROUPS, HC_DOMAIN_BY_SLUG, hcViewData } from "@/lib/help-center/data";
import { HCSidebar } from "@/components/help-center/sidebar";
import { HCBreadcrumb, HCSectionGrid } from "@/components/help-center/views";

type Params = { domain: string };

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const { domain } = await params;
  const d = HC_DOMAIN_BY_SLUG.get(domain);
  return {
    title: d ? `${d.title} | Help Center | All About Pawz` : "Help Center | All About Pawz",
    description: d?.blurb ?? "Help Center for All About Pawz.",
  };
}

// Domain landing: Help Guides and Legal & Policies get their public landing.
// The two portal domains redirect to their own portal homes (their audience
// chrome is the separation, not a shared landing page).
export default async function DomainPage({ params }: { params: Promise<Params> }) {
  const { domain } = await params;

  if (domain === "api") redirect("/docs/developers");
  if (domain === "operations") redirect("/docs/staff");
  if (!HC_DOMAIN_BY_SLUG.has(domain)) notFound();

  const d = HC_DOMAIN_BY_SLUG.get(domain)!;
  const view = hcViewData("public");
  const sections = view.sections.filter((s) => s.domainSlug === domain);
  const articles = view.articles.filter((a) => a.domainSlug === domain);
  const groups = HC_CENTER_GROUPS.public;

  return (
    <main className="mx-auto w-full max-w-7xl px-6 py-12 lg:px-10">
      <HCBreadcrumb
        items={[
          { label: "Home", href: "/" },
          { label: "Help Center", href: "/docs" },
          { label: d.title },
        ]}
      />

      <div className="mt-6 max-w-3xl">
        <p className="text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-accent">
          Section {d.number}
        </p>
        <h1 className="hc-display mt-3 text-5xl leading-[0.95] tracking-wide text-foreground sm:text-6xl">
          {d.title}
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-muted-foreground">{d.blurb}</p>
        <p className="mt-2 text-xs uppercase tracking-widest text-muted-foreground">
          {articles.length} article{articles.length === 1 ? "" : "s"} published
        </p>
      </div>

      <div className="mt-10 grid gap-10 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <HCSidebar groups={groups} sections={view.sections} articles={view.articles} />

        <div className="min-w-0">
          <h2 className="hc-display text-3xl tracking-wide text-foreground">All sections</h2>
          <div className="mt-5">
            <HCSectionGrid sections={sections} articles={view.articles} />
          </div>
        </div>
      </div>
    </main>
  );
}
