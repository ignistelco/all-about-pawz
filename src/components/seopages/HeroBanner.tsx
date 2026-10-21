'use client';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { CalendarCheck } from 'lucide-react';
import { GuidePageData } from '@/lib/seopages/types';

interface HeroBannerProps {
  data: GuidePageData;
}

// Article hero — the site's global design language: white ground, ink type,
// teal accent, Georgia display + Inter body. The primary CTA routes to the
// REAL booking wizard (/book); the product-category hero anchors into the
// guide body instead.
export const HeroBanner: React.FC<HeroBannerProps> = ({ data }) => {
  const isProductCategory = data.archetype === 'product_category';
  return (
    <section className="my-6 lg:my-8">
      <div className="grid grid-cols-1 items-center gap-8 border border-[#eceef0] bg-white p-8 sm:p-12 lg:grid-cols-12 lg:gap-14 lg:p-16">

        {/* Left editorial text column */}
        <div className="flex flex-col items-start lg:col-span-7">

          {/* Main headline — the site's serif display voice */}
          <h1 className="font-serif text-3xl leading-[1.08] tracking-tight text-[#17191c] sm:text-5xl lg:text-[54px]">
            {data.heroTitle}
          </h1>

          {/* Subheadline */}
          <p className="mb-8 mt-5 max-w-2xl text-base leading-relaxed text-[#454b4f] sm:text-lg lg:text-xl">
            {data.heroSubheadline}
          </p>

          {/* Action button */}
          <div className="mb-4">
            {isProductCategory ? (
              <a
                href="#guide-content"
                className="inline-flex cursor-pointer items-center justify-center bg-[#087b72] px-8 py-4 text-base font-semibold text-white transition-colors hover:bg-[#126e68] sm:text-lg"
              >
                {data.heroCtaText}
              </a>
            ) : (
              <Link
                href="/book"
                className="inline-flex items-center justify-center gap-2 bg-[#087b72] px-8 py-4 text-base font-semibold text-white transition-colors hover:bg-[#126e68] sm:text-lg"
              >
                <CalendarCheck className="h-5 w-5" strokeWidth={1.8} />
                {data.heroCtaText}
              </Link>
            )}
          </div>

          {/* Footnote with asterisk */}
          <p className="text-xs font-medium text-[#6c726b]">
            {data.heroFootnote}
          </p>

        </div>

        {/* Right media column */}
        <div className="relative lg:col-span-5">
          <div className="relative aspect-4/3 overflow-hidden border border-[#eceef0] bg-[#f4f5f3] sm:aspect-16/10 lg:aspect-4/3">
            <Image
              src={data.heroImageUrl}
              alt={data.heroImageAlt}
              fill
              className="object-cover"
              sizes="(max-width: 1024px) 100vw, 40vw"
              priority
              referrerPolicy="no-referrer"
            />
          </div>
        </div>

      </div>
    </section>
  );
};
