import { PawzslyUShell } from '@/components/site/pawzsly-u-shell';
import { PetEducationBand } from '@/components/site/pet-education-band';
import { getUnifiedBlogTree } from '@/lib/taxonomy/unified';

// Pet Education (owner restructure 2026-10-21) — the article library's
// own home at /pet-education. The (site) group layout wraps the tree in
// the GLOBAL DesignChrome; the Pet Education band rides directly under
// it, and the sidebar + article column keep the Help Center treatment
// (.hc-scope tokens via the shell). Pawzsly U — courses and teaching —
// lives at Learn (/learn); nothing here renders from the seopages copy.

export default function PetEducationLayout({ children }: { children: React.ReactNode }) {
  const tree = getUnifiedBlogTree();
  const total = tree.reduce((sum, node) => sum + node.count, 0);
  return (
    <>
      <PetEducationBand tree={tree} />
      <PawzslyUShell tree={tree} total={total}>
        {children}
      </PawzslyUShell>
    </>
  );
}
