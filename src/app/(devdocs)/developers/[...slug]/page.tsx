import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { devdocsAll, devdocsArticle, devdocsPrevNext, devdocsSection } from "@/lib/devdocs/data";
import { Markdown } from "@/components/devdocs/Markdown";
import { DocsPager } from "@/components/devdocs/DocsPager";

type Params = { slug: string[] };

function resolve(segments: string[]): { group: string; slug?: string } | null {
  if (!segments.length || segments.length > 2) return null;
  const [group, slug] = segments;
  return { group, slug };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const { slug } = await params;
  const parts = resolve(slug ?? []);
  if (!parts) return { title: "Not found" };
  if (parts.slug) {
    const article = await devdocsArticle(parts.group, parts.slug);
    return article ? { title: article.title } : { title: "Not found" };
  }
  const section = await devdocsSection(parts.group);
  return section ? { title: parts.group } : { title: "Not found" };
}

export default async function DeveloperDocsPage({ params }: { params: Promise<Params> }) {
  const { slug } = await params;
  const parts = resolve(slug ?? []);
  if (!parts) notFound();

  // Article: group + slug.
  if (parts.slug) {
    const article = await devdocsArticle(parts.group, parts.slug);
    if (!article) notFound();
    const { prev, next } = await devdocsPrevNext(article);

    return (
      <div className="w-full">
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-1 font-mono text-[11px] text-muted-foreground"
        >
          <Link href="/developers" className="hover:text-foreground">
            Docs
          </Link>
          <ChevronRight className="size-3" />
          <Link href={`/developers/${parts.group}`} className="hover:text-foreground">
            {article.group}
          </Link>
        </nav>

        <div className="mt-6 flex flex-wrap items-start justify-between gap-4">
          <h1 className="font-display text-3xl font-semibold tracking-tight lg:text-4xl">
            {article.title}
          </h1>
          <a
            href={`/api/devdocs/download?path=${encodeURIComponent(article.href)}`}
            download
            className="shrink-0 border border-border px-3.5 py-2 font-mono text-xs text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
          >
            Download JSON
          </a>
        </div>

        <div className="mt-6">
          <Markdown>{article.body.replace(/^\s*#[^\n]*\n+/, "")}</Markdown>
        </div>

        <DocsPager
          prev={prev ? { label: prev.title, href: prev.href } : undefined}
          next={next ? { label: next.title, href: next.href } : undefined}
        />
      </div>
    );
  }

  // Section landing: group index.
  const articles = await devdocsSection(parts.group);
  if (!articles || !articles.length) notFound();
  const label = articles[0].group;

  return (
    <div className="w-full">
      <nav
        aria-label="Breadcrumb"
        className="flex flex-wrap items-center gap-1 font-mono text-[11px] text-muted-foreground"
      >
        <Link href="/developers" className="hover:text-foreground">
          Docs
        </Link>
        <ChevronRight className="size-3" />
        <span className="text-foreground">{label}</span>
      </nav>

      <h1 className="font-display mt-6 text-3xl font-semibold tracking-tight lg:text-4xl">
        {label}
      </h1>
      <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
        {articles.length} page{articles.length === 1 ? "" : "s"}, in reading order.
      </p>

      <div className="mt-10 grid gap-px border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
        {articles.map((a) => (
          <Link
            key={a.href}
            href={a.href}
            className="group flex min-w-0 flex-col justify-between bg-card p-6 transition-colors hover:bg-surface"
          >
            <span className="text-[15px] font-medium leading-snug text-foreground">
              {a.title}
            </span>
            <span className="mt-4 inline-flex items-center gap-1 font-mono text-xs text-muted-foreground transition-transform group-hover:translate-x-1">
              Read <ChevronRight className="size-3" />
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
