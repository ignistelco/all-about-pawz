import type { Metadata } from "next";
import Link from "next/link";
import { partnerPortalData } from "@/lib/help-center/data";
import { PARTNER_PORTALS } from "@/components/help-center/text";
import { PartnerSidebar } from "@/components/help-center/partner-sidebar";
import { HCBreadcrumb, HCArticleList, HCNotFound } from "@/components/help-center/views";
import { SITE_URL } from "@/lib/site-url";

type Params = { portal: string };

const INTROS: Record<string, string> = {
  sellers: "Seller onboarding, listings, inventory, orders, returns, and standards.",
  "veterinary-pharmacy":
    "Getting started, integrations, services, prescriptions, and compliance for veterinary and pharmacy partners.",
  grooming: "Services, booking, operations, and standards for grooming partners.",
  "brands-manufacturers":
    "Brand management, catalog, inventory, analytics, and integrations for brands and manufacturers.",
};

export function portalMeta(portal: string) {
  return PARTNER_PORTALS.find((p) => p.slug === portal) ?? null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const { portal } = await params;
  const meta = portalMeta(portal);
  return {
    title: meta ? `${meta.label} | Partner U | All About Pawz` : "Partner U | All About Pawz",
    description: meta ? INTROS[portal] : "Education and operating guides for All About Pawz partners.",
    alternates: { canonical: `${SITE_URL}/partner-u/${portal}` },
  };
}

export function PartnerTopNav({ active }: { active: string }) {
  return (
    <nav
      aria-label="Partner U portals"
      className="mb-8 flex flex-wrap gap-x-7 gap-y-2 border-b border-border pb-4 text-[0.68rem] font-semibold uppercase tracking-[0.18em]"
    >
      {PARTNER_PORTALS.map((p) => (
        <Link
          key={p.slug}
          href={`/partner-u/${p.slug}`}
          className={p.slug === active ? "text-accent" : "text-muted-foreground hover:text-foreground"}
        >
          {p.label}
        </Link>
      ))}
    </nav>
  );
}

export default async function PartnerPortalPage({ params }: { params: Promise<Params> }) {
  const { portal } = await params;
  const meta = portalMeta(portal);
  if (!meta) {
    return (
      <main className="w-full px-6 py-10 lg:px-10">
        <HCNotFound />
      </main>
    );
  }
  const { groups } = partnerPortalData(portal);

  return (
    <main className="w-full px-6 py-10 lg:px-10">
      <PartnerTopNav active={portal} />
      <div className="grid gap-10 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <PartnerSidebar portal={portal} portalLabel={meta.label} groups={groups} />
        <div className="min-w-0">
          <HCBreadcrumb
            items={[
              { label: "Home", href: "/" },
              { label: "Partner U", href: "/partner-u" },
              { label: meta.label },
            ]}
          />
          <h1 className="hc-display mt-6 max-w-3xl text-4xl leading-[0.95] tracking-wide text-foreground sm:text-5xl">
            {meta.label}
          </h1>
          <p className="mt-4 max-w-2xl text-muted-foreground">{INTROS[portal]}</p>

          {groups.map((g) => (
            <section key={g.slug} className="mt-12">
              <h2 className="hc-display text-2xl text-foreground">
                <Link href={`/partner-u/${portal}/${g.slug}`} className="hover:text-accent">
                  {g.title}
                </Link>
              </h2>
              {g.articles.length > 0 ? (
                <div className="mt-4">
                  <HCArticleList articles={g.articles} />
                </div>
              ) : (
                <p className="mt-3 text-sm text-muted-foreground">
                  No guides published in this section yet.
                </p>
              )}
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
