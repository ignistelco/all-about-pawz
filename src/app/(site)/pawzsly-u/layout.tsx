import '../../(education)/seopages.css';
import { PawzslyUShell } from '@/components/site/pawzsly-u-shell';
import {
  getCatalogCategories,
  getCatalogTopics,
  getCatalogTotal,
} from '@/lib/seopages/catalog';

// Pawzsly U — one library home: white canvas + sidebar shell for the catalog
// at /pawzsly-u and every article under it. The .seo-pages wrapper + scoped
// stylesheet are preserved from the old memphis layout — the article
// template's internals were authored against them.
export default function PawzslyULayout({ children }: { children: React.ReactNode }) {
  return (
    <PawzslyUShell
      topics={getCatalogTopics()}
      categories={getCatalogCategories()}
      total={getCatalogTotal()}
    >
      <div className="seo-pages">{children}</div>
    </PawzslyUShell>
  );
}
