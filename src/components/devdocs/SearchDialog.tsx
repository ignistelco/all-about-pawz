"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import type { DevdocsIndexEntry } from "@/lib/devdocs/data";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

/**
 * ⌘K command dialog over the shadcn Command components — ported from the
 * reference docs design. The index is the portal's light article list
 * (titles + section labels, no bodies); scoring is the reference's: every
 * term must match, title hits count triple, up to twenty-four results.
 */
function searchDocs(
  index: DevdocsIndexEntry[],
  query: string,
  limit = 24,
): DevdocsIndexEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const terms = q.split(/\s+/);
  return index
    .map((entry) => {
      const title = entry.title.toLowerCase();
      const haystack = `${entry.title} ${entry.sectionLabel}`.toLowerCase();
      let score = 0;
      for (const t of terms) {
        if (title.includes(t)) score += 3;
        else if (haystack.includes(t)) score += 1;
        else return null;
      }
      return { entry, score };
    })
    .filter((r): r is { entry: DevdocsIndexEntry; score: number } => r !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((r) => r.entry);
}

export function SearchDialog({ index }: { index: DevdocsIndexEntry[] }) {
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

  const hits = useMemo(() => searchDocs(index, query), [index, query]);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-2 rounded-sm border border-border bg-card px-3 py-2 text-left text-sm text-muted-foreground transition-colors hover:border-foreground/40 sm:w-64"
      >
        <Search className="size-3.5" />
        <span className="flex-1">Search the developer docs…</span>
        <kbd className="font-mono text-[10px] text-muted-foreground">⌘K</kbd>
      </button>

      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Search the developer docs"
        description="Search articles by title and section."
      >
        <CommandInput
          placeholder="Search the developer docs…"
          value={query}
          onValueChange={setQuery}
        />
        <CommandList>
          <CommandEmpty>
            {query ? "No matching documents." : "Type to search the developer docs."}
          </CommandEmpty>
          {hits.length > 0 && (
            <CommandGroup heading="Developer docs">
              {hits.map((hit) => (
                <CommandItem
                  key={hit.href}
                  value={`${hit.title} ${hit.sectionLabel}`}
                  onSelect={() => {
                    setOpen(false);
                    setQuery("");
                    router.push(hit.href);
                  }}
                  className="flex flex-col items-start gap-0.5"
                >
                  <span className="text-sm font-medium">{hit.title}</span>
                  <span className="line-clamp-1 font-mono text-[11px] text-muted-foreground">
                    {hit.sectionLabel}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </CommandDialog>
    </>
  );
}
