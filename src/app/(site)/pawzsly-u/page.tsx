import type { Metadata } from 'next';
import { PawzslyUCatalog } from '@/components/site/pawzsly-u-catalog';
import { getCatalogEntries, getCatalogTopics } from '@/lib/seopages/catalog';
import { SITE_URL } from '@/lib/site-url';

export const metadata: Metadata = {
  title: 'Education Center — Pawzsly U Guides & Courses | All About Pawz',
  description:
    'The All About Pawz Education Center: Pawzsly U courses, plus grooming, nutrition, wellness, buying guide, and local Mid-South pet-care articles in one library.',
  alternates: { canonical: `${SITE_URL}/pawzsly-u` },
};

export default async function PawzslyUHomePage({
  searchParams,
}: {
  searchParams: Promise<{ topic?: string }>;
}) {
  const sp = await searchParams;
  const entries = getCatalogEntries();
  const topics = getCatalogTopics();

  return (
    <main className="py-8 lg:py-10">
      <p className="text-xs font-bold uppercase tracking-wider text-orange-800">
        Education Center · Pawzsly U library
      </p>
      <h1 className="mt-2 text-3xl font-black leading-tight text-stone-950 sm:text-4xl">
        Every guide, in one place.
      </h1>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-stone-600 sm:text-base">
        Grooming, nutrition, wellness, buying guides, and local care — written by the All About Pawz
        team in Memphis — plus Pawzsly U courses you can enroll in. Pick a topic or search the whole
        library.
      </p>

      <div className="mt-8">
        <PawzslyUCatalog
          entries={entries}
          topics={topics}
          initialTopic={typeof sp?.topic === 'string' ? sp.topic : undefined}
        />
      </div>
    </main>
  );
}
