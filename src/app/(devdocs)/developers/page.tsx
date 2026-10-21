import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpen, Code2, Compass, Scale } from "lucide-react";
import { devdocsStats } from "@/lib/devdocs/data";

export const metadata: Metadata = {
  title: "Developer Platform",
  description:
    "Public APIs, integration guides and legal terms for third parties building on Pawz Shop.",
};

export default function DeveloperDocsHome() {
  const stats = devdocsStats();

  const cards = [
    {
      href: "/developers/getting-started",
      icon: Compass,
      title: "Getting Started",
      desc: "The first run of the developer guide: accounts, keys and your first request.",
    },
    {
      href: "/developers/guides",
      icon: BookOpen,
      title: "Guides",
      desc: "The full developer guide: conventions, webhooks, error handling and operations.",
    },
    {
      href: "/developers/api-reference",
      icon: Code2,
      title: "API Reference",
      desc: "Every public endpoint with request and response schemas.",
    },
    {
      href: "/developers/legal",
      icon: Scale,
      title: "Legal",
      desc: "The developer and partner terms that govern API access.",
    },
  ];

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
        {[
          ["Getting Started", `${stats.gettingStarted} pages`],
          ["Guides", `${stats.guides} pages`],
          ["API Reference", `${stats.apiReference} endpoints`],
          ["Legal", `${stats.legal} terms`],
        ].map(([label, value]) => (
          <div key={label} className="border border-border p-4">
            <dt className="devdocs-label-mono">{label}</dt>
            <dd className="font-display mt-1 text-2xl font-semibold">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-10 grid gap-6 sm:grid-cols-2">
        {cards.map(({ href, icon: Icon, title, desc }) => (
          <Link
            key={href}
            href={href}
            className="group block border border-border p-6 transition-colors hover:bg-surface"
          >
            <Icon className="size-5 text-muted-foreground" strokeWidth={1.6} />
            <h2 className="font-display mt-3 text-lg font-semibold">{title}</h2>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{desc}</p>
            <span className="mt-4 inline-flex items-center gap-1 font-mono text-xs text-muted-foreground transition-transform group-hover:translate-x-1">
              Open <ArrowRight className="size-3" />
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
