import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, BookOpen, ChevronRight } from "lucide-react";
import { hcCustomerPortalDocs } from "@/lib/help-center/data";

export const metadata: Metadata = {
  title: "Portal Guides | Support | All About Pawz",
  description:
    "How-to guides for using the Pet Parent portal: orders, appointments, pets, memberships and account settings.",
};

// Portal Guides live INSIDE the customer portal, under Support: the owner's
// separation. The public Help Center never surfaces them.
export default function CustomerPortalDocsPage() {
  const docs = hcCustomerPortalDocs();

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-muted-foreground">
        <Link href="/customer/support" className="flex items-center gap-1 hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" /> Support
        </Link>
        <ChevronRight className="h-3 w-3" />
        <span className="text-foreground">Portal Guides</span>
      </nav>

      <div className="mt-6">
        <h1 className="text-3xl font-semibold tracking-tight">Portal Guides</h1>
        <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
          How-to guides for everything in your portal: orders and deliveries,
          appointments, pets, memberships, invoices and account settings.
        </p>
      </div>

      <div className="mt-8 divide-y divide-border border-y border-border">
        {docs.map((d) => (
          <Link
            key={d.slug}
            href={`/customer/support/docs/${d.slug}`}
            className="group flex w-full items-center justify-between gap-4 py-4 text-left"
          >
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold text-foreground transition-colors group-hover:text-primary">
                {d.title}
              </span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
          </Link>
        ))}
        {!docs.length && (
          <div className="flex flex-col items-center gap-2 py-12 text-center">
            <BookOpen className="h-8 w-8 text-muted-foreground/40" strokeWidth={1.6} />
            <p className="text-sm text-muted-foreground">No guides published yet.</p>
          </div>
        )}
      </div>
    </div>
  );
}
