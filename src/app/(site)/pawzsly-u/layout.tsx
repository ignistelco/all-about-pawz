import '../../(education)/seopages.css';
import { Barlow } from 'next/font/google';
import { PawzslyUShell } from '@/components/site/pawzsly-u-shell';
import {
  getCatalogCategoryTree,
  getCatalogTopics,
  getCatalogTotal,
} from '@/lib/seopages/catalog';

// Pawzsly U — the Education Center: white canvas + the Help Center's
// tree-sidebar shell for the catalog at /pawzsly-u and every article under
// it. The .seo-pages wrapper + scoped stylesheet are preserved from the old
// memphis layout — the article template's internals were authored against
// them. Barlow loads as --font-hc-sans so the rail (.hc-scope) typesets
// exactly like the Help Center sidebar; the article column is unaffected.
const barlow = Barlow({
  variable: '--font-hc-sans',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

export default function PawzslyULayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={barlow.variable}>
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
