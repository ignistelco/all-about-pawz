import type { Metadata } from "next";
import {
  HC_CENTER_GROUPS,
  HC_DOMAIN_BY_SLUG,
  articleMode,
  hcArticle,
  hcPrevNext,
  hcViewData,
} from "@/lib/help-center/data";
import { HCSidebar } from "@/components/help-center/sidebar";
import { PortalFrame } from "@/components/help-center/portal-frame";
import { HCBreadcrumb, HCNotFound } from "@/components/help-center/views";
import { HCDocumentBody, HCToc } from "@/components/help-center/body";
import { PrevNextBar } from "@/components/help-center/prev-next";
import { audienceLabel } from "@/components/help-center/text";
import { ContactForm } from "@/components/site/islands/contact-form";
import { SITE_URL } from "@/lib/site-url";

type Params = { domain: string; section: string; article: string };

// The section segment is cosmetic (deep links like /docs/help/contact/contact-us
// predate the section's real slug): resolution is domain + article slug, and
// the article's own section drives the breadcrumb and sidebar trail.
function resolve(domain: string, article: string) {
  return hcArticle(domain, article);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const { domain, section, article } = await params;
  const found = resolve(domain, article);
  return {
    title: found ? `${found.title} | Help Center | All About Pawz` : "Help Center | All About Pawz",
    description: found
      ? `${found.number}: ${found.title} (${found.sectionTitle})`
      : "Guides and policies for every All About Pawz audience.",
    alternates: { canonical: `${SITE_URL}/docs/${domain}/${section}/${article}` },
  };
}

export default async function ArticlePage({ params }: { params: Promise<Params> }) {
  const { domain, article } = await params;
  const found = resolve(domain, article);

  // Article not found: an honest in-page state, never a fake 404.
  if (!found) {
    const fallbackMode = domain === "api" ? "developer" : domain === "operations" ? "staff" : "public";
    const card = <HCNotFound />;
    if (fallbackMode !== "public") {
      const view = hcViewData(fallbackMode);
      return (
        <main>
          <PortalFrame
            mode={fallbackMode}
            groups={HC_CENTER_GROUPS[fallbackMode]}
            sections={view.sections}
            articles={view.articles}
          >
            <div className="max-w-3xl">{card}</div>
          </PortalFrame>
        </main>
      );
    }
    const view = hcViewData("public");
    return (
      <main className="mx-auto w-full max-w-7xl px-6 py-12 lg:px-10">
        <div className="grid gap-10 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <HCSidebar groups={HC_CENTER_GROUPS.public} sections={view.sections} articles={view.articles} />
          <div className="min-w-0">{card}</div>
        </div>
      </main>
    );
  }

  const mode = articleMode(found.audience);
  const d = HC_DOMAIN_BY_SLUG.get(domain);
  const { prev, next } = hcPrevNext(found);
  const view = hcViewData(mode);
  const siblings = view.articles.filter(
    (a) => a.domainSlug === found.domainSlug && a.sectionSlug === found.sectionSlug,
  );

  const breadcrumb = [
    { label: "Home", href: "/" },
    ...(mode === "developer" || mode === "staff"
      ? [{ label: mode === "developer" ? "Developer Platform" : "Staff Operations", href: mode === "developer" ? "/docs/developers" : "/docs/staff" }]
      : [{ label: "Help Center", href: "/docs" }]),
    ...(d ? [{ label: d.title, href: `/docs/${domain}` }] : []),
    { label: found.sectionTitle, href: `/docs/${found.domainSlug}/${found.sectionSlug}` },
    { label: found.title },
  ];

  const content = (
    <article className="min-w-0 max-w-3xl">
      <HCBreadcrumb items={breadcrumb} />

      <p className="mt-8 font-mono text-xs font-semibold uppercase tracking-[0.24em] text-accent">
        {found.number}
      </p>
      <h1 className="hc-display mt-2 text-4xl leading-[0.95] tracking-wide text-foreground sm:text-5xl">
        {found.title}
      </h1>
      <p className="mt-3 text-sm text-muted-foreground">
        For: {audienceLabel(found.audience)} &middot; {found.sectionTitle}
      </p>

      <div className="mt-6 border-t border-border pt-4">
        <HCToc body={found.body} className="my-5 border border-border bg-card px-5 py-4" />
        {/* The Charter's document H1 always mirrors the frontmatter title,
            which the page heading already carries: strip it from the body
            (the compiled bodies open with a newline before the H1). */}
        <HCDocumentBody body={found.body.replace(/^\s*#[^\n]*\n+/, "")} tone="site" />

        {/* The Contact Us article carries the site's working message form. */}
        {found.slug === "contact-us" && (
          <div className="mt-10 border-t border-border pt-8">
            <p className="text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
              Send a message
            </p>
            <div className="mt-4">
              <ContactForm />
            </div>
          </div>
        )}

        <PrevNextBar
          prev={prev}
          next={next}
          siblings={siblings}
          currentSlug={found.slug}
          sectionTitle={found.sectionTitle}
        />
      </div>
    </article>
  );

  if (mode === "developer" || mode === "staff") {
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
