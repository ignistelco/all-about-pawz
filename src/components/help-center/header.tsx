"use client";

// Help Center header.
//   - A few top items: Help Guides, Legal & Policies, Support (each opens a
//     compact dropdown of the categories beneath it), plus a direct
//     Developer Platform link to its own surface.
//   - The dropdown lists the subcategories: every link routes to its real
//     page. No full-page panels, no flyers, no promo walls.
//   - One search box over the public + staff corpus (the Developer Portal
//     carries its own search).
//   - Mobile: a drawer with the same categories.

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Menu, X, Search, CalendarCheck, Phone, Mail, ArrowUpRight } from "lucide-react";
import type { HCArticleMeta, HCSectionMeta } from "@/lib/help-center/data";
import { articleMode } from "@/lib/help-center/data";
import { NavLink } from "@/components/help-center/nav-link";
import { hcArticleHref, hcSectionHref } from "@/components/help-center/text";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Menu model
// ---------------------------------------------------------------------------

interface MenuLink {
  label: string;
  href: string;
  hint?: string;
}

interface MenuItem {
  label: string;
  href?: string;
  links: MenuLink[];
}

const SECTION_HINTS: Record<string, string> = {
  "help/public-website": "Orders, delivery, returns",
  "help/seller-center": "List products, get paid",
  "help/brand-manufacturer-franchise": "Sell your brand with us",
  "help/franchise-portal": "Run a Pawz franchise",
  "help/groomer-services": "Grooming partners",
  "help/learning-portal": "Courses and classes",
  "legal/everyone": "Terms that apply to everyone",
  "legal/buyers": "Shopping terms",
  "legal/sellers": "Marketplace terms",
  "legal/brands-franchises": "Partner terms",
  "legal/vet-pharmacy": "Clinical partner terms",
  "legal/groomers": "Grooming partner terms",
  "legal/regulatory": "Compliance obligations",
};

function linksFor(
  sections: HCSectionMeta[],
  domainSlug: string,
): MenuLink[] {
  return sections
    .filter((s) => s.domainSlug === domainSlug)
    .map((s) => ({
      label: s.title,
      href: hcSectionHref(s.domainSlug, s.slug),
      hint: SECTION_HINTS[`${s.domainSlug}/${s.slug}`],
    }));
}

function buildMenu(sections: HCSectionMeta[]): MenuItem[] {
  return [
    {
      label: "Help Guides",
      href: "/docs/help",
      links: linksFor(sections, "help"),
    },
    {
      label: "Legal & Policies",
      href: "/docs/legal",
      links: linksFor(sections, "legal"),
    },
    {
      label: "Support",
      links: [
        { label: "Contact Us", href: "/docs/help/contact/contact-us", hint: "Phone, email and the message form" },
        { label: "Book an Appointment", href: "/book", hint: "The booking wizard" },
      ],
    },
  ];
}

// ---------------------------------------------------------------------------
// Compact dropdown
// ---------------------------------------------------------------------------

