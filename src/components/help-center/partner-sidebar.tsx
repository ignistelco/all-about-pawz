"use client";

// Partner U sidebar: the Help Center sidebar pattern (typographic rail,
// group labels, article leaves behind a hairline) scoped to ONE partner
// portal's named section tree (Step 15: each partner type gets its own
// dedicated page with its own clean sidebar).

import { useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import type { HCArticleMeta } from "@/lib/help-center/data";
import { NavLink } from "@/components/help-center/nav-link";
import { hcArticleHref } from "@/components/help-center/text";
import { cn } from "@/lib/utils";

export interface PartnerSidebarGroup {
  slug: string;
  title: string;
  articles: HCArticleMeta[];
  external?: boolean;
}

export function PartnerSidebar({
  portal,
  portalLabel,
  groups,
}: {
  portal: string;
  portalLabel: string;
  groups: PartnerSidebarGroup[];
}) {
  const pathname = usePathname();
  return (
    <aside className="w-full shrink-0 lg:w-80">
      <div className="mb-4 px-3 text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
        {portalLabel}
      </div>
      <nav className="flex flex-col gap-1">
        {groups.map((g) => (
          <PartnerGroupItem
            key={g.slug}
            portal={portal}
            group={g}
            pathname={pathname}
          />
        ))}
      </nav>
    </aside>
  );
}

function PartnerGroupItem({
  portal,
  group,
  pathname,
}: {
  portal: string;
  group: PartnerSidebarGroup;
  pathname: string;
}) {
  const href = `/partner-u/${portal}/${group.slug}`;
  const isInTrail = pathname === href || pathname.startsWith(`${href}/`);
  const [open, setOpen] = useState(isInTrail);
  return (
    <div>
      <div className="flex items-center gap-1">
        <NavLink
          href={href}
          className={cn(
            "group flex min-w-0 flex-1 items-center gap-2 rounded-sm px-3 py-1.5 text-sm transition-colors",
            isInTrail
              ? "font-semibold text-accent"
              : "text-muted-foreground hover:bg-secondary hover:text-foreground",
          )}
        >
          <span className="truncate">{group.title}</span>
        </NavLink>
        {group.articles.length > 0 && (
          <button
            type="button"
            aria-label={`Toggle ${group.title}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setOpen((v) => !v);
            }}
            className="rounded-sm p-1 text-muted-foreground hover:bg-secondary"
          >
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
          </button>
        )}
      </div>
      {open && group.articles.length > 0 && (
        <div className="ml-3 flex flex-col border-l border-border pl-2">
          {group.articles.map((a) => {
            const aHref = group.external
              ? `/legal/${a.sectionSlug}/${a.slug}`
              : hcArticleHref(a);
            const active = pathname === aHref;
            return (
              <NavLink
                key={a.slug}
                href={aHref}
                className={cn(
                  "truncate rounded-sm px-3 py-1.5 text-sm transition-colors",
                  active
                    ? "bg-accent/10 font-semibold text-accent"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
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
