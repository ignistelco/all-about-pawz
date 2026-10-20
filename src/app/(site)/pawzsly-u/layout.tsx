import { PawzslyUShell } from '@/components/site/pawzsly-u-shell';
import { PawzslyUHeader } from '@/components/site/pawzsly-u-header';
import {
  getCatalogCategoryTree,
  getCatalogEntries,
  getCatalogTopics,
  getCatalogTotal,
} from '@/lib/seopages/catalog';

// Pawzsly U — the Education Center (owner directive: "apply the same Help
// Center layout"). The (site) group layout wraps the whole tree in the
// GLOBAL DesignChrome (design header + the ONE global footer), and the
// Education Center band (PawzslyUHeader — the three destinations' mega
// panels + the Enroll CTA) rides directly under it, exactly where the Help
// Center's band rides. The tree sidebar + article column keep the Help
// Center treatment underneath.
//
// Fonts/colors (owner ruling 2026-10-20: no private font stacks, no
// seopages.css drift): the shell carries the .hc-scope token class, which
// resolves to the SITE's global design language — white ground, ink
// #17191c, teal #087b72 accents, Georgia serif display + Inter sans body.
// No Bebas/Barlow, no .seo-pages wrapper, no square-everything override.

export default function PawzslyULayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PawzslyUHeader
        entries={getCatalogEntries()}
        topics={getCatalogTopics()}
        categories={getCatalogCategoryTree()}
      />
      <PawzslyUShell
        topics={getCatalogTopics()}
        categories={getCatalogCategoryTree()}
        total={getCatalogTotal()}
      >
        {children}
      </PawzslyUShell>
    </>
  );
}
