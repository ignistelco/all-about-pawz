import '../../(education)/seopages.css';
import { Bebas_Neue, Barlow } from 'next/font/google';
import { PawzslyUShell } from '@/components/site/pawzsly-u-shell';
import { PawzslyUHeader } from '@/components/site/pawzsly-u-header';
import {
  getCatalogCategoryTree,
  getCatalogEntries,
  getCatalogTopics,
  getCatalogTotal,
} from '@/lib/seopages/catalog';

// Pawzsly U — the Education Center (owner directive 2026-10-20: "THE NEXT
// THING TO DO… apply the same Help Center layout"). The Musicosy band
// (PawzslyUHeader — wordmark, mega panels over the real pillars, corpus
// search, Enroll CTA, mobile search + topic row) rides ABOVE the shell,
// exactly where the Help Center's band rides under the global chrome; the
// tree sidebar + article column keep the Help Center treatment underneath.
// Fonts: Bebas display + Barlow body via the .hc-scope tokens, same as the
// Help Center band.
const bebas = Bebas_Neue({
  variable: '--font-hc-display',
  subsets: ['latin'],
  weight: '400',
  display: 'swap',
});
const barlow = Barlow({
  variable: '--font-hc-sans',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

export default function PawzslyULayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${bebas.variable} ${barlow.variable} w-full`}>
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
        <div className="seo-pages">{children}</div>
      </PawzslyUShell>
    </div>
  );
}
