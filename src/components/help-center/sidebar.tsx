"use client";

// Help Center sidebar: the Musicosy tree pattern.
//   - center groups render as uppercase micro labels
//   - sections are links with chevron expanders; article leaves nest under
//     them behind a hairline border-l
//   - the active article carries the accent; its section stays in the trail
// The old "terrible" sidebar (nested stone boxes, mixed affordances, role
// switcher noise) is fully replaced by this typographic rail.

import { useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, Code2, Briefcase } from "lucide-react";
import type { HCArticleMeta, HCSectionMeta } from "@/lib/help-center/data";
import { NavLink } from "@/components/help-center/nav-link";
import { hcArticleHref, hcSectionHref } from "@/components/help-center/text";
import { cn } from "@/lib/utils";

export interface HCSidebarGroup {
  domainSlug: string;
  label: string;
}

function SectionItem({
  section,
  articles,
  pathname,
}: {
  section: HCSectionMeta;
  articles: HCArticleMeta[];
  pathname: string;
}) {
  const href = hcSectionHref(section.domainSlug, section.slug);
  const isExact = pathname === href;
  const isInTrail = pathname.startsWith(`${href}/`);
  const [open, setOpen] = useState(isInTrail || isExact);

  return (
    <div>
      <div className="flex items-center gap-1">
        <NavLink
          href={href}
          className={cn(
            "group flex min-w-0 flex-1 items-center gap-2 rounded-sm px-3 py-1.5 text-sm transition-colors",
            isExact
              ? "bg-accent/10 font-semibold text-accent"
              : isInTrail
                ? "text-foreground"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
          )}
        >
          <span className="mr-0.5 font-mono text-[10px] font-semibold text-muted-foreground/60">
            {section.number}
          </span>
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

export function HCSidebar({
  groups,
  sections,
  articles,
  className = "",
}: {
  groups: HCSidebarGroup[];
  sections: HCSectionMeta[];
  articles: HCArticleMeta[];
  className?: string;
}) {
  const pathname = usePathname() ?? "";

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
    <aside
      className={cn(
        "hc-scroll w-full lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:border-r lg:border-border lg:pr-6",
        className,
      )}
      aria-label="Help Center topics"
    >
      <p className="mb-4 px-3 text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
        Browse all topics
      </p>
      <nav className="space-y-4">
        {groups.map((group) => {
          const groupSections = sectionsByDomain.get(group.domainSlug) ?? [];
          if (!groupSections.length) return null;
          return (
            <div key={group.domainSlug} className="mb-1">
              <p className="px-3 py-2 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                {group.label}
              </p>
              <div className="space-y-0.5">
                {groupSections.map((s) => (
                  <SectionItem
                    key={`${s.domainSlug}/${s.slug}`}
                    section={s}
                    articles={articlesBySection.get(`${s.domainSlug}/${s.slug}`) ?? []}
                    pathname={pathname}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Portal rail: the separated audiences, one deliberate click away. */}
      <div className="mt-8 border-t border-border px-3 pt-5">
        <p className="text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
          Portals
        </p>
        <div className="mt-3 space-y-1">
          <NavLink
            href="/docs/developers"
            className="flex items-center gap-2.5 rounded-sm px-2 py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <Code2 className="h-4 w-4 shrink-0 text-muted-foreground/70" strokeWidth={1.6} />
            <span className="truncate">Developer Platform</span>
          </NavLink>
          <NavLink
            href="/docs/staff"
            className="flex items-center gap-2.5 rounded-sm px-2 py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <Briefcase className="h-4 w-4 shrink-0 text-muted-foreground/70" strokeWidth={1.6} />
            <span className="truncate">Staff Operations</span>
          </NavLink>
        </div>
      </div>
    </aside>
  );
}
