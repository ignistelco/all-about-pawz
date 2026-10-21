import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import {
  HC_CENTER_GROUPS,
  HC_DOMAIN_BY_SLUG,
  articleMode,
  hcSection,
  hcSectionMode,
  hcViewData,
} from "@/lib/help-center/data";
import { devdocsHref } from "@/lib/devdocs/data";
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
      ? `${data.section.title}: guides and policies in ${d?.title ?? "the Help Center"}.`
      : "Help Center for All About Pawz.",
  };
}

// Canonical section URL. Sections that moved behind their audience's portal
// redirect there; the center that renders what remains follows the
// section's audience (pure staff sections carry the Staff Operations
// chrome, developer sections belong to the Developer Portal).
export default async function SectionPage({ params }: { params: Promise<Params> }) {
  const { domain, section } = await params;

  // The api domain is the Developer Portal's own surface.
  if (domain === "api") redirect(devdocsHref(domain, section, ""));

  // Customer portal guides live inside the customer portal's Support docs.
  if (domain === "help" && section === "customer-portal") redirect("/customer/support/docs");

  // Admin guides live inside the admin portal.
  if (domain === "help" && section === "admin-portal") redirect("/admin/docs/guides");

  const data = hcSection(domain, section);
  if (!data) notFound();

  // Developer sections render in the Developer Portal.
  if (hcSectionMode(domain, section) === "developer") {
    redirect(devdocsHref(domain, section, ""));
  }

  const mode = hcSectionMode(domain, section) ?? "public";
  const d = HC_DOMAIN_BY_SLUG.get(domain);
  // Staff slice only: admin-audience docs redirect behind the admin portal.
  const scoped = data.articles.filter((a) => {
    const m = articleMode(a.audience);
    if (a.audience === "admin") return false;
    return m === mode || (mode === "public" && m === "public");
  });

  const breadcrumb = [
    { label: "Home", href: "/" },
    ...(mode === "staff"
      ? [{ label: "Staff Operations", href: "/docs/staff" }]
      : [{ label: "Help Center", href: "/docs" }]),
    ...(d ? [{ label: d.title, href: `/docs/${domain}` }] : []),
    { label: data.section.title },
  ];

  const content = (
    <div className="min-w-0">
      <HCBreadcrumb items={breadcrumb} />
      <div className="mt-6 max-w-3xl">
        <h1 className="hc-display mt-3 text-4xl leading-[0.95] tracking-wide text-foreground sm:text-5xl">
          {data.section.title}
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
          {mode === "staff"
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

  if (mode === "staff") {
    const view = hcViewData("staff");
    return (
      <main>
        <PortalFrame
          mode="staff"
          groups={HC_CENTER_GROUPS.staff}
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
    <main className="w-full px-6 py-10 lg:px-10">
      <div className="grid gap-10 lg:grid-cols-[20rem_minmax(0,1fr)]">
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
