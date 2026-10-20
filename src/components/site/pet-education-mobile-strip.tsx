"use client";

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { BookOpen, GraduationCap } from 'lucide-react';
import type { UnifiedTreeNode } from '@/lib/taxonomy/unified';

// ---------------------------------------------------------------------------
// Pet Education mobile strip — the 7 unified categories + Courses as pills
// (the full tree lives in the desktop rail).
// ---------------------------------------------------------------------------

export function PetEducationMobileStrip({ tree }: { tree: UnifiedTreeNode[] }) {
  const searchParams = useSearchParams();
  const activeCategory = searchParams.get('category');

  return (
    <nav
      className="flex gap-2 overflow-x-auto border-b border-border py-3 lg:hidden"
      aria-label="Pet Education sections"
    >
      <Link
        href="/pawzsly-u"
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
