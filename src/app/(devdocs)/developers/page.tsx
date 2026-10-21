import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Blocks,
  BookOpen,
  Code2,
  Compass,
  LifeBuoy,
  Plug,
  Scale,
  ShieldCheck,
  Webhook,
} from "lucide-react";
import { devdocsStats } from "@/lib/devdocs/data";

export const metadata: Metadata = {
  title: "Developer Platform",
  description:
    "Public APIs, integration guides and legal terms for third parties building on Pawz Shop.",
};

const SECTION_CARDS: Record<
  string,
  { icon: typeof Compass; desc: string }
> = {
  "getting-started": {
    icon: Compass,
    desc: "The first run of the developer guide: accounts, keys and your first request.",
  },
  guides: {
    icon: BookOpen,
    desc: "The integration guides by area: catalog, orders, fulfillment, payments and the rest of the sale.",
  },
  "api-reference": {
    icon: Code2,
    desc: "Every public endpoint with request and response schemas.",
  },
  sdks: {
    icon: Blocks,
    desc: "The official SDKs and client libraries, with installation and usage.",
  },
  integrations: {
    icon: Plug,
    desc: "Connecting external systems: feeds, bulk data, providers and program integrations.",
  },
  webhooks: {
    icon: Webhook,
    desc: "Event payloads, signatures, retries and delivery behavior.",
  },
  security: {
    icon: ShieldCheck,
    desc: "Security and compliance requirements for building on the platform.",
  },
  "developer-resources": {
    icon: LifeBuoy,
    desc: "Troubleshooting, API policies, email architecture and agent tooling.",
  },
};

export default async function DeveloperDocsHome() {
  const stats = await devdocsStats();
  const shown = stats.groups.filter((g) => g.count > 0);

  return (
    <div className="w-full">
      <p className="devdocs-label-mono">All About Pawz API · v1</p>
      <h1 className="font-display mt-2 text-4xl font-semibold tracking-tight lg:text-5xl">
        Developer Documentation
      </h1>
      <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
        Everything third parties need to build on Pawz Shop: public
        endpoints, integration guides and the legal terms for API access.
      </p>

      <dl className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {shown.map(({ label, count }) => (
          <div key={label} className="border border-border p-4">
            <dt className="devdocs-label-mono">{label}</dt>
            <dd className="font-display mt-1 text-2xl font-semibold">
              {count} {label === "API Reference" ? "endpoints" : "pages"}
            </dd>
          </div>
        ))}
      </dl>

      <div className="mt-10 grid gap-6 sm:grid-cols-2">
        {shown.map(({ label, slug, count }) => {
          const card = SECTION_CARDS[slug];
          const Icon = card?.icon ?? BookOpen;
          return (
            <Link
              key={slug}
              href={`/developers/${slug}`}
              className="group block border border-border p-6 transition-colors hover:bg-surface"
            >
              <Icon className="size-5 text-muted-foreground" strokeWidth={1.6} />
              <h2 className="font-display mt-3 text-lg font-semibold">{label}</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                {card?.desc ?? `${count} pages.`}
              </p>
              <span className="mt-4 inline-flex items-center gap-1 font-mono text-xs text-muted-foreground transition-transform group-hover:translate-x-1">
                Open <ArrowRight className="size-3" />
              </span>
            </Link>
          );
        })}

        <Link
          href="/legal/developers-partners"
          className="group block border border-border p-6 transition-colors hover:bg-surface"
        >
          <Scale className="size-5 text-muted-foreground" strokeWidth={1.6} />
          <h2 className="font-display mt-3 text-lg font-semibold">Legal</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            The developer and partner terms that govern API access, in the Legal Center.
          </p>
          <span className="mt-4 inline-flex items-center gap-1 font-mono text-xs text-muted-foreground transition-transform group-hover:translate-x-1">
            Open <ArrowRight className="size-3" />
          </span>
        </Link>
      </div>
    </div>
  );
}
