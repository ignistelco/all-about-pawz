"use client";

// ---------------------------------------------------------------------------
// Pet Education sidebar — the ONE unified taxonomy tree (owner directive
// 2026-10-21): "Pet Education is the center name, then the Blog section.
// The Blog will be organized using the exact same 7 Top-Level Categories as
// the marketplace… When I click Grooming it's supposed to expand and show me
// the 58."
//
// The tree is the Help Center pattern, verbatim (owner: "that same line
// that expands from the sidebar… needs to be present — that is the one
// consistent thing throughout this app"):
//   - uppercase micro section labels: BLOG / COURSES
//   - rows carry chevron expanders; children nest under a hairline border-l
//   - the active article carries the accent; its whole category trail
//     auto-expands on load
// The rail renders inside .hc-scope so its tokens, hairlines and teal
// accent resolve exactly like the Help Center sidebar.
// ---------------------------------------------------------------------------

import { Suspense, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { ChevronDown } from "lucide-react";
import type { UnifiedTreeNode } from "@/lib/taxonomy/unified";
import { NavLink } from "@/components/help-center/nav-link";
import { cn } from "@/lib/utils";

// The learning pages — Pawzsly U courses (kept as their own COURSES group;
// the Blog carries every article).
const COURSE_LINKS = [
  { label: "Course catalog", href: "/learn" },
  { label: "Enroll in a course", href: "/learn/enroll" },
] as const;

function Row({ node, depth }: { node: UnifiedTreeNode; depth: number }) {
  const pathname = usePathname() ?? "";
  const isExact = !!node.href && pathname === node.href;
  // A row is in the active trail when the current pathname equals any
  // descendant href (checked via a tiny walk).
  const trail = nodeInTrail(node, pathname);
  const [open, setOpen] = useState(trail);
  const hasChildren = (node.children ?? []).length > 0;

  return (
    <div>
      <div className="flex items-center gap-1">
        {node.href ? (
          <NavLink
            href={node.href}
            className={cn(
              "group flex min-w-0 flex-1 items-center justify-between gap-2 rounded-sm px-3 py-1.5 text-sm transition-colors",
              isExact
                ? "bg-accent/10 font-semibold text-accent"
                : trail
                  ? "text-foreground"
                  : "text-muted-foreground hover:bg-secondary hover:text-foreground",
              depth > 0 && "text-[13px]",
            )}
          >
            <span className="truncate">{node.name}</span>
            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground/60">{node.count}</span>
          </NavLink>
        ) : (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={hasChildren ? open : undefined}
            className={cn(
              "flex min-w-0 flex-1 items-center justify-between gap-2 rounded-sm px-3 py-1.5 text-left text-sm transition-colors",
              trail ? "text-foreground" : "text-muted-foreground hover:bg-secondary hover:text-foreground",
              depth > 0 && "text-[13px]",
            )}
          >
            <span className="truncate">{node.name}</span>
            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground/60">{node.count}</span>
          </button>
        )}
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
          {node.children!.map((child) => (
            <Row key={child.href ?? child.name} node={child} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Is the current pathname anywhere inside this node's subtree? */
function nodeInTrail(node: UnifiedTreeNode, pathname: string): boolean {
  if (node.href && pathname === node.href) return true;
  return (node.children ?? []).some((c) => nodeInTrail(c, pathname));
}

export function PawzslyUSidebar({
  tree,
}: {
  /** The unified 7-category blog tree (getUnifiedBlogTree). */
  tree: UnifiedTreeNode[];
}) {
  // useSearchParams must sit inside a Suspense boundary or static
  // prerendering of every article page under this layout fails with
  // "missing-suspense-with-csr-bailout" (the 2026-10-20 production build
  // break). The fallback renders the same sidebar with no category filter
  // — exactly the state article pages are in — so the static HTML keeps
  // the full rail and there is no layout shift on hydration.
  return (
    <Suspense fallback={<PawzslyUSidebarView tree={tree} activeCategory={null} />}>
      <PawzslyUSidebarWithParams tree={tree} />
    </Suspense>
  );
}

function PawzslyUSidebarWithParams({ tree }: { tree: UnifiedTreeNode[] }) {
  const searchParams = useSearchParams();
  return <PawzslyUSidebarView tree={tree} activeCategory={searchParams.get("category")} />;
}

function PawzslyUSidebarView({
  tree,
  activeCategory,
}: {
  tree: UnifiedTreeNode[];
  activeCategory: string | null;
}) {
  const pathname = usePathname() ?? "";

  return (
    <aside
      className="hc-scroll w-full lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:border-r lg:border-border lg:pr-6"
      aria-label="Pet Education sections"
    >
      <p className="mb-4 px-3 text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
        Pet Education
      </p>
      <nav className="space-y-4">
        {/* BLOG — the unified taxonomy: 7 top-level categories →
            sub-categories → the pages/articles. */}
        <div className="mb-1">
          <p className="px-3 py-2 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            Blog
          </p>
          <div className="space-y-0.5">
            {tree.map((node) => {
              const isFilteredHome = activeCategory === slugOf(node);
              if (!isFilteredHome) return <Row key={node.href ?? node.name} node={node} depth={0} />;
              // The active category filter row gets the accent on the home.
              return (
                <div key={node.href ?? node.name}>
                  <NavLink
                    href={node.href ?? "/pawzsly-u"}
                    className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-sm bg-accent/10 px-3 py-1.5 text-sm font-semibold text-accent"
                  >
                    <span className="truncate">{node.name}</span>
                    <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground/60">{node.count}</span>
                  </NavLink>
                  <TreeRows nodes={node.children ?? []} depth={1} />
                </div>
              );
            })}
          </div>
        </div>

        {/* COURSES — the Pawzsly U learning product. */}
        <div className="mb-1">
          <p className="px-3 py-2 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            Courses
          </p>
          <div className="space-y-0.5">
            {COURSE_LINKS.map((link) => (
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
                <span className="truncate">{link.label}</span>
              </NavLink>
            ))}
          </div>
        </div>
      </nav>
    </aside>
  );
}

/** Rendered for the filtered-home active category (children always shown). */
function TreeRows({ nodes, depth }: { nodes: UnifiedTreeNode[]; depth: number }) {
  return (
    <div className="ml-4 border-l border-border pl-2">
      {nodes.map((node) => (
        <Row key={node.href ?? node.name} node={node} depth={depth} />
      ))}
    </div>
  );
}

function slugOf(node: UnifiedTreeNode): string {
  const m = node.href?.match(/[?&]category=([a-z-]+)/);
  return m?.[1] ?? "";
}
