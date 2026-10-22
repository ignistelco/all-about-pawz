"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import type { DevdocsSidebarGroup } from "@/lib/devdocs/data";
import { cn } from "@/lib/utils";

/**
 * Developer Portal sidebar tree — ported from the reference docs design:
 * uppercase mono group labels, collapsible groups with rotating chevrons,
 * nested children under a border-l rail, and the active article highlighted
 * with bg-accent + the border-l marker. The group matching the current URL
 * is open by default (on the portal home, Getting Started is open); a
 * chevron click pins that group open or closed across navigations.
 */
export function DocsSidebar({
  groups,
  onNavigate,
}: {
  groups: DevdocsSidebarGroup[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname() ?? "";

  // Which group the current route implies (recomputed every render, so the
  // active section auto-expands on client-side navigation). Groups carry
  // no href of their own — a group matches when one of its articles does.
  const matchesRoute: Record<string, boolean> = {};
  groups.forEach((group, i) => {
    matchesRoute[group.label] =
      (pathname === "/developers" && i === 0) ||
      group.items.some(
        (item) => pathname === item.href || pathname.startsWith(item.href + "/"),
      );
  });

  // Manual overrides from chevron clicks persist across navigations.
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const isOpen = (label: string) => overrides[label] ?? matchesRoute[label] ?? false;
  const toggle = (label: string) =>
    setOverrides((s) => ({ ...s, [label]: !isOpen(label) }));

  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(href + "/");

  return (
    <nav className="space-y-7 pb-8" aria-label="Developer docs">
      {groups.map((group) => {
        const open = isOpen(group.label);
        const active = group.items.some((item) => isActive(item.href));
        return (
          <div key={group.label}>
            <div className="flex items-center">
              <span
                aria-current={active ? "page" : undefined}
                className={cn(
                  "min-w-0 flex-1 truncate rounded-md px-2 py-1 font-mono text-[11px] font-medium uppercase tracking-[0.12em] transition-colors",
                  active ? "bg-accent text-foreground" : "text-muted-foreground",
                )}
              >
                {group.label}
              </span>
              <button
                type="button"
                onClick={() => toggle(group.label)}
                aria-expanded={open}
                aria-label={open ? `Collapse ${group.label}` : `Expand ${group.label}`}
                className="rounded-sm p-1 text-muted-foreground transition-colors hover:text-foreground"
              >
                <ChevronDown
                  className={cn(
                    "size-3 shrink-0 transition-transform",
                    open && "rotate-180",
                  )}
                />
              </button>
            </div>
            {open && group.items.length > 0 && (
              <ul className="mt-0.5 ml-2 space-y-0.5 border-l border-border pl-2">
                {group.items.map((item) => {
                  const itemActive = isActive(item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        aria-current={itemActive ? "page" : undefined}
                        className={cn(
                          "-ml-px block border-l border-transparent py-0.5 pl-3 text-[13px] font-[450] leading-relaxed text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground",
                          itemActive &&
                            "border-foreground bg-accent font-medium text-foreground",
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
