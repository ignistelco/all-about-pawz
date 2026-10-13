import type { Metadata } from "next";
import DocumentCenter from "@/components/site/document-center";
import { getArticleForMetadata } from "@/lib/docs-center";
import { SITE_URL } from "@/lib/site-url";

interface Params { domain: string; section: string; article: string }

// GET /docs/[domain]/[section]/[article] — shareable deep link to one article.
export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { domain, section, article } = await params;
  const a = await getArticleForMetadata(article).catch(() => null);
  return {
    title: a ? `${a.title} | Document Center | All About Pawz` : "Document Center | All About Pawz",
    description: a
      ? `${a.number ? `${a.number} — ` : ""}${a.title}`
      : "API reference, legal policies, help centers, and back-of-house guides.",
    alternates: { canonical: `${SITE_URL}/docs/${domain}/${section}/${article}` },
  };
}

export default async function DocArticlePage({ params }: { params: Promise<Params> }) {
  const { domain, section, article } = await params;
  return (
    <DocumentCenter
      initialDomain={domain}
      initialSectionSlug={section}
      initialArticleSlug={article}
    />
  );
}
