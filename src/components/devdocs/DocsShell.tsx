"use client";

// Developer docs shell — lives INSIDE the site chrome (DesignChrome
// supplies the global header + footer). The docs keep their own rail:
//   - a large search at the top of the rail (⌘K dialog over the corpus)
//   - the collapsible sidebar tree, with the Docs home at its top
//   - Sign in + the API keys CTA
// There is no second branded header and no Legal section — legal terms
// live in the Legal Center; the integration guides are part of
// Getting Started. Inter + Space Grotesk + JetBrains Mono via
// .devdocs-scope from the layout.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRouter } from "next/navigation";
import { ChevronDown, KeyRound, Menu, Search, X } from "lucide-react";
import type { DevDoc } from "@/lib/devdocs/data";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Sidebar tree
// ---------------------------------------------------------------------------

function SidebarTree({
  groups,
  onNavigate,
}: {
  groups: { label: string; items: { label: string; href: string }[] }[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname() ?? "";

  // Small groups stay open; the long API Reference group opens when the
  // trail is inside it (the reference behavior for its big groups).
  const initial: Record<string, boolean> = {};
  for (const g of groups) {
    initial[g.label] =
      g.label !== "API Reference" ||
      g.items.some((it) => pathname === it.href);
  }
  const [open, setOpen] = useState<Record<string, boolean>>(initial);

  return (
    <nav className="space-y-7 pb-8">
      {groups.map((group) => {
        const isOpen = open[group.label] ?? false;
        const groupActive = group.items.some(
          (it) => pathname === it.href || pathname.startsWith(`${it.href}/`),
        );
        return (
          <div key={group.label}>
            <div className="mb-2 flex items-center justify-between px-2">
              <p className="devdocs-label-mono">{group.label}</p>
              <button
                type="button"
                onClick={() => setOpen((s) => ({ ...s, [group.label]: !isOpen }))}
                aria-expanded={isOpen}
                aria-label={isOpen ? `Collapse ${group.label}` : `Expand ${group.label}`}
                className="rounded-sm p-1 text-muted-foreground transition-colors hover:text-foreground"
              >
                <ChevronDown className={cn("size-3 shrink-0 transition-transform", isOpen && "rotate-180")} />
              </button>
            </div>
            {isOpen && (
              <ul className="ml-2 space-y-0.5 border-l border-border pl-2">
                {group.items.map((item) => {
                  const active = pathname === item.href;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "-ml-px block border-l border-transparent py-0.5 pl-3 text-[0.75rem] leading-snug transition-colors hover:border-foreground/40 hover:text-foreground",
                          active
                            ? "border-foreground font-medium text-foreground"
                            : "text-muted-foreground",
                        )}
                      >
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Get API keys CTA (rail bottom)
// ---------------------------------------------------------------------------

function GetKeyCta() {
  return (
    <div className="mt-8 border border-border bg-surface p-4">
      <div className="flex items-center gap-2">
        <KeyRound className="size-4 text-muted-foreground" strokeWidth={1.6} />
        <p className="devdocs-label-mono">API Keys</p>
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
        Create and manage your own API keys — self-service, no waiting.
      </p>
      <Link
        href="/developers/signin?next=/developers/dashboard/keys"
        className="mt-3 inline-block text-[13px] font-medium text-foreground underline underline-offset-2 transition-opacity hover:opacity-70"
      >
        Sign in to get your key
      </Link>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Search (⌘K dialog over the dev corpus)
// ---------------------------------------------------------------------------

function SearchDialog({ index }: { index: DevDoc[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const router = useRouter();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const hits = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    return index.filter((d) => `${d.title} ${d.sectionLabel} ${d.group}`.toLowerCase().includes(q)).slice(0, 8);
  }, [query, index]);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-2.5 border border-border bg-card px-4 py-3 text-left text-sm text-muted-foreground transition-colors hover:border-foreground/40"
      >
        <Search className="size-4 shrink-0" />
        <span className="flex-1">Search the developer docs…</span>
        <kbd className="font-mono text-[10px] text-muted-foreground">⌘K</kbd>
      </button>

      {open && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Search the developer docs">
          <button
            type="button"
            aria-label="Close search"
            className="absolute inset-0 bg-foreground/25"
            onClick={() => setOpen(false)}
          />
          <div className="absolute left-1/2 top-24 w-[min(92vw,34rem)] -translate-x-1/2 border border-border bg-popover shadow-lg">
            <div className="flex items-center gap-2 border-b border-border px-3">
              <Search className="size-4 shrink-0 text-muted-foreground" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setOpen(false);
                  if (e.key === "Enter" && hits[0]) {
                    setOpen(false);
                    setQuery("");
                    router.push(hits[0].href);
                  }
                }}
                placeholder="Search the developer docs…"
                className="h-11 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>
            <div className="max-h-80 overflow-y-auto py-1">
              {query.trim().length >= 2 ? (
                hits.length === 0 ? (
                  <p className="px-4 py-5 text-sm text-muted-foreground">
                    Nothing matches &ldquo;{query.trim()}&rdquo;.
                  </p>
                ) : (
                  <ul>
                    {hits.map((d) => (
                      <li key={d.href}>
                        <button
                          type="button"
                          onClick={() => {
                            setOpen(false);
                            setQuery("");
                            router.push(d.href);
                          }}
                          className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium">{d.title}</span>
                            <span className="block truncate text-xs text-muted-foreground">{d.sectionLabel}</span>
                          </span>
                          <span className="devdocs-label-mono shrink-0">{d.group}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )
              ) : (
                <p className="px-4 py-5 text-sm text-muted-foreground">
                  Search the getting-started guides and the API reference.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------

export function DocsShell({
  groups,
  index,
  children,
}: {
  groups: { label: string; items: { label: string; href: string }[] }[];
  index: DevDoc[];
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname() ?? "";

  return (
    <div className="flex w-full flex-col bg-background">
      {/* Mobile utility bar — functional only (menu, search, sign in).
          Desktop has no top rail: the site chrome is the header, and the
          docs rail carries search + sign in. */}
      <div className="flex items-center gap-3 border-b border-border px-4 py-3 lg:hidden">
        <button
          className="rounded-sm border border-border p-2"
          onClick={() => setMobileOpen((o) => !o)}
          aria-label="Toggle navigation"
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X className="size-4" /> : <Menu className="size-4" />}
        </button>
        <div className="min-w-0 flex-1">
          <SearchDialog index={index} />
        </div>
        <Link
          href="/developers/signin"
          className="shrink-0 border border-foreground px-3.5 py-2 text-[13px] font-medium text-foreground transition-opacity hover:opacity-70"
        >
          Sign in
        </Link>
      </div>

      {/*
        Body: full-bleed flex layout. The docs rail is sticky below the
        fixed global headstack with no visible scrollbar; the main column
        is full-bleed with a centered reading column — the Stripe /
        Linear / Vercel docs pattern.
      */}
      <div className="flex w-full flex-1">
        <aside className="no-scrollbar sticky top-28 hidden h-[calc(100vh-7rem)] w-[296px] shrink-0 overflow-y-auto border-r border-border px-5 py-8 lg:block">
          <div className="mb-7 space-y-3">
            <SearchDialog index={index} />
            <div className="flex items-center justify-between px-0.5">
              <Link
                href="/developers"
                className={cn(
                  "text-sm font-medium transition-colors",
                  pathname === "/developers"
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Docs
              </Link>
              <Link
                href="/developers/signin"
                className="border border-foreground px-3.5 py-1.5 text-[13px] font-medium text-foreground transition-opacity hover:opacity-70"
              >
                Sign in
              </Link>
            </div>
          </div>
          <SidebarTree groups={groups} />
          <GetKeyCta />
        </aside>

        {mobileOpen && (
          <div className="no-scrollbar fixed inset-0 z-40 overflow-y-auto bg-background p-4 lg:hidden">
            <div className="mb-4 flex items-center justify-between">
              <p className="devdocs-label-mono">Developer Docs</p>
              <button
                className="rounded-sm border border-border p-2"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation"
              >
                <X className="size-4" />
              </button>
            </div>
            <SidebarTree groups={groups} onNavigate={() => setMobileOpen(false)} />
            <GetKeyCta />
          </div>
        )}

        <main className="min-w-0 flex-1">
          <div className="mx-auto w-full max-w-[1100px] px-6 py-10 sm:px-10 lg:px-16 lg:py-14">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
