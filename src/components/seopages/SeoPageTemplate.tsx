'use client';

import React from 'react';
import { GuidePageData } from '@/lib/seopages/types';
import { HeroBanner } from '@/components/seopages/HeroBanner';
import { IncentivesRow } from '@/components/seopages/IncentivesRow';
import { WhyFeaturesCol } from '@/components/seopages/WhyFeaturesCol';
import { ArticleBodyView } from '@/components/seopages/ArticleBodyView';
import Link from 'next/link';

interface SeoPageTemplateProps {
  data: GuidePageData;
}

// The education article template (Pawzsly U library). It renders INSIDE the
// global DesignChrome (the (site) layout wraps every /pawzsly-u route in the
// design header + the ONE global footer) and speaks the site's global design
// language: white ground, ink #17191c, muted grays, teal #087b72 accents,
// Georgia serif display + Inter sans body.
//
// Owner rulings honored here (2026-10-20):
//   - NO private chrome: the old UnifiedTopNav + its own footer + the local
//     booking modal are gone — the global header/footer are the chrome and
//     the booking CTAs route to the REAL /book wizard.
//   - NO second search: the global header's ⌘K search panel is the one search.

export const SeoPageTemplate: React.FC<SeoPageTemplateProps> = ({ data }) => {
  const isProductCategory = data.archetype === 'product_category';

  // Structured Data schemas for this specific page
  const articleSchema = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    'headline': data.metaTitle,
    'description': data.metaDescription,
    'image': [data.heroImageUrl],
    'datePublished': '2026-01-15T08:00:00+08:00',
    'dateModified': '2026-10-07T12:00:00+08:00',
    'author': {
      '@type': 'Person',
      'name': data.author.name,
      'jobTitle': data.author.role,
    },
    'publisher': {
      '@type': 'Organization',
      'name': 'All About Pawz',
      'url': 'https://www.aapawz.com',
    },
    'mainEntityOfPage': {
      '@type': 'WebPage',
      '@id': data.canonicalUrl,
    },
  };

  const categorySegments = data.path.split('/').filter(Boolean);
  const breadcrumbsSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    'itemListElement': [
      { '@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': 'https://www.aapawz.com' },
      { '@type': 'ListItem', 'position': 2, 'name': 'Pawzsly U', 'item': 'https://www.aapawz.com/pawzsly-u' },
      ...(data.archetype === 'product_category'
        ? categorySegments.slice(0, -1).map((segment, index) => ({
              '@type': 'ListItem',
              'position': index + 3,
              'name': segment.replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
              'item': `https://www.aapawz.com/pawzsly-u/${categorySegments.slice(0, index + 1).join('/')}`,
            }))
        : []),
      {
        '@type': 'ListItem',
        'position': data.archetype === 'product_category' ? categorySegments.length + 3 : 3,
        'name': data.heroTitle,
        'item': data.canonicalUrl,
      },
    ],
  };

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    'mainEntity': data.faqs.map(faq => ({
      '@type': 'Question',
      'name': faq.question,
      'acceptedAnswer': {
        '@type': 'Answer',
        'text': faq.answer,
      },
    })),
  };

  return (
    <div className="flex min-h-screen w-full flex-col bg-white text-[#17191c]" id="top">

      {/* Schema.org Structured Data */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(articleSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbsSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
      />

      {/* Main article container */}
      <main className="flex-1 px-4 sm:px-8 w-full">
        <nav className="flex items-center gap-2 border-b border-[#eceef0] py-3 text-xs text-[#6c726b]" aria-label="Breadcrumb">
          <Link href="/pawzsly-u" className="font-semibold text-[#17191c] hover:text-[#087b72]">Pawzsly U</Link>
          <span aria-hidden="true">/</span>
          <span className="truncate text-[#17191c]">{data.heroTitle}</span>
        </nav>

        {/* Hero */}
        <HeroBanner data={data} />

        {/* 3-Card Incentives / Care Standards Row */}
        <IncentivesRow data={data} />

        {/* "Why care standards matter" 2-Column Section */}
        {!isProductCategory && (
          <WhyFeaturesCol data={data} />
        )}

        {/* Longform Editorial Guide: TOC, Step-by-Step, Comparison Table, Buying Guides, FAQs */}
        <ArticleBodyView data={data} />

      </main>

    </div>
  );
};
