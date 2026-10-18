import type { Metadata } from "next";
import DocumentCenter from "@/components/site/document-center";
import { DOCS_DOMAINS, docsCenterData } from "@/lib/library/reading";
import { SITE_URL } from "@/lib/site-url";

export const metadata: Metadata = {
  title: "Help Center | All About Pawz",
  description:
    "Guides and help for every All About Pawz audience — appointments, orders, your account, accessibility, and how to reach us, in one searchable home.",
  alternates: { canonical: `${SITE_URL}/docs` },
};

// GET /docs?domain=help — the domain tab is preselectable via query string.
// Content is compiled from the document library bundle and passed as props:
// reading is code, never a runtime database fetch (owner ruling 2026-10-18).
export default async function DocsPage({
  searchParams,
}: {
  searchParams: Promise<{ domain?: string }>;
}) {
  const sp = await searchParams;
  const requested = typeof sp?.domain === "string" ? sp.domain : undefined;
  const initialDomain =
    requested && DOCS_DOMAINS.some((d) => d.slug === requested) ? requested : "help";
  return <DocumentCenter initialDomain={initialDomain} data={docsCenterData(initialDomain)} />;
}
