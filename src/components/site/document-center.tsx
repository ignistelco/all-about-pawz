"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronRight,
  Search,
  Info,
  FileText,
  ArrowLeft,
  ExternalLink,
  BookOpen,
  Layers,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import { ContactForm } from "@/components/site/islands/contact-form";
import { DocumentBody, DocumentToc } from "@/components/documents/document-body";

// ---------------------------------------------------------------------------
// Document Center — public enterprise UI.
// Domain tabs · role switcher · collapsible parent/child sidebar · search ·
// shareable deep-link article URLs (/docs/[domain]/[section]/[article]).
// Reads /api/docs/*; degrades to honest empty states when the doc_* tables
// don't exist yet. Only status='published' articles are served by the API.
// ---------------------------------------------------------------------------

interface DocDomain { id: string; number: string; title: string; slug: string; description: string | null; sort: number }
interface DocSection { id: string; domain_id: string | null; parent_id: string | null; number: string; title: string; slug: string; description: string | null; sort: number }
interface DocAudience { id: string; slug: string; label: string; sort: number }
interface DocArticle {
  id: string; section_id: string | null; number: string | null; title: string; slug: string;
  audience_slug: string; content_type: "article" | "tooltip"; status: string;
  body: string | null; keywords: string | null; portal_link: string | null; sort: number;
  published_at: string | null;
  section_number?: string; section_title?: string; section_slug?: string; domain_slug?: string; domain_title?: string;
}

const DOMAIN_FALLBACK: DocDomain[] = [
  { id: "api", number: "1", title: "API Development", slug: "api", description: "Reference and developer guides for building on Pawz Shop.", sort: 10 },
  { id: "legal", number: "2", title: "Legal Policies", slug: "legal", description: "Binding, versioned policies by audience.", sort: 20 },
  { id: "help", number: "3", title: "Help Centers", slug: "help", description: "Operational help by portal and audience.", sort: 30 },
  { id: "operations", number: "4", title: "Back-of-House Operations Help", slug: "operations", description: "POS, CRM, accounting, settings, CMS, and AI Ops help.", sort: 40 },
];

const AUDIENCE_FALLBACK: DocAudience[] = [
  { id: "buyer", slug: "buyer", label: "Buyer", sort: 10 },
  { id: "seller", slug: "seller", label: "Seller", sort: 20 },
  { id: "brand", slug: "brand", label: "Brand Partner", sort: 30 },
  { id: "manufacturer", slug: "manufacturer", label: "Manufacturer", sort: 40 },
  { id: "franchise", slug: "franchise", label: "Franchisee", sort: 50 },
  { id: "vet", slug: "vet", label: "Veterinarian", sort: 60 },
  { id: "pharmacy", slug: "pharmacy", label: "Pharmacy", sort: 70 },
  { id: "groomer", slug: "groomer", label: "Groomer & Pet Services", sort: 80 },
  { id: "employee", slug: "employee", label: "Employee", sort: 90 },
  { id: "admin", slug: "admin", label: "Admin", sort: 100 },
  { id: "developer", slug: "developer", label: "Developer & Partner", sort: 110 },
  { id: "internal", slug: "internal", label: "Internal", sort: 120 },
];

/** Sensible role default per domain. */
const DOMAIN_DEFAULT_AUDIENCE: Record<string, string> = {
  api: "developer",
  legal: "buyer",
  help: "buyer",
  operations: "employee",
};

async function getJSON<T>(url: string): Promise<T[]> {
  try {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) return [];
    const j = await r.json().catch(() => ({}));
    return Array.isArray(j.data) ? j.data : [];
  } catch {
    return [];
  }
}

