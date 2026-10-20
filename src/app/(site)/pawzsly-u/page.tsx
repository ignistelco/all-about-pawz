import type { Metadata } from 'next';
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
    <main className="py-8 lg:py-10">
      <p className="text-xs font-bold uppercase tracking-wider text-[#f05a24]">
        Pet Education · Blog
      </p>
      <h1 className="hc-display mt-2 text-3xl leading-tight text-foreground sm:text-4xl">
        Every guide, in one place.
      </h1>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
        The blog is organized by the same 7 categories as the marketplace — nutrition and feeding,
        grooming and hygiene, wellness, gear, travel, play, and species-specific care — with Pawzsly U
        courses alongside. Pick a category or search the whole library.
      </p>

      <div className="mt-8">
        <PawzslyUCatalog
          entries={entries}
          tree={tree}
          initialCategory={typeof sp?.category === 'string' ? sp.category : undefined}
        />
      </div>
      <p className="sr-only">{total} guides in the Pet Education blog library.</p>
    </main>
  );
}
