import type { Metadata } from "next";
import { ArrowRight, ArrowUpRight, LogIn, ShieldCheck } from "lucide-react";
import { HC_CENTER_GROUPS, articleMode, hcViewData } from "@/lib/help-center/data";
import { PortalFrame } from "@/components/help-center/portal-frame";
import { HCBreadcrumb, HCSectionGrid } from "@/components/help-center/views";
import { NavLink } from "@/components/help-center/nav-link";

export const metadata: Metadata = {
  title: "Staff Operations | All About Pawz",
  description:
    "Back-of-house guides for the All About Pawz team: POS, CRM, accounting, settings, CMS and AI operations.",
  alternates: { canonical: "/docs/staff" },
};

export default function StaffOperationsHome() {
  const view = hcViewData("staff");
  const groups = HC_CENTER_GROUPS.staff;

  const byGroup = groups.map((group) => ({
    ...group,
    sections: view.sections.filter((s) => s.domainSlug === group.domainSlug),
  }));

  return (
    <main>
      <PortalFrame mode="staff" groups={groups} sections={view.sections} articles={view.articles}>
        <HCBreadcrumb items={[{ label: "Home", href: "/" }, { label: "Staff Operations" }]} />

        {/* Hero */}
        <div className="mt-6 max-w-3xl">
          <p className="text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-accent">
            For the All About Pawz team
          </p>
          <h1 className="hc-display mt-3 text-5xl leading-[0.95] tracking-wide text-foreground sm:text-6xl">
            Staff Operations
          </h1>
          <p className="mt-5 text-lg leading-relaxed text-muted-foreground">
            Back-of-house guides and internal policies for employees: point of
            sale, CRM, accounting, organization settings, CMS and AI
            operations, plus the staff-scoped legal instruments.
          </p>
          <p className="mt-2 text-xs uppercase tracking-widest text-muted-foreground">
            {view.articles.length} staff guides and policies
          </p>
        </div>

        {/* Employee portal CTA */}
        <div className="mt-7 max-w-3xl border border-accent/40 bg-accent/10 p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="flex items-center gap-2.5 text-sm text-foreground">
              <ShieldCheck className="h-5 w-5 shrink-0 text-accent" strokeWidth={1.6} />
              Operational tools live behind the Employee Portal sign-in.
            </p>
            <NavLink
              href="/employee"
              className="flex items-center gap-2 bg-accent px-4 py-2 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-accent-foreground transition-colors hover:bg-accent/90"
            >
              <LogIn className="h-3.5 w-3.5" /> Sign in
            </NavLink>
          </div>
        </div>

        {/* Group overviews */}
        <div className="mt-14 space-y-12">
          {byGroup.map((group) => {
            if (!group.sections.length) return null;
            const groupArticles = view.articles.filter(
              (a) =>
                a.domainSlug === group.domainSlug &&
                articleMode(a.audience) === "staff",
            );
            return (
              <section key={group.domainSlug}>
                <div className="flex items-end justify-between border-b border-border pb-3">
                  <div>
                    <h2 className="hc-display text-3xl tracking-wide text-foreground">{group.label}</h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {groupArticles.length} article{groupArticles.length === 1 ? "" : "s"}
                    </p>
                  </div>
                </div>
                <div className="mt-5">
                  <HCSectionGrid sections={group.sections} articles={view.articles} />
                </div>
              </section>
            );
          })}
        </div>

        {/* Staff policies note */}
        <div className="mt-14 max-w-3xl border border-border bg-card p-6">
          <h3 className="hc-display text-xl tracking-wide text-foreground">Why a separate surface?</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            The public Help Center carries the buyer, seller, brand, franchise,
            vet, pharmacy and groomer guides. Employee and internal
            instruments live here: their own navigation, their own audience,
            and the Employee Portal one click away. Admin guides live inside
            the admin portal.
          </p>
          <NavLink
            href="/docs"
            className="mt-4 flex items-center gap-1 text-sm font-semibold text-accent hover:underline"
          >
            Visit the public Help Center <ArrowUpRight className="h-4 w-4" />
          </NavLink>
        </div>
      </PortalFrame>
    </main>
  );
}
