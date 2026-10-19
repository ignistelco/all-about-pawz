import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  HC_CENTER_GROUPS,
  HC_DOMAIN_BY_SLUG,
  articleMode,
  hcSection,
  hcSectionMode,
  hcViewData,
} from "@/lib/help-center/data";
import { HCSidebar } from "@/components/help-center/sidebar";
import { PortalFrame } from "@/components/help-center/portal-frame";
import { HCBreadcrumb, HCArticleList } from "@/components/help-center/views";

type Params = { domain: string; section: string };

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const { domain, section } = await params;
  const data = hcSection(domain, section);
  const d = HC_DOMAIN_BY_SLUG.get(domain);
  return {
    title: data
      ? `${data.section.title} | ${d?.title ?? "Help Center"} | All About Pawz`
      : "Help Center | All About Pawz",
    description: data
      ? `${data.section.title}: ${data.articles.length} article${data.articles.length === 1 ? "" : "s"} in ${d?.title ?? "the Help Center"}.`
      : "Help Center for All About Pawz.",
  };
}

// Canonical section URL. The center that renders it follows the section's
// audience: pure staff sections carry the Staff Operations chrome, pure
// developer sections the Developer Platform chrome, everything else (and
// mixed sections) render the public slice of the section.
export default async function SectionPage({ params }: { params: Promise<Params> }) {
  const { domain, section } = await params;
  const data = hcSection(domain, section);
  if (!data) notFound();

  const mode = hcSectionMode(domain, section) ?? "public";
  const d = HC_DOMAIN_BY_SLUG.get(domain);
  const scoped = data.articles.filter((a) => articleMode(a.audience) === mode);

  const breadcrumb = [
    { label: "Home", href: "/" },
    ...(mode === "developer" || mode === "staff"
      ? [{ label: mode === "developer" ? "Developer Platform" : "Staff Operations", href: mode === "developer" ? "/docs/developers" : "/docs/staff" }]
      : [{ label: "Help Center", href: "/docs" }]),
    ...(d ? [{ label: d.title, href: `/docs/${domain}` }] : []),
    { label: data.section.title },
  ];

  const content = (
    <div className="min-w-0">
      <HCBreadcrumb items={breadcrumb} />
      <div className="mt-6 max-w-3xl">
        <p className="font-mono text-xs font-semibold uppercase tracking-[0.24em] text-accent">
          {data.section.number}
        </p>
        <h1 className="hc-display mt-3 text-4xl leading-[0.95] tracking-wide text-foreground sm:text-5xl">
          {data.section.title}
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
          {mode === "developer"
            ? "Developer documentation in this section."
            : mode === "staff"
              ? "Staff documentation in this section: for the All About Pawz team."
              : d?.blurb}
        </p>
        <p className="mt-2 text-xs uppercase tracking-widest text-muted-foreground">
          {scoped.length} article{scoped.length === 1 ? "" : "s"}
        </p>
      </div>
      <div className="mt-8 max-w-3xl">
        <HCArticleList articles={scoped} />
      </div>
    </div>
  );

  if (mode === "developer" || mode === "staff") {
    const view = hcViewData(mode);
    return (
      <main>
        <PortalFrame
          mode={mode}
          groups={HC_CENTER_GROUPS[mode]}
          sections={view.sections}
          articles={view.articles}
        >
          {content}
        </PortalFrame>
      </main>
    );
  }

  const view = hcViewData("public");
  return (
    <main className="mx-auto w-full max-w-7xl px-6 py-12 lg:px-10">
      <div className="grid gap-10 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <HCSidebar
          groups={HC_CENTER_GROUPS.public}
          sections={view.sections}
          articles={view.articles}
        />
        {content}
      </div>
    </main>
  );
}