function Dropdown({ item }: { item: MenuItem }) {
  if (!item.links.length) return null;
  return (
    <div
      className="invisible absolute left-0 top-full z-50 -translate-y-1 pt-2 opacity-0 transition-all duration-150 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100"
    >
      <div className="w-80 border border-border bg-popover shadow-[0_18px_40px_-24px_oklch(0.2_0.01_60/0.45)]">
        {item.href && (
          <NavLink
            href={item.href}
            className="flex items-center justify-between border-b border-border px-5 py-3 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-accent transition-colors hover:bg-secondary"
          >
            View all {item.label}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </NavLink>
        )}
        <ul className="max-h-[min(24rem,calc(100vh-10rem))] overflow-y-auto py-1.5">
          {item.links.map((link) => (
            <li key={link.href}>
              <NavLink
                href={link.href}
                className="flex items-center justify-between gap-3 px-5 py-2.5 transition-colors hover:bg-secondary"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-foreground">
                    {link.label}
                  </span>
                  {link.hint && (
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">{link.hint}</span>
                  )}
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/40" />
              </NavLink>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

function HeaderSearch({ index }: { index: HCArticleMeta[] }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const q = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (q.length < 2) return [];
    const out: HCArticleMeta[] = [];
    for (const a of index) {
      const hay = `${a.title} ${a.sectionTitle}`.toLowerCase();
      if (hay.includes(q)) out.push(a);
      if (out.length >= 8) break;
    }
    return out;
  }, [q, index]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  return (
    <div ref={boxRef} className="relative hidden w-56 xl:w-72 lg:block">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground/60" />
      <input
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setOpen(false);
            setQuery("");
          }
          if (e.key === "Enter" && results[0]) {
            window.location.assign(hcArticleHref(results[0]));
          }
        }}
        placeholder="Search guides and policies"
        aria-label="Search the Help Center"
        className="h-8 w-full rounded-none border border-border bg-card pl-9 pr-3 text-[13px] text-foreground placeholder:text-muted-foreground/60 focus:border-accent focus:outline-none"
      />
      {open && q.length >= 2 && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 border border-border bg-popover shadow-[0_24px_60px_-30px_oklch(0.2_0.01_60/0.5)]">
          {results.length === 0 ? (
            <p className="px-4 py-5 text-sm text-muted-foreground">
              Nothing matches &ldquo;{query.trim()}&rdquo;.
            </p>
          ) : (
            <ul className="max-h-80 overflow-y-auto py-1">
              {results.map((a) => {
                const isStaff = articleMode(a.audience) === "staff";
                return (
                  <li key={`${a.domainSlug}/${a.slug}`}>
                    <NavLink
                      href={hcArticleHref(a)}
                      onClick={() => {
                        setOpen(false);
                        setQuery("");
                      }}
                      className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-secondary"
                    >
                      {isStaff && (
                        <span className="shrink-0 border border-ink/25 px-1.5 py-0.5 text-[0.58rem] font-semibold uppercase tracking-[0.14em] text-foreground">
                          Staff
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-foreground">{a.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {a.sectionTitle}
                        </span>
                      </span>
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

export function HelpCenterHeader({
  sections,
  articles,
  index,
}: {
  sections: HCSectionMeta[];
  articles: HCArticleMeta[];
  index: HCArticleMeta[];
}) {
  const [open, setOpen] = useState(false);
  const [mobileQuery, setMobileQuery] = useState("");
  const menu = useMemo(() => buildMenu(sections), [sections]);

  const mobileResults = useMemo(() => {
    const q = mobileQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    return index
      .filter((a) => `${a.title} ${a.sectionTitle}`.toLowerCase().includes(q))
      .slice(0, 8);
  }, [mobileQuery, index]);

  return (
    <header className="sticky top-0 z-50 border-b border-border bg-background/90 backdrop-blur">
      <div className="flex w-full items-center gap-6 px-6 py-3 lg:gap-8 lg:px-10">
        <NavLink href="/" className="flex items-baseline gap-3">
          <span className="hc-display text-2xl leading-none tracking-[0.12em] text-foreground">
            ALL ABOUT <span className="text-accent">PAWZ</span>
          </span>
          <span className="hidden text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-muted-foreground sm:inline">
            Help Center
          </span>
        </NavLink>

        <nav className="hidden flex-1 items-center gap-7 lg:flex" aria-label="Help Center sections">
          {menu.map((node) => (
            <div key={node.label} className="group relative">
              <NavLink
                href={node.href ?? "#"}
                className="flex items-center gap-1.5 py-4 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-foreground transition-colors hover:text-accent"
              >
                {node.label}
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground/60" />
              </NavLink>
              <Dropdown item={node} />
            </div>
          ))}
          <NavLink
            href="/developers"
            className="py-4 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-foreground transition-colors hover:text-accent"
          >
            Developers
          </NavLink>
        </nav>

        <div className="ml-auto hidden items-center gap-3 lg:flex">
          <HeaderSearch index={index} />
          <NavLink
            href="/book"
            className="flex items-center gap-2 bg-accent px-4 py-2 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-accent-foreground transition-colors hover:bg-accent/90"
          >
            <CalendarCheck className="h-3.5 w-3.5" strokeWidth={1.8} />
            Book
          </NavLink>
        </div>

        <button
          className="ml-auto lg:hidden"
          aria-label="Toggle menu"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {open && (
        <div className="hc-scroll max-h-[75vh] overflow-y-auto border-t border-border bg-popover px-6 py-6 lg:hidden">
          <div className="relative mb-6">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground/60" />
            <input
              value={mobileQuery}
              onChange={(e) => setMobileQuery(e.target.value)}
              placeholder="Search guides and policies"
              aria-label="Search the Help Center"
              className="h-10 w-full rounded-none border border-border bg-card pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-accent focus:outline-none"
            />
          </div>
          {mobileQuery.trim().length >= 2 ? (
            mobileResults.length === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">
                Nothing matches &ldquo;{mobileQuery.trim()}&rdquo;.
              </p>
            ) : (
              <ul className="space-y-1">
                {mobileResults.map((a) => (
                  <li key={`${a.domainSlug}/${a.slug}`}>
                    <NavLink
                      href={hcArticleHref(a)}
                      className="block px-3 py-2 text-sm font-medium text-foreground"
                      onClick={() => setOpen(false)}
                    >
                      {a.title}
                      <span className="mt-0.5 block text-xs text-muted-foreground">{a.sectionTitle}</span>
                    </NavLink>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <div className="space-y-5">
              {menu.map((node) => (
                <div key={node.label}>
                  <p className="px-3 py-2 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                    {node.label}
                  </p>
                  <div className="space-y-0.5">
                    {node.links.map((link) => (
                      <NavLink
                        key={link.href}
                        href={link.href}
                        className="block rounded-sm px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                        onClick={() => setOpen(false)}
                      >
                        {link.label}
                      </NavLink>
                    ))}
                  </div>
                </div>
              ))}
              <div className="border-t border-border pt-4">
                <NavLink
                  href="/developers"
                  className="block rounded-sm px-3 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-secondary"
                  onClick={() => setOpen(false)}
                >
                  Developer Platform
                </NavLink>
                <a
                  href="tel:+19017221114"
                  className="mt-2 flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground"
                >
                  <Phone className="h-4 w-4 text-accent" strokeWidth={1.6} /> (901) 722-1114
                </a>
                <a
                  href="mailto:support@aapawz.com"
                  className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground"
                >
                  <Mail className="h-4 w-4 text-accent" strokeWidth={1.6} /> support@aapawz.com
                </a>
              </div>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
