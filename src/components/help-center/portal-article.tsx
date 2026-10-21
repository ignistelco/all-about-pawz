import { HCBreadcrumb, HCRelatedArticles } from "@/components/help-center/views";
import { HCDocumentBody } from "@/components/help-center/body";
import { PrevNextBar } from "@/components/help-center/prev-next";
import { ContactForm } from "@/components/site/islands/contact-form";
import type { HCArticle, HCArticleMeta } from "@/lib/help-center/data";

// The bifurcated portals' article anatomy (Step 15): the same document
// design as the Help Center article page — breadcrumb, display H1, the
// body in a reading column, related articles, and the Back/Next rail —
// with the portal's own breadcrumb and prev/next scope supplied by the
// page. The sidebar is composed by the page next to this view.

export function PortalArticleView({
  article,
  breadcrumb,
  prev,
  next,
  related,
}: {
  article: HCArticle;
  breadcrumb: { label: string; href?: string }[];
  prev: HCArticleMeta | null;
  next: HCArticleMeta | null;
  related: HCArticleMeta[];
}) {
  return (
    <div className="min-w-0">
      <HCBreadcrumb items={breadcrumb} />

      <h1 className="hc-display mt-6 max-w-3xl text-4xl leading-[0.95] tracking-wide text-foreground sm:text-5xl">
        {article.title}
      </h1>

      <article className="mt-2 max-w-2xl">
        <HCDocumentBody body={article.body.replace(/^\s*#[^\n]*\n+/, "")} tone="site" />

        {article.slug === "contact-us" && (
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
}

/** Related list for a portal article: same-section siblings first, then
 *  the rest of the portal's articles, capped at six (the reference cap). */
export function portalRelated(
  all: HCArticleMeta[],
  article: HCArticleMeta,
): HCArticleMeta[] {
  const siblings = all.filter(
    (a) => a.sectionSlug === article.sectionSlug && a.slug !== article.slug,
  );
  const rest = all.filter(
    (a) => a.sectionSlug !== article.sectionSlug && a.slug !== article.slug,
  );
  return [...siblings, ...rest].slice(0, 6);
}
