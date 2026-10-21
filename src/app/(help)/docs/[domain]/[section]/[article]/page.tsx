import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import {
  HC_CENTER_GROUPS,
  articleMode,
  hcArticle,
  hcPrevNext,
  hcViewData,
} from "@/lib/help-center/data";
import { devdocsHref } from "@/lib/devdocs/data";
import { HCSidebar } from "@/components/help-center/sidebar";
import { PortalFrame } from "@/components/help-center/portal-frame";
import { HCBreadcrumb, HCNotFound, HCRelatedArticles } from "@/components/help-center/views";
import { HCDocumentBody } from "@/components/help-center/body";
import { PrevNextBar } from "@/components/help-center/prev-next";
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
      ? `${found.title} (${found.sectionTitle})`
      : "How-to guides, policies and support.",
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
      <main className="w-full px-6 py-10 lg:px-10">
        <div className="grid gap-10 lg:grid-cols-[20rem_minmax(0,1fr)]">
          <HCSidebar groups={HC_CENTER_GROUPS.public} sections={view.sections} articles={view.articles} />
          <div className="min-w-0">{card}</div>
        </div>
      </main>
    );
  }

  // Developer docs render in the Developer Portal (their own surface).
  if (found.audience === "developer") {
    redirect(devdocsHref(found.domainSlug, found.sectionSlug, found.slug));
  }

  // Customer portal guides live inside the customer portal's Support docs.
  if (found.domainSlug === "help" && found.sectionSlug === "customer-portal") {
    redirect(`/customer/support/docs/${found.slug}`);
  }

  // Admin guides live inside the admin portal.
  if (
    (found.domainSlug === "help" && found.sectionSlug === "admin-portal") ||
    found.audience === "admin"
  ) {
    redirect(`/admin/docs/guides/${found.slug}`);
  }

  const mode = articleMode(found.audience);
  const { prev, next } = hcPrevNext(found);
  const view = hcViewData(mode);
  const siblings = view.articles.filter(
    (a) => a.domainSlug === found.domainSlug && a.sectionSlug === found.sectionSlug,
  );
  // Related articles (the reference doc's `related` field, derived): same
  // section first, then the rest of the domain, capped at six like the
  // reference's curated lists.
  const related = [
    ...siblings.filter((a) => a.slug !== found.slug),
    ...view.articles.filter(
      (a) => a.domainSlug === found.domainSlug && a.sectionSlug !== found.sectionSlug,
    ),
  ].slice(0, 6);

  const breadcrumb = [
    { label: "Home", href: "/" },
    ...(mode === "staff"
      ? [{ label: "Staff Operations", href: "/docs/staff" }]
      : [{ label: "Help Center", href: "/docs" }]),
    { label: found.sectionTitle, href: `/docs/${found.domainSlug}/${found.sectionSlug}` },
    { label: found.title },
  ];

  // The reference article anatomy: breadcrumb, display H1, then the
  // document body in a max-w-2xl reading column — no TOC card between the
  // title and the prose. Related articles close the column; Back/Next
  // spans the full content width below it.
  const content = (
    <div className="min-w-0">
      <HCBreadcrumb items={breadcrumb} />

      <h1 className="hc-display mt-6 max-w-3xl text-4xl leading-[0.95] tracking-wide text-foreground sm:text-5xl">
        {found.title}
      </h1>

      <article className="mt-2 max-w-2xl">
        {/* The document H1 always mirrors the frontmatter title, which the
            page heading already carries: strip it from the body. */}
        <HCDocumentBody body={found.body.replace(/^\s*#[^\n]*\n+/, "")} tone="site" />

        {/* The Contact Us article carries the site's working message form. */}
        {found.slug === "contact-us" && (
          <div className="mt-10">
            <p className="text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
              Send a message
            </p>
            <div className="mt-4">
              <ContactForm />
            </div>
          </div>
        )}

        <HCRelatedArticles articles={related} />
      </article>

      <PrevNextBar prev={prev} next={next} />
    </div>
  );

  if (mode === "staff") {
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
