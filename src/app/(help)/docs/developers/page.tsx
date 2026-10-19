import type { Metadata } from "next";
import { ArrowRight, ArrowUpRight, BookOpen, Code2, KeyRound } from "lucide-react";
import { HC_CENTER_GROUPS, articleMode, hcViewData } from "@/lib/help-center/data";
import { PortalFrame } from "@/components/help-center/portal-frame";
import { HCBreadcrumb } from "@/components/help-center/views";
import { NavLink } from "@/components/help-center/nav-link";
import { hcArticleHref, hcSectionHref } from "@/components/help-center/text";

export const metadata: Metadata = {
  title: "Developer Platform | All About Pawz",
  description:
    "Public APIs, the developer guide and legal terms for third-party integrators building on Pawz Shop.",
  alternates: { canonical: "/docs/developers" },
};

export default function DeveloperPortalHome() {
  const view = hcViewData("developer");
  const groups = HC_CENTER_GROUPS.developer;

  return (
    <main>
      <PortalFrame mode="developer" groups={groups} sections={view.sections} articles={view.articles}>
        <HCBreadcrumb items={[{ label: "Home", href: "/" }, { label: "Developer Platform" }]} />

        {/* Hero */}
        <div className="mt-6 max-w-3xl">
          <p className="text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-accent">
            Third-party integrator surfaces
          </p>
          <h1 className="hc-display mt-3 text-5xl leading-[0.95] tracking-wide text-foreground sm:text-6xl">
            Developer Platform
          </h1>
          <p className="mt-5 text-lg leading-relaxed text-muted-foreground">
            Public REST endpoints, the developer guide and the legal terms for
            integrators: everything third parties need to build on Pawz Shop.
          </p>
        </div>

        {/* CTA row */}
        <div className="mt-7 flex flex-wrap gap-3">
          <NavLink
            href={hcSectionHref("api", "api-reference", "developers")}
            className="flex items-center gap-2 bg-accent px-5 py-2.5 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-accent-foreground transition-colors hover:bg-accent/90"
          >
            <BookOpen className="h-4 w-4" /> Read the API Reference
          </NavLink>
          <NavLink
            href={hcSectionHref("api", "developer-guide", "developers")}
            className="flex items-center gap-2 border border-border bg-card px-5 py-2.5 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-foreground transition-colors hover:border-accent/50 hover:bg-secondary"
          >
            <Code2 className="h-4 w-4" /> Developer Guide
          </NavLink>
        </div>

        {/* Quick start */}
        <div className="mt-12 max-w-3xl">
          <p className="text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
            Quick start
          </p>
          <pre className="mt-3 overflow-x-auto rounded-sm border border-border bg-ink p-5 font-mono text-sm leading-relaxed text-on-dark-muted">
            <code>{`# Authenticate every request with your issued credential
export PAWZ_KEY="pawz_live_…"

# Read the catalog
curl https://api.aapawz.com/v1/catalog \\
  -H "Authorization: Bearer $PAWZ_KEY"

# Webhooks: subscribe once, receive every event
curl -X POST https://api.aapawz.com/v1/webhooks \\
  -H "Authorization: Bearer $PAWZ_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{ "topic": "order.fulfilled", "endpoint": "https://example.com/hook" }'`}</code>
          </pre>
        </div>

        {/* Section overviews */}
        <div className="mt-16 space-y-12">
          {groups.map((group) => {
            const sections = view.sections.filter((s) => s.domainSlug === group.domainSlug);
            if (!sections.length) return null;
            return sections.map((s) => {
              const articles = view.articles.filter(
                (a) =>
                  a.domainSlug === s.domainSlug &&
                  a.sectionSlug === s.slug &&
                  articleMode(a.audience) === "developer",
              );
              return (
                <section key={`${s.domainSlug}/${s.slug}`}>
                  <div className="flex items-end justify-between border-b border-border pb-3">
                    <div>
                      <h2 className="hc-display text-3xl tracking-wide text-foreground">{s.title}</h2>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {articles.length} article{articles.length === 1 ? "" : "s"}
                      </p>
                    </div>
                    <NavLink
                      href={hcSectionHref(s.domainSlug, s.slug, "developers")}
                      className="flex items-center gap-1 text-xs uppercase tracking-widest text-accent hover:underline"
                    >
                      View all <ArrowRight className="h-3.5 w-3.5" />
                    </NavLink>
                  </div>
                  <div className="mt-5 grid gap-px border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
                    {articles.slice(0, 6).map((a) => (
                      <NavLink
                        key={a.slug}
                        href={hcArticleHref(a)}
                        className="group flex flex-col justify-between bg-card p-5 transition-colors hover:bg-secondary"
                      >
                        <span className="flex items-baseline gap-2">
                          <span className="font-mono text-[11px] font-semibold text-accent">{a.number}</span>
                          <span className="hc-display text-xl tracking-wide text-foreground">{a.title}</span>
                        </span>
                        <span className="mt-4 flex items-center gap-1 text-[0.62rem] uppercase tracking-widest text-muted-foreground transition-colors group-hover:text-accent">
                          Explore <ArrowUpRight className="h-3 w-3" />
                        </span>
                      </NavLink>
                    ))}
                  </div>
                </section>
              );
            });
          })}
        </div>

        {/* Keys note */}
        <div className="mt-14 max-w-3xl border border-border bg-card p-6">
          <div className="flex items-start gap-4">
            <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-accent" strokeWidth={1.6} />
            <div>
              <h3 className="hc-display text-xl tracking-wide text-foreground">API credentials</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                API access uses issued credentials per integrator. The
                authentication model, scopes and rotation rules are covered in
                the guide: start with Authentication Endpoints.
              </p>
              <div className="mt-4 flex flex-wrap gap-4">
                <NavLink
                  href="/docs/api/api-reference/authentication-endpoints"
                  className="flex items-center gap-1 text-sm font-semibold text-accent hover:underline"
                >
                  Read the docs <ArrowRight className="h-4 w-4" />
                </NavLink>
                <NavLink
                  href="/docs/legal/developers-partners"
                  className="flex items-center gap-1 text-sm font-semibold text-accent hover:underline"
                >
                  Legal for developers <ArrowRight className="h-4 w-4" />
                </NavLink>
              </div>
            </div>
          </div>
        </div>
      </PortalFrame>
    </main>
  );
}
