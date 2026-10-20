import { PawzslyUShell } from '@/components/site/pawzsly-u-shell';
import { PawzslyUHeader } from '@/components/site/pawzsly-u-header';
import { getUnifiedBlogTree } from '@/lib/taxonomy/unified';

// Pet Education (owner directive 2026-10-21: "Pet Education is the center
// name, then the Blog section") — the (site) group layout wraps the whole
// tree in the GLOBAL DesignChrome (design header + the ONE global footer),
// and the education band (PawzslyUHeader) rides directly under it, exactly
// where the Help Center's band rides. The tree sidebar + article column
// keep the Help Center treatment underneath.
//
// Fonts/colors (owner ruling: no private font stacks, no seopages.css
// drift): the shell carries the .hc-scope token class, which resolves to
// the SITE's global design language — white ground, ink #17191c, teal
// #087b72 accents, Georgia serif display + Inter sans body.
//
// The SIDEBAR TREE is the unified taxonomy (the same 7 top-level categories
// as the marketplace): Pet Education → Blog → categories → sub-categories
// → pages/articles.

export default function PawzslyULayout({ children }: { children: React.ReactNode }) {
  const tree = getUnifiedBlogTree();
  const total = tree.reduce((sum, node) => sum + node.count, 0);
  return (
    <>
      <PawzslyUHeader tree={tree} />
      <PawzslyUShell tree={tree} total={total}>
        {children}
      </PawzslyUShell>
    </>
  );
}
