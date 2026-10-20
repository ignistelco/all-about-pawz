"use client";

// Portal frame: the Musicosy Developer-Portal chrome for the two audience-
// gated centers (Developer Platform, Staff Operations).
//   - an ink sub-header strip identifies the portal (and the way back)
//   - an icon sidebar (lucide, 1.6 stroke) navigates the portal's sections
//   - the public Help Center chrome (mega menu header) stays above it so
//     search and cross-center hops never disappear

import { useMemo, useState, createElement } from "react";
import {
  ArrowLeft,
  Briefcase,
  ChevronDown,
  Code2,
  BookOpen,
  Scale,
  KeyRound,
  Webhook,
  Plug,
  Terminal,
  LayoutGrid,
  ScanBarcode,
  Users,
  Calculator,
  Settings,
  LayoutTemplate,
  Bot,
  FileText,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import { usePathname } from "next/navigation";
import type { HCArticleMeta, HCSectionMeta } from "@/lib/help-center/data";
import { NavLink } from "@/components/help-center/nav-link";
import { hcArticleHref, hcSectionHref } from "@/components/help-center/text";
import { cn } from "@/lib/utils";

const SECTION_ICONS: Record<string, LucideIcon> = {
  // api domain
  "api/api-reference": Code2,
  "api/developer-guide": BookOpen,
  // legal
  "legal/developers-partners": Scale,
  "legal/internal": ShieldCheck,
  "legal/regulatory": FileText,
  // operations
  "operations/pos": ScanBarcode,
  "operations/crm": Users,
  "operations/accounting": Calculator,
  "operations/org-settings": Settings,
  "operations/cms": LayoutTemplate,
  "operations/ai-ops": Bot,
};

const FALLBACK_ICONS: LucideIcon[] = [FileText, BookOpen, LayoutGrid, Plug, KeyRound, Webhook, Terminal];

function iconFor(section: { domainSlug: string; slug: string }): LucideIcon {
  return SECTION_ICONS[`${section.domainSlug}/${section.slug}`] ?? FALLBACK_ICONS[0];
}

const PORTAL_IDENTITY = {
  developer: {
    Icon: Code2,
    title: "Developer Platform",
    note: "developers.aapawz.com",
  },
  staff: {
    Icon: Briefcase,
    title: "Staff Operations",
    note: "employees only",
  },
} as const;

function PortalSection({
  section,
  articles,
  pathname,
  center,
}: {
  section: HCSectionMeta;
  articles: HCArticleMeta[];
  pathname: string;
  center: "developers" | "staff";
}) {
  const href = hcSectionHref(section.domainSlug, section.slug, center);
  // Articles link to their canonical URLs; the section lights up when the
  // trail passes through that canonical prefix (or the center-scoped URL).
  const canonicalPrefix = `/docs/${section.domainSlug}/${section.slug}`;
  const isExact = pathname === href;
  const isInTrail =
    pathname === canonicalPrefix || pathname.startsWith(`${canonicalPrefix}/`);
  const [open, setOpen] = useState(isInTrail || isExact);
  const Icon = iconFor(section);

  return (
    <div>
      <div className="flex items-center gap-1">
        <NavLink
          href={href}
          className={cn(
            "group flex min-w-0 flex-1 items-center gap-2.5 rounded-sm px-3 py-1.5 text-sm transition-colors",
            isExact
              ? "bg-accent/10 font-semibold text-accent"
              : isInTrail
                ? "text-foreground"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
          )}
        >
          {createElement(Icon, {
            className: cn(
              "h-4 w-4 shrink-0",
              isExact ? "text-accent" : "text-muted-foreground/70 group-hover:text-foreground",
            ),
            strokeWidth: 1.6,
          })}
          <span className="truncate">{section.title}</span>
        </NavLink>
        {articles.length > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setOpen((v) => !v);
            }}
            aria-label={open ? `Collapse ${section.title}` : `Expand ${section.title}`}
            aria-expanded={open}
            className="shrink-0 p-1 text-muted-foreground/50 hover:text-accent"
          >
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
          </button>
        )}
      </div>
      {open && articles.length > 0 && (
        <div className="ml-4 border-l border-border pl-2">
          {articles.map((a) => {
            const ah = hcArticleHref(a);
            const active = pathname === ah;
            return (
              <NavLink
                key={ah}
                href={ah}
                className={cn(
                  "block truncate rounded-sm px-3 py-1.5 text-[13px] leading-snug transition-colors",
                  active
                    ? "bg-accent/10 font-semibold text-accent"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
                title={a.title}
              >
                {a.title}
              </NavLink>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function PortalFrame({
  mode,
  groups,
  sections,
  articles,
  children,
}: {
  mode: "developer" | "staff";
  groups: { domainSlug: string; label: string }[];
  sections: HCSectionMeta[];
  articles: HCArticleMeta[];
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const identity = PORTAL_IDENTITY[mode];

  const sectionsByDomain = useMemo(() => {
    const m = new Map<string, HCSectionMeta[]>();
    for (const s of sections) {
      const list = m.get(s.domainSlug) ?? [];
      list.push(s);
      m.set(s.domainSlug, list);
    }
    return m;
  }, [sections]);

  const articlesBySection = useMemo(() => {
    const m = new Map<string, HCArticleMeta[]>();
    for (const a of articles) {
      const key = `${a.domainSlug}/${a.sectionSlug}`;
      const list = m.get(key) ?? [];
      list.push(a);
      m.set(key, list);
    }
    return m;
  }, [articles]);

  return (
    <div className="w-full">
      {/* Portal sub-header: the audience identity strip */}
      <div className="border-b border-border bg-ink text-on-dark">
        <div className="flex w-full items-center justify-between px-6 py-2.5 lg:px-10">
          <div className="flex items-center gap-3">
            <identity.Icon className="h-5 w-5 text-accent" strokeWidth={1.6} />
            <span className="text-sm font-semibold uppercase tracking-[0.18em]">{identity.title}</span>
            <span className="hidden text-xs uppercase tracking-widest text-on-dark-muted/60 sm:inline">
              {identity.note}
            </span>
          </div>
          <NavLink
            href="/"
            className="flex items-center gap-1.5 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-on-dark-muted/80 transition-colors hover:text-accent"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to All About Pawz
          </NavLink>
        </div>
      </div>

      {/* Sidebar + content: full bleed, content runs to the edge */}
      <div className="flex w-full flex-col lg:flex-row lg:gap-10 lg:px-10">
        <div className="px-6 py-6 lg:px-0">
          <aside className="hc-scroll w-full shrink-0 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:w-64 lg:overflow-y-auto lg:border-r lg:border-border lg:pr-4">
          <nav>
            {groups.map((group) => {
              const groupSections = sectionsByDomain.get(group.domainSlug) ?? [];
              if (!groupSections.length) return null;
              return (
                <div key={group.domainSlug} className="mb-4">
                  <p className="px-3 py-2 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                    {group.label}
                  </p>
                  <div className="space-y-0.5">
                    {groupSections.map((s) => (
                      <PortalSection
                        key={`${s.domainSlug}/${s.slug}`}
                        section={s}
                        articles={articlesBySection.get(`${s.domainSlug}/${s.slug}`) ?? []}
                        pathname={pathname}
                        center={mode === "developer" ? "developers" : "staff"}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </nav>
          </aside>
        </div>
        <div className="min-w-0 flex-1 px-6 py-6 lg:px-0 lg:py-10">{children}</div>
      </div>
    </div>
  );
}
