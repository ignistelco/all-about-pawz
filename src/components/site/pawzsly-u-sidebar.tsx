"use client";

// ---------------------------------------------------------------------------
// Education Center sidebar — the Help Center tree pattern, verbatim
// (owner ruling 2026-10-19: "we need to make the sidebar the same").
//   - uppercase micro group labels: ENROLL IN PAWZSLY U / PET EDUCATION
//     CENTER / PET-CARE BLOG
//   - links carry chevron expanders; leaves nest under a hairline border-l
//   - the active article carries the accent; its category stays in the trail
// The rail renders inside .hc-scope (declared in the shell wrapper) so the
// tokens, hairlines and burnt-orange accent resolve exactly like the Help
// Center sidebar.
// ---------------------------------------------------------------------------

import { useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, GraduationCap } from "lucide-react";
import type { CatalogCategoryNode, CatalogTopic } from "@/lib/seopages/catalog";
import { NavLink } from "@/components/help-center/nav-link";
import { cn } from "@/lib/utils";

// The learning pages — moved INTO the Education Center (owner: "Enroll in
// Pawzsly U (MOVE LEARNING PAGES HERE)"). The catalog lists the courses;
// enroll hands the learner to the Pawzsly U learning experience.
const LEARNING_LINKS = [
  { label: "Course catalog", href: "/learn" },
  { label: "Enroll in a course", href: "/learn/enroll" },
] as const;

function TopicLink({ name, count }: { name: string; count?: number }) {
  return (
    <NavLink
      href={`/pawzsly-u?topic=${encodeURIComponent(name)}`}
      className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-sm px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
    >
      <span className="truncate">{name}</span>
      {typeof count === "number" && (
        <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground/60">{count}</span>
      )}
    </NavLink>
  );
}

function CategorySection({
  node,
  pathname,
  depth = 0,
}: {
  node: CatalogCategoryNode;
  pathname: string;
  depth?: number;
}) {
  const isExact = pathname === node.href;
  const isInTrail = pathname.startsWith(`${node.href}/`);
  const [open, setOpen] = useState(isInTrail || isExact);
  const hasChildren = node.children.length > 0;

  return (
    <div>
      <div className="flex items-center gap-1">
        <NavLink
          href={node.href}
          className={cn(
            "group flex min-w-0 flex-1 items-center justify-between gap-2 rounded-sm px-3 py-1.5 text-sm transition-colors",
            isExact
              ? "bg-accent/10 font-semibold text-accent"
              : isInTrail
                ? "text-foreground"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            depth > 0 && "text-[13px]",
          )}
        >
          <span className="truncate">{node.name}</span>
          <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground/60">{node.count}</span>
        </NavLink>
        {hasChildren && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setOpen((v) => !v);
            }}
            aria-label={open ? `Collapse ${node.name}` : `Expand ${node.name}`}
            aria-expanded={open}
            className="shrink-0 p-1 text-muted-foreground/50 hover:text-accent"
          >
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
          </button>
        )}
      </div>
      {open && hasChildren && (
        <div className="ml-4 border-l border-border pl-2">
          {node.children.map((child) => (
            <CategorySection key={child.href} node={child} pathname={pathname} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

export function PawzslyUSidebar({
  topics,
  categories,
  total,
}: {
  topics: CatalogTopic[];
  categories: CatalogCategoryNode[];
  total: number;
}) {
  const pathname = usePathname() ?? "";
  const byName = (name: string) => topics.find((t) => t.name === name);

  // Pet Education Center — the editorial pillars: grooming / nutrition /
  // wellness. Pet-Care Blog — buying guides (supplies renamed buying
  // guides) + the local Mid-South guides.
  const educationTopics = ["Grooming", "Nutrition", "Wellness"]
    .map(byName)
    .filter((t): t is CatalogTopic => !!t);
  const buyingGuides = byName("Buying Guides");
  const blogTopics = ["Local Mid-South"]
    .map(byName)
    .filter((t): t is CatalogTopic => !!t);

  return (
    <aside
      className="hc-scroll w-full lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:border-r lg:border-border lg:pr-6"
      aria-label="Education Center topics"
    >
      <p className="mb-4 px-3 text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
        Browse all topics
      </p>
      <nav className="space-y-4">
        {/* ENROLL IN PAWZSLY U — the learning pages live here now. */}
        <div className="mb-1">
          <p className="px-3 py-2 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            Enroll in Pawzsly U
          </p>
          <div className="space-y-0.5">
            {LEARNING_LINKS.map((link) => (
              <NavLink
                key={link.href}
                href={link.href}
                className={cn(
                  "flex items-center gap-2 rounded-sm px-3 py-1.5 text-sm transition-colors",
                  pathname === link.href
                    ? "bg-accent/10 font-semibold text-accent"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
              >
                {link.href === "/learn" && (
                  <GraduationCap className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" strokeWidth={1.6} />
                )}
                <span className="truncate">{link.label}</span>
              </NavLink>
            ))}
          </div>
        </div>

        {/* PET EDUCATION CENTER — grooming / nutrition / wellness. */}
        <div className="mb-1">
          <p className="px-3 py-2 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            Pet Education Center
          </p>
          <div className="space-y-0.5">
            {educationTopics.map((t) => (
              <TopicLink key={t.name} name={t.name} count={t.count} />
            ))}
          </div>
        </div>

        {/* PET-CARE BLOG — buying guides (supplies renamed) + local guides. */}
        <div className="mb-1">
          <p className="px-3 py-2 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            Pet-Care Blog
          </p>
          <div className="space-y-0.5">
            {buyingGuides && <TopicLink name={buyingGuides.name} count={buyingGuides.count} />}
            {categories.map((node) => (
              <CategorySection key={node.href} node={node} pathname={pathname} />
            ))}
            {blogTopics.map((t) => (
              <TopicLink key={t.name} name={t.name} count={t.count} />
            ))}
          </div>
        </div>
      </nav>
    </aside>
  );
}
