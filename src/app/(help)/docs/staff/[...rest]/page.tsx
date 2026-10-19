import { notFound, redirect } from "next/navigation";
import {
  HC_CENTER_GROUPS,
  articleMode,
  hcArticle,
  hcSection,
  hcSectionMode,
  hcViewData,
} from "@/lib/help-center/data";
import { PortalFrame } from "@/components/help-center/portal-frame";
import { HCBreadcrumb, HCArticleList } from "@/components/help-center/views";

type Params = { rest: string[] };

// Center-scoped staff URLs (/docs/staff/legal/regulatory…).
//   - Pure staff sections redirect to their canonical URL (which carries the
//     staff chrome by audience).
//   - MIXED sections (public + staff scoped docs, e.g. Regulatory and the
//     Learning Portal) render their staff slice HERE: one URL per audience
//     slice, the public slice keeps the canonical address.
//   - Articles redirect to canonical deep links; the article's audience
//     brings the staff frame with it.
export default async function StaffPortalPath({ params }: { params: Promise<Params> }) {
  const { rest } = await params;
  const segs = rest ?? [];

  if (segs.length <= 1) redirect("/docs/staff");

  const [domain, section, ...more] = segs;
  if (domain !== "operations" && domain !== "help" && domain !== "legal") notFound();

  // Article: canonical deep link (audience decides the chrome).
  if (more.length > 0) {
    const article = hcArticle(domain, more[more.length - 1]);
    if (!article || articleMode(article.audience) !== "staff") notFound();
    redirect(`/docs/${domain}/${section}/${article.slug}`);
  }

  const data = hcSection(domain, section);
  if (!data) notFound();

  const mode = hcSectionMode(domain, section);
  if (mode === "staff") redirect(`/docs/${domain}/${section}`);

  // Mixed section: render the staff slice in the staff frame.
  const scoped = data.articles.filter((a) => articleMode(a.audience) === "staff");
  if (!scoped.length) notFound();

  const view = hcViewData("staff");

  const breadcrumb = [
    { label: "Home", href: "/" },
    { label: "Staff Operations", href: "/docs/staff" },
    { label: data.section.title },
  ];

  return (
    <main>
      <PortalFrame
        mode="staff"
        groups={HC_CENTER_GROUPS.staff}
        sections={view.sections}
        articles={view.articles}
      >
        <HCBreadcrumb items={breadcrumb} />
        <div className="mt-6 max-w-3xl">
          <p className="font-mono text-xs font-semibold uppercase tracking-[0.24em] text-accent">
            {data.section.number}
          </p>
          <h1 className="hc-display mt-3 text-4xl leading-[0.95] tracking-wide text-foreground sm:text-5xl">
            {data.section.title}
          </h1>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
            Staff documentation in this section: for the All About Pawz team.
          </p>
          <p className="mt-2 text-xs uppercase tracking-widest text-muted-foreground">
            {scoped.length} staff article{scoped.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="mt-8 max-w-3xl">
          <HCArticleList articles={scoped} />
        </div>
      </PortalFrame>
    </main>
  );
}
