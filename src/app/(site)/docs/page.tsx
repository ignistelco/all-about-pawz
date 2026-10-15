import type { Metadata } from "next";
import DocumentCenter from "@/components/site/document-center";
import { SITE_URL } from "@/lib/site-url";

export const metadata: Metadata = {
  title: "Help Center | All About Pawz",
  description:
    "Guides and help for every All About Pawz audience — appointments, orders, your account, accessibility, and how to reach us, in one searchable home.",
  alternates: { canonical: `${SITE_URL}/docs` },
};

// GET /docs?domain=help — the domain tab is preselectable via query string.
export default async function DocsPage({
  searchParams,
}: {
  searchParams: Promise<{ domain?: string }>;
}) {
  const sp = await searchParams;
  const initialDomain = typeof sp?.domain === "string" ? sp.domain : undefined;
  return <DocumentCenter initialDomain={initialDomain} />;
}
