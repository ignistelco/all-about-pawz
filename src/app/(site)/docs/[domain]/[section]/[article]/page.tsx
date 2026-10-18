import type { Metadata } from "next";
import DocumentCenter from "@/components/site/document-center";
import { docsCenterData, libraryDocBySlug } from "@/lib/library/reading";
import { SITE_URL } from "@/lib/site-url";

interface Params { domain: string; section: string; article: string }

// GET /docs/[domain]/[section]/[article] — shareable deep link to one article.
// Metadata and content resolve from the compiled library bundle, not the
// database (owner ruling 2026-10-18: document reading is code).
export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { domain, section, article } = await params;
  const a = libraryDocBySlug(article);
  const found = a && a.domain === domain ? a : undefined;
  return {
    title: found ? `${found.title} | Help Center | All About Pawz` : "Help Center | All About Pawz",
    description: found
      ? `${found.number} — ${found.title}`
      : "Guides and help for every All About Pawz audience.",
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
      data={docsCenterData(domain)}
    />
  );
}