const md: Record<string, any> = {
  h1: ({ node, ...p }: any) => <h1 className="mb-3 mt-7 text-2xl font-bold text-stone-900" {...p} />,
  h2: ({ node, ...p }: any) => <h2 className="mb-2 mt-6 text-xl font-bold text-stone-900" {...p} />,
  h3: ({ node, ...p }: any) => <h3 className="mb-2 mt-5 text-lg font-semibold text-stone-900" {...p} />,
  h4: ({ node, ...p }: any) => <h4 className="mb-1 mt-4 text-base font-semibold text-stone-900" {...p} />,
  p: ({ node, ...p }: any) => <p className="my-3 break-words text-[15px] leading-relaxed text-stone-700" {...p} />,
  ul: ({ node, ...p }: any) => <ul className="my-3 list-disc space-y-1.5 pl-6 text-stone-700" {...p} />,
  ol: ({ node, ...p }: any) => <ol className="my-3 list-decimal space-y-1.5 pl-6 text-stone-700" {...p} />,
  li: ({ node, ...p }: any) => <li className="break-words text-[15px] leading-relaxed" {...p} />,
  a: ({ node, ...p }: any) => <a className="break-words font-medium text-orange-600 underline decoration-orange-200 underline-offset-2 hover:text-orange-700" {...p} />,
  img: ({ node, ...p }: any) => <img className="h-auto max-w-full" {...p} alt={p.alt || ""} />,
  strong: ({ node, ...p }: any) => <strong className="font-semibold text-stone-900" {...p} />,
  blockquote: ({ node, ...p }: any) => <blockquote className="my-4 border-l-4 border-orange-200 pl-4 italic text-stone-600" {...p} />,
  code: ({ node, inline, ...p }: any) =>
    inline ? (
      <code className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[13px] text-stone-800" {...p} />
    ) : (
      <code className="font-mono text-[13px]" {...p} />
    ),
  pre: ({ node, ...p }: any) => <pre className="my-4 overflow-x-auto rounded-lg bg-stone-900 p-4 text-stone-100" {...p} />,
};

type View =
  | { kind: "domain" }
  | { kind: "section"; sectionId: string }
  | { kind: "article"; slug: string }
  | { kind: "missing" };

interface Props {
  initialDomain?: string;
  initialSectionSlug?: string;
  initialArticleSlug?: string;
}

interface SectionNode {
  section: DocSection;
  children: SectionNode[];
  articles: DocArticle[]; // content_type = 'article'
  tips: DocArticle[];     // content_type = 'tooltip'
}

const numSort = (x: DocArticle, y: DocArticle) =>
  (x.sort - y.sort) ||
  (x.number || "").localeCompare(y.number || "", undefined, { numeric: true }) ||
  x.title.localeCompare(y.title);

