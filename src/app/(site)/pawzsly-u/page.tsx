import type { Metadata } from 'next';
import Link from 'next/link';
import { PawzslyUCatalog } from '@/components/site/pawzsly-u-catalog';
import { getCatalogEntries } from '@/lib/seopages/catalog';
import { getUnifiedBlogTree } from '@/lib/taxonomy/unified';
import { SITE_URL } from '@/lib/site-url';

export const metadata: Metadata = {
  title: 'Pet Education — Blog & Courses | All About Pawz',
  description:
    'The All About Pawz Pet Education center: the blog organized by the same 7 categories as the marketplace — nutrition, grooming, wellness, gear, travel, play and species-specific care — plus Pawzsly U courses.',
  alternates: { canonical: `${SITE_URL}/pawzsly-u` },
};

export default async function PetEducationHomePage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const sp = await searchParams;
  const entries = getCatalogEntries();
  const tree = getUnifiedBlogTree();
  const total = tree.reduce((sum, node) => sum + node.count, 0);

  return (
    <main className="w-full py-10">
      {/* Breadcrumb — the Help Center's exact pattern */}
      <nav aria-label="Breadcrumb" className="text-[0.62rem] font-semibold uppercase tracking-[0.2em]">
        <ol className="flex items-center gap-2 text-muted-foreground">
          <li>
            <Link href="/" className="hover:text-accent">Home</Link>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="text-foreground">Pet Education</li>
        </ol>
      </nav>

      {/* Heading — the Help Center's exact structure: H1 + intro + count line */}
      <div className="mt-6 max-w-3xl">
        <h1 className="text-5xl leading-[0.95] text-foreground sm:text-6xl">Pet Education</h1>
        <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
          The blog is organized by the same 7 categories as the marketplace — nutrition and feeding,
          grooming and hygiene, wellness, gear, travel, play, and species-specific care — with Pawzsly U
          courses alongside. Browse the sidebar, pick a category, or search the whole library.
        </p>
        <p className="mt-2 text-xs uppercase tracking-widest text-muted-foreground">
          {total} guides and articles
        </p>
      </div>

      {/* Sidebar + content — the Help Center's grid metric */}
      <div className="mt-10">
        <PawzslyUCatalog
          entries={entries}
          tree={tree}
          initialCategory={typeof sp?.category === 'string' ? sp.category : undefined}
        />
      </div>
    </main>
  );
}
