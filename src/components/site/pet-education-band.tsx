import Link from "next/link";
import type { UnifiedTreeNode } from "@/lib/taxonomy/unified";

// ---------------------------------------------------------------------------
// Pet Education band — the on-page navigation under the global header
// (owner restructure 2026-10-21: Pet Education is its own home at
// /pet-education; Pawzsly U is courses/teaching and lives at Learn).
// One row: the PET EDUCATION label, the 7 category links (the catalog's
// ?category= filter), and a single signpost to the courses side. No
// Blog label, no Enroll CTA — those belonged to the fused model.
// ---------------------------------------------------------------------------

export function PetEducationBand({ tree }: { tree: UnifiedTreeNode[] }) {
  return (
    <div className="border-b border-border bg-background">
      <div className="flex w-full items-center justify-between gap-6 px-4 py-3 sm:px-6 lg:px-10">
        <nav aria-label="Pet Education categories" className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className="text-[0.62rem] font-bold uppercase tracking-[0.24em] text-foreground">
            Pet Education
          </span>
          {tree.map((node) => (
            <Link
              key={node.name}
              href={node.href ?? "/pet-education"}
              className="text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground transition-colors hover:text-accent"
            >
              {node.name}
            </Link>
          ))}
        </nav>
        <Link
          href="/learn"
          className="hidden shrink-0 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground transition-colors hover:text-accent md:block"
        >
          Pawzsly U · Courses &amp; Teaching ↗
        </Link>
      </div>
    </div>
  );
}
