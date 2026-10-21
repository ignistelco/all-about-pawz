"use client";

import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { BookOpen, GraduationCap } from 'lucide-react';
import type { UnifiedTreeNode } from '@/lib/taxonomy/unified';

// ---------------------------------------------------------------------------
// Pet Education mobile strip — the 7 unified categories + Courses as pills
// (the full tree lives in the desktop rail).
// ---------------------------------------------------------------------------

export function PetEducationMobileStrip({ tree }: { tree: UnifiedTreeNode[] }) {
  // useSearchParams must sit inside a Suspense boundary or static
  // prerendering of every article page under this layout fails with
  // "missing-suspense-with-csr-bailout" (the 2026-10-20 production build
  // break). The fallback renders the same strip with no category filter —
  // exactly the state article pages are in.
  return (
    <Suspense fallback={<PetEducationMobileStripView tree={tree} activeCategory={null} />}>
      <PetEducationMobileStripWithParams tree={tree} />
    </Suspense>
  );
}

function PetEducationMobileStripWithParams({ tree }: { tree: UnifiedTreeNode[] }) {
  const searchParams = useSearchParams();
  return <PetEducationMobileStripView tree={tree} activeCategory={searchParams.get('category')} />;
}

function PetEducationMobileStripView({
  tree,
  activeCategory,
}: {
  tree: UnifiedTreeNode[];
  activeCategory: string | null;
}) {

  return (
    <nav
      className="flex gap-2 overflow-x-auto border-b border-border py-3 lg:hidden"
      aria-label="Pet Education sections"
    >
      <Link
        href="/pet-education"
        className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold ${
          activeCategory ? 'bg-secondary text-secondary-foreground' : 'bg-accent/10 text-accent'
        }`}
      >
        <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
        Blog · All
      </Link>
      <Link
        href="/learn"
        className="flex shrink-0 items-center gap-1.5 rounded-full bg-secondary px-3.5 py-1.5 text-[12.5px] font-semibold text-secondary-foreground"
      >
        <GraduationCap className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
        Courses
      </Link>
      {tree.map((node) => {
        const slug = node.href?.match(/[?&]category=([a-z-]+)/)?.[1] ?? '';
        const active = activeCategory === slug;
        return (
          <Link
            key={node.href ?? node.name}
            href={node.href ?? '/pawzsly-u'}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold ${
              active ? 'bg-accent/10 text-accent' : 'bg-secondary text-secondary-foreground'
            }`}
          >
            {node.name}
          </Link>
        );
      })}
    </nav>
  );
}