/** Nest doc_sections recursively via parent_id (no depth limit). */
function buildForest(sections: DocSection[], scoped: DocArticle[]): SectionNode[] {
  const byId = new Map<string, SectionNode>();
  for (const s of sections) {
    const inSection = scoped.filter((a) => a.section_id === s.id);
    byId.set(s.id, {
      section: s,
      children: [],
      articles: inSection.filter((a) => a.content_type !== "tooltip").sort(numSort),
      tips: inSection.filter((a) => a.content_type === "tooltip").sort(numSort),
    });
  }
  const roots: SectionNode[] = [];
  for (const node of byId.values()) {
    const parent = node.section.parent_id ? byId.get(node.section.parent_id) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const sortNodes = (ns: SectionNode[]) => {
    ns.sort(
      (a, b) =>
        a.section.sort - b.section.sort ||
        a.section.number.localeCompare(b.section.number, undefined, { numeric: true }),
    );
    ns.forEach((n) => sortNodes(n.children));
  };
  sortNodes(roots);
  return roots;
}

/** All descendant articles of a node (for counts and previews). */
function descendantArticles(node: SectionNode): DocArticle[] {
  const out = [...node.articles];
  for (const c of node.children) out.push(...descendantArticles(c));
  return out;
}

export default function DocumentCenter({ initialDomain, initialSectionSlug, initialArticleSlug }: Props) {
  const router = useRouter();
  const [domains, setDomains] = useState<DocDomain[]>(DOMAIN_FALLBACK);
  const [audiences, setAudiences] = useState<DocAudience[]>(AUDIENCE_FALLBACK);
  const [sections, setSections] = useState<DocSection[]>([]);
  const [articles, setArticles] = useState<DocArticle[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeDomain, setActiveDomain] = useState<string>(initialDomain || "help");
  const [audience, setAudience] = useState<string>(DOMAIN_DEFAULT_AUDIENCE[initialDomain || "help"] || "buyer");
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>(
    initialArticleSlug ? { kind: "article", slug: initialArticleSlug } : { kind: "domain" },
  );
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [openTips, setOpenTips] = useState<Set<string>>(new Set());

  // -- load domains + audiences once -----------------------------------------
  useEffect(() => {
    let live = true;
    (async () => {
      const [d, a] = await Promise.all([getJSON<DocDomain>("/api/docs/domains"), getJSON<DocAudience>("/api/docs/audiences")]);
      if (!live) return;
      if (d.length) setDomains(d);
      if (a.length) setAudiences(a);
    })();
    return () => { live = false; };
  }, []);

  // -- load sections + articles when the domain changes -----------------------
  useEffect(() => {
    let live = true;
    setLoading(true);
    setView((v) => (initialArticleSlug ? v : { kind: "domain" }));
    (async () => {
      const [s, ar] = await Promise.all([
        getJSON<DocSection>(`/api/docs/sections?domain=${encodeURIComponent(activeDomain)}`),
        getJSON<DocArticle>(`/api/docs/articles?domain=${encodeURIComponent(activeDomain)}`),
      ]);
      if (!live) return;
      // Attach section metadata to articles for breadcrumbs/deep links.
      const byId = new Map(s.map((x) => [x.id, x]));
      setSections(s);
      setArticles(ar.map((a) => {
        const sec = a.section_id ? byId.get(a.section_id) : undefined;
        return { ...a, section_number: sec?.number, section_title: sec?.title, section_slug: sec?.slug, domain_slug: activeDomain };
      }));
      setLoading(false);
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDomain]);

  // -- resolve the initial deep link once data arrives -------------------------
  useEffect(() => {
    if (!initialArticleSlug || loading) return;
    const found = articles.find((a) => a.slug === initialArticleSlug && a.content_type === "article");
    if (found) {
      setView({ kind: "article", slug: found.slug });
      if (found.audience_slug) setAudience(found.audience_slug);
      // Expand the whole ancestor chain of the article's section.
      const chain: string[] = [];
      let cur = sections.find((s) => s.id === found.section_id);
      const guard = new Set<string>();
      while (cur && !guard.has(cur.id)) {
        guard.add(cur.id);
        chain.push(cur.id);
        cur = sections.find((s) => s.id === cur!.parent_id);
      }
      setExpanded(new Set(chain));
    } else if (articles.length || sections.length) {
      setView({ kind: "missing" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, initialArticleSlug]);

  const switchDomain = (slug: string) => {
    setActiveDomain(slug);
    setAudience(DOMAIN_DEFAULT_AUDIENCE[slug] || "buyer");
    setQuery("");
    setExpanded(new Set());
    setView({ kind: "domain" });
  };

  // -- audience-filtered articles ----------------------------------------------
  const scoped = useMemo(
    () => articles.filter((a) => a.audience_slug === audience),
    [articles, audience],
  );

  // -- sidebar forest: sections nested recursively via parent_id --------------
  const forest: SectionNode[] = useMemo(
    () => buildForest(sections, scoped),
    [sections, scoped],
  );

  const articleHref = useCallback(
    (a: DocArticle) =>
      `/docs/${a.domain_slug || activeDomain}/${a.section_slug || ""}/${a.slug}`,
    [activeDomain],
  );

  const openArticle = useCallback(
    (a: DocArticle) => {
      setQuery("");
      router.push(articleHref(a));
    },
    [router, articleHref],
  );

  const toggle = (set: Set<string>, key: string, apply: (s: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    apply(next);
  };

  // -- search -------------------------------------------------------------------
  const q = query.trim().toLowerCase();
  const searchResults = useMemo(() => {
    if (!q) return null;
    const hits: { article: DocArticle; section?: DocSection }[] = [];
    const seen = new Set<string>();
    for (const a of scoped) {
      const hay = `${a.title} ${a.number || ""} ${a.keywords || ""}`.toLowerCase();
      if (hay.includes(q) && !seen.has(a.id)) {
        seen.add(a.id);
        hits.push({ article: a, section: sections.find((s) => s.id === a.section_id) });
      }
    }
    return hits.slice(0, 60);
  }, [q, scoped, sections]);

  const activeDomainObj = domains.find((d) => d.slug === activeDomain);
  const selectedArticle = view.kind === "article" ? scoped.find((a) => a.slug === view.slug && a.content_type === "article") || articles.find((a) => a.slug === view.slug && a.content_type === "article") : undefined;
  const selectedSection = view.kind === "section" ? sections.find((s) => s.id === view.sectionId) : undefined;
  const articleTips = selectedArticle?.section_id
    ? scoped.filter((a) => a.section_id === selectedArticle.section_id && a.content_type === "tooltip")
    : [];

  const audienceLabel = audiences.find((x) => x.slug === audience)?.label || audience;

  return (
    <div className="min-h-screen w-full bg-white font-sans">
      {/* Hero — full bleed (owner ruling 2026-10-13): edge-to-edge like the
          rest of the site, no boxed max-width container. */}
      <section className="border-b border-stone-200 bg-white">
        <div className="w-full px-5 py-10 sm:px-8 lg:px-12">
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-orange-600">Help Center</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-stone-950 sm:text-4xl">Help Center</h1>
          <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-stone-600">
            Guides and help for every All About Pawz audience — appointments, orders, your account, accessibility, and how to reach us, in one searchable home.
          </p>
          <div className="relative mt-6 max-w-xl">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search articles, sections, keywords…"
              className="w-full rounded-xl border border-stone-300 bg-white py-3 pl-10 pr-4 text-[14px] text-stone-900 placeholder:text-stone-400 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-100"
            />
          </div>
        </div>
      </section>

      {/* Domain tabs + role switcher */}
      <div className="sticky top-0 z-20 border-b border-stone-200 bg-white/95 backdrop-blur">
        <div className="flex w-full flex-wrap items-center gap-3 px-5 py-3 sm:px-8 lg:px-12">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Documentation domains">
            {domains.map((d) => (
              <button
                key={d.slug}
                role="tab"
                aria-selected={d.slug === activeDomain}
                onClick={() => switchDomain(d.slug)}
                className={`rounded-full px-4 py-2 text-[13px] font-semibold transition-colors ${
                  d.slug === activeDomain
                    ? "bg-orange-600 text-white shadow-sm"
                    : "bg-stone-100 text-stone-700 hover:bg-stone-200"
                }`}
              >
                {d.title}
              </button>
            ))}
          </div>
          <label className="ml-auto flex items-center gap-2 text-[13px] text-stone-600">
            <span className="font-medium">Viewing as</span>
            <select
              value={audience}
              onChange={(e) => { setAudience(e.target.value); setView({ kind: "domain" }); }}
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-[13px] font-semibold text-stone-800 focus:border-orange-500 focus:outline-none"
            >
              {audiences.map((a) => (
                <option key={a.slug} value={a.slug}>{a.label}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Main — full bleed grid; the content column is minmax(0,1fr) so no
          article content can force the page wider than the viewport. */}
      <div className="grid w-full gap-6 px-5 py-8 sm:px-8 lg:grid-cols-[320px_minmax(0,1fr)] lg:px-12">
        {/* Sidebar */}
        <aside className="h-fit rounded-xl border border-stone-200 bg-white p-3 lg:sticky lg:top-[76px] lg:max-h-[calc(100vh-100px)] lg:overflow-y-auto">
          <p className="px-2 pb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-stone-400">
            {activeDomainObj?.title || "Contents"}
          </p>
          {loading ? (
            <p className="px-2 py-6 text-[13px] text-stone-500">Loading…</p>
          ) : searchResults ? (
            <div className="space-y-1">
              <p className="px-2 pb-1 text-[12px] text-stone-500">{searchResults.length} result{searchResults.length === 1 ? "" : "s"}</p>
              {searchResults.length === 0 && (
                <p className="px-2 py-4 text-[13px] text-stone-500">No articles match “{query.trim()}”.</p>
              )}
              {searchResults.map(({ article: a, section }) => (
                <button
                  key={a.id}
                  onClick={() => a.content_type === "article" && openArticle(a)}
                  className="flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left hover:bg-stone-50"
                >
                  {a.content_type === "tooltip" ? (
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                  ) : (
                    <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400" />
                  )}
                  <span>
                    <span className="block text-[13px] font-medium leading-snug text-stone-800">
                      {a.number ? <span className="mr-1.5 text-stone-400">{a.number}</span> : null}{a.title}
                    </span>
                    {section && <span className="block text-[11px] text-stone-400">{section.number} · {section.title}</span>}
                  </span>
                </button>
              ))}
            </div>
          ) : forest.length === 0 ? (
            <div className="px-2 py-6">
              <Layers className="h-8 w-8 text-stone-300" />
              <p className="mt-2 text-[13px] font-medium text-stone-700">No articles yet</p>
              <p className="mt-1 text-[12px] leading-relaxed text-stone-500">
                Documentation for this area hasn’t been published yet.
              </p>
            </div>
          ) : (
            <nav className="space-y-0.5" aria-label="Documentation tree">
              {forest.map((node) => (
                <SidebarNode
                  key={node.section.id}
                  node={node}
                  depth={0}
                  expanded={expanded}
                  openTips={openTips}
                  view={view}
                  onToggleSection={(id) => {
                    toggle(expanded, id, setExpanded);
                    setView({ kind: "section", sectionId: id });
                  }}
                  onToggleTip={(id) => toggle(openTips, id, setOpenTips)}
                  onOpenArticle={openArticle}
                />
              ))}
            </nav>
          )}

          {/* Links rail block — the article's links live on the left rail
              (owner ruling 2026-10-15): the portal/PDP link an article
              carries renders here, next to the tree, not buried under the
              article body. */}
          {view.kind === "article" && selectedArticle?.portal_link && (
            <div className="mt-4 border-t border-stone-200 pt-4">
              <p className="px-1 text-[11px] font-bold uppercase tracking-[0.16em] text-stone-500">Linked</p>
              <a
                href={selectedArticle.portal_link}
                className="mt-2 flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-orange-700"
              >
                Open linked page <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}
        </aside>

        {/* Content pane */}
        <main className="min-w-0">
          {view.kind === "missing" || (view.kind === "article" && !loading && !selectedArticle) ? (
            <div className="rounded-xl border border-stone-200 bg-white p-10 text-center">
              <BookOpen className="mx-auto h-10 w-10 text-stone-300" />
              <h2 className="mt-3 text-lg font-bold text-stone-900">Article not found</h2>
              <p className="mx-auto mt-1 max-w-md text-[14px] text-stone-600">
                This link may be outdated, or the article hasn’t been published yet.
              </p>
              <Link href="/docs" className="mt-5 inline-block rounded-full bg-orange-600 px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-orange-700">
                Back to the Help Center
              </Link>
            </div>
          ) : view.kind === "article" && selectedArticle ? (
            <article className="min-w-0">
              <nav className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-stone-500" aria-label="Breadcrumb">
                <Link href="/docs" className="hover:text-orange-600">Help Center</Link>
                <ChevronRight className="h-3.5 w-3.5" />
                <span>{activeDomainObj?.title}</span>
                {selectedArticle.section_number && (
                  <>
                    <ChevronRight className="h-3.5 w-3.5" />
                    <span>{selectedArticle.section_number} · {selectedArticle.section_title}</span>
                  </>
                )}
              </nav>
              <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.16em] text-orange-600">
                {selectedArticle.number || selectedArticle.section_number || "Guide"}
              </p>
              <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-stone-950 sm:text-3xl">{selectedArticle.title}</h1>
              <p className="mt-2 text-[12.5px] text-stone-500">For: {audienceLabel}</p>
              <div className="mt-4 border-t border-stone-100 pt-2">
                {selectedArticle.body ? (
                  <>
                    <DocumentToc body={selectedArticle.body} className="my-4 rounded-lg border border-stone-200 bg-stone-50 px-4 py-3" />
                    <DocumentBody body={selectedArticle.body} tone="portal" />
                  </>
                ) : (
                  <p className="my-4 text-[14px] italic text-stone-500">This article has no body content yet.</p>
                )}
              </div>
              {selectedArticle.slug === "contact-us" && (
                /* The Contact Us article carries the site's working message
                   form — the exact component (and /api/cms/messages wiring)
                   the retired /contact page used. */
                <div className="mt-8">
                  <ContactForm />
                </div>
              )}
              {articleTips.length > 0 && (
                <div className="mt-8 rounded-xl border border-amber-200 bg-amber-50 p-5">
                  <p className="flex items-center gap-2 text-[13px] font-bold text-amber-800">
                    <Info className="h-4 w-4" /> Quick tips
                  </p>
                  <div className="mt-3 space-y-3">
                    {articleTips.map((t) => (
                      <div key={t.id}>
                        <p className="text-[13px] font-semibold text-stone-800">{t.title}</p>
                        {t.body && <div className="mt-1 text-[13px] leading-relaxed text-stone-600"><ReactMarkdown components={md}>{t.body}</ReactMarkdown></div>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </article>
          ) : view.kind === "section" && selectedSection ? (
            <SectionView
              node={findNode(forest, selectedSection.id)}
              section={selectedSection}
              onOpenArticle={openArticle}
              onOpenSection={(id) => { setExpanded((s) => new Set(s).add(id)); setView({ kind: "section", sectionId: id }); }}
            />
          ) : (
            <DomainView
              domain={activeDomainObj}
              forest={forest}
              loading={loading}
              onOpenSection={(id) => { setExpanded((s) => new Set(s).add(id)); setView({ kind: "section", sectionId: id }); }}
            />
          )}
        </main>
      </div>
    </div>
  );
}

/** Find a node anywhere in the forest by section id. */
function findNode(forest: SectionNode[], id: string): SectionNode | undefined {
  for (const n of forest) {
    if (n.section.id === id) return n;
    const hit = findNode(n.children, id);
    if (hit) return hit;
  }
  return undefined;
}

// Recursive sidebar row: a section, its articles, its tooltips, its children.
function SidebarNode({ node, depth, expanded, openTips, view, onToggleSection, onToggleTip, onOpenArticle }: {
  node: SectionNode;
  depth: number;
  expanded: Set<string>;
  openTips: Set<string>;
  view: View;
  onToggleSection: (id: string) => void;
  onToggleTip: (id: string) => void;
  onOpenArticle: (a: DocArticle) => void;
}) {
  const { section, children, articles, tips } = node;
  const open = expanded.has(section.id);
  const hasKids = articles.length + children.length + tips.length > 0;
  return (
    <div>
      <button
        onClick={() => onToggleSection(section.id)}
        className="flex w-full items-center gap-1.5 rounded-lg px-2 py-2 text-left hover:bg-stone-50"
        aria-expanded={open}
      >
        {hasKids ? (
          open ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-stone-400" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-stone-400" />
        ) : (
          <span className="w-3.5" />
        )}
        <span className="min-w-0">
          <span className={`block truncate text-[13px] text-stone-800 ${depth === 0 ? "font-semibold" : "font-medium"}`}>
            <span className="mr-1.5 font-normal text-stone-400">{section.number}</span>{section.title}
            {section.number === "1.1" && (
              <span title="Content will be generated from the OpenAPI spec"
                className="ml-1.5 rounded-full border border-dashed border-orange-400 px-1.5 py-px text-[10px] font-bold text-orange-700">
                generated
              </span>
            )}
          </span>
        </span>
      </button>
      {open && hasKids && (
        <div className="ml-4 border-l border-stone-200 pl-2">
          {children.map((c) => (
            <SidebarNode
              key={c.section.id}
              node={c}
              depth={depth + 1}
              expanded={expanded}
              openTips={openTips}
              view={view}
              onToggleSection={onToggleSection}
              onToggleTip={onToggleTip}
              onOpenArticle={onOpenArticle}
            />
          ))}
          {articles.map((a) => (
            <button
              key={a.id}
              onClick={() => onOpenArticle(a)}
              className={`flex w-full items-start gap-1.5 rounded-md px-2 py-1.5 text-left hover:bg-stone-50 ${
                view.kind === "article" && view.slug === a.slug ? "bg-orange-50" : ""
              }`}
            >
              <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400" />
              <span className={`text-[13px] leading-snug ${view.kind === "article" && view.slug === a.slug ? "font-semibold text-orange-700" : "text-stone-700"}`}>
                {a.number ? <span className="mr-1.5 text-stone-400">{a.number}</span> : null}{a.title}
              </span>
            </button>
          ))}
          {tips.map((t) => {
            const topen = openTips.has(t.id);
            return (
              <div key={t.id}>
                <button
                  onClick={() => onToggleTip(t.id)}
                  className="flex w-full items-start gap-1.5 rounded-md px-2 py-1.5 text-left hover:bg-amber-50"
                  aria-expanded={topen}
                  title="In-context helper — not a full article"
                >
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                  <span className="text-[12.5px] leading-snug text-stone-600">{t.title}</span>
                </button>
                {topen && t.body && (
                  <div className="ml-6 rounded-md bg-amber-50 px-2.5 py-2 text-[12.5px] leading-relaxed text-stone-700">
                    <ReactMarkdown components={md}>{t.body}</ReactMarkdown>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SectionView({ section, node, onOpenArticle, onOpenSection }: {
  section: DocSection;
  node?: SectionNode;
  onOpenArticle: (a: DocArticle) => void;
  onOpenSection: (id: string) => void;
}) {
  const docs = node?.articles || [];
  const children = node?.children || [];
  const tips = node?.tips || [];
  // EVERY-NODE: the section's own published overview article renders above
  // its children. Overview = the article whose number mirrors the section,
  // else the first article for this audience.
  const overview = docs.find((a) => a.number === section.number) || docs[0];
  const rest = overview ? docs.filter((a) => a.id !== overview.id) : docs;
  const isGenerated = section.number === "1.1";
  return (
    <div className="rounded-xl border border-stone-200 bg-white p-6 sm:p-8">
      <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-orange-600">
        {section.number}
        {isGenerated && (
          <span title="Content will be generated from the OpenAPI spec"
            className="rounded-full border border-dashed border-orange-400 px-2 py-0.5 text-[10px] font-bold normal-case tracking-normal text-orange-700">
            [generated]
          </span>
        )}
      </p>
      <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-stone-950">{section.title}</h2>
      {section.description && <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-stone-600">{section.description}</p>}
      {overview?.body && (
        <div className="mt-6 rounded-xl border border-stone-200 bg-white p-5 sm:p-6">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-stone-400">Overview</p>
          <div className="mt-1">
            <ReactMarkdown components={md}>{overview.body}</ReactMarkdown>
          </div>
          {overview.portal_link && (
            <a href={overview.portal_link}
              className="mt-4 inline-flex items-center gap-2 rounded-full bg-orange-600 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-orange-700">
              Open in portal <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      )}
      {children.length > 0 && (
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {children.map((c) => {
            const count = descendantArticles(c).length;
            return (
              <button
                key={c.section.id}
                onClick={() => onOpenSection(c.section.id)}
                className="rounded-xl border border-stone-200 bg-white p-4 text-left transition-shadow hover:shadow-sm"
              >
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-orange-600">{c.section.number}</p>
                <h3 className="mt-0.5 text-[15px] font-bold text-stone-900">{c.section.title}</h3>
                <p className="mt-1 text-[12px] text-stone-500">{count} article{count === 1 ? "" : "s"}</p>
              </button>
            );
          })}
        </div>
      )}
      {rest.length === 0 && tips.length === 0 && children.length === 0 && !overview?.body ? (
        <p className="mt-6 rounded-lg border border-stone-200 bg-white p-5 text-[14px] text-stone-500">No articles yet in this section.</p>
      ) : rest.length > 0 && (
        <div className="mt-6">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-stone-400">More in this section</p>
          <div className="divide-y divide-stone-100 border-y border-stone-200">
            {rest.map((a) => (
              <button key={a.id} onClick={() => onOpenArticle(a)} className="group flex w-full items-center justify-between gap-4 py-4 text-left">
                <span>
                  <span className="block text-[15px] font-semibold text-stone-900 group-hover:text-orange-700">
                    {a.number && a.number !== section.number ? <span className="mr-2 font-normal text-stone-400">{a.number}</span> : null}{a.title}
                  </span>
                  {a.keywords && <span className="mt-0.5 block text-[12px] text-stone-500">{a.keywords}</span>}
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-stone-300 transition-transform group-hover:translate-x-0.5 group-hover:text-orange-600" />
              </button>
            ))}
          </div>
        </div>
      )}
      {tips.length > 0 && (
        <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-5">
          <p className="flex items-center gap-2 text-[13px] font-bold text-amber-800"><Info className="h-4 w-4" /> Quick tips</p>
          <div className="mt-3 space-y-3">
            {tips.map((t) => (
              <div key={t.id}>
                <p className="text-[13px] font-semibold text-stone-800">{t.title}</p>
                {t.body && <div className="mt-1 text-[13px] leading-relaxed text-stone-600"><ReactMarkdown components={md}>{t.body}</ReactMarkdown></div>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function DomainView({ domain, forest, loading, onOpenSection }: {
  domain?: DocDomain;
  forest: SectionNode[];
  loading: boolean;
  onOpenSection: (id: string) => void;
}) {
  if (loading) return <div className="rounded-xl border border-stone-200 bg-white p-10 text-[14px] text-stone-500">Loading…</div>;
  const total = forest.reduce((n, node) => n + descendantArticles(node).length, 0);
  return (
    <div>
      <div className="rounded-xl border border-stone-200 bg-white p-6 sm:p-8">
        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-orange-600">Section {domain?.number}</p>
        <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-stone-950">{domain?.title}</h2>
        {domain?.description && <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-stone-600">{domain.description}</p>}
        <p className="mt-3 text-[12.5px] text-stone-500">{total} article{total === 1 ? "" : "s"} published</p>
      </div>
      {forest.length === 0 ? (
        <div className="mt-6 rounded-xl border border-stone-200 bg-white p-10 text-center">
          <BookOpen className="mx-auto h-10 w-10 text-stone-300" />
          <p className="mt-3 text-[15px] font-semibold text-stone-800">No articles yet</p>
          <p className="mx-auto mt-1 max-w-md text-[13px] text-stone-500">
            Documentation for {domain?.title} hasn’t been published yet. Check back soon.
          </p>
        </div>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {forest.map((node) => {
            const { section } = node;
            const count = descendantArticles(node).length;
            const preview = descendantArticles(node).slice(0, 3);
            return (
              <button
                key={section.id}
                onClick={() => onOpenSection(section.id)}
                className="rounded-xl border border-stone-200 bg-white p-5 text-left shadow-sm transition-shadow hover:shadow-md"
              >
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-orange-600">{section.number}</p>
                <h3 className="mt-1 text-[16px] font-bold text-stone-900">{section.title}</h3>
                {section.description && <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-stone-600">{section.description}</p>}
                <div className="mt-3 space-y-1">
                  {preview.map((a) => (
                    <p key={a.id} className="truncate text-[12.5px] text-stone-500">
                      {a.number ? <span className="mr-1.5 text-stone-400">{a.number}</span> : null}{a.title}
                    </p>
                  ))}
                </div>
                <p className="mt-3 inline-flex items-center gap-1 text-[12.5px] font-semibold text-orange-600">
                  Browse {count} article{count === 1 ? "" : "s"} <ArrowLeft className="h-3.5 w-3.5 rotate-180" />
                </p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
