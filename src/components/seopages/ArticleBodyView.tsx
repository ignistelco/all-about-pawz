'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ChevronRight,
  MapPin,
  ChevronDown,
  Clock,
  UserCheck,
} from 'lucide-react';
import { GuidePageData, ShopProductCard } from '@/lib/seopages/types';

interface ArticleBodyViewProps {
  data: GuidePageData;
  /** LIVE marketplace products for the "Shop this guide" rail (photos, real
   *  prices, product-page links). Present ⇒ they replace the static rail. */
  shopProducts?: ShopProductCard[];
  /** Supporting photo for the static (non-live) product rail. */
  fallbackImage?: string;
}

// The longform editorial body — the site's global design language: white
// ground, ink #17191c, muted grays, teal #087b72 accents, hairline
// #eceef0 borders, Inter display + Inter sans body. Local-area
// links route into the Pawzsly U library's own local guides.
export const ArticleBodyView: React.FC<ArticleBodyViewProps> = ({ data, shopProducts, fallbackImage }) => {
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [activeTocId, setActiveTocId] = useState<string>(data.tableOfContents[0]?.id || '');
  const isProductCategory = data.archetype === 'product_category';

  // Local guides live in the Pawzsly U library itself.
  const getCityPath = (city: string) => {
    const clean = city.toLowerCase();
    if (clean.includes('memphis')) return '/pawzsly-u/grooming/memphis-tn';
    if (clean.includes('bartlett')) return '/pawzsly-u/grooming/bartlett-tn';
    if (clean.includes('collierville')) return '/pawzsly-u/grooming/collierville-tn';
    if (clean.includes('arlington')) return '/pawzsly-u/grooming/arlington-tn';
    if (clean.includes('millington')) return '/pawzsly-u/grooming/millington-tn';
    return '/pawzsly-u/grooming/shelby-county';
  };

  return (
    <section className="my-16 scroll-mt-24" id="guide-content">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">

        {/* Sticky table of contents (left rail) */}
        <aside className="hidden lg:block lg:col-span-4">
          <div className="sticky top-[var(--headstack-h,138px)] border border-[#eceef0] bg-[#fafafa] p-6">
            <div className="mb-4 border-b border-[#eceef0] pb-3 text-xs font-semibold uppercase tracking-wider text-[#6c726b]">
              Guide outline &amp; sections
            </div>

            <nav className="space-y-1 text-xs">
              {data.tableOfContents.map((toc) => (
                <a
                  key={toc.id}
                  href={`#${toc.id}`}
                  onClick={() => setActiveTocId(toc.id)}
                  className={`block border border-transparent px-3 py-2 leading-snug transition-colors ${
                    activeTocId === toc.id
                      ? 'border-brand-teal bg-brand-teal/10 font-semibold text-brand-teal'
                      : 'text-[#454b4f] hover:border-[#eceef0] hover:bg-white hover:text-[#17191c]'
                  }`}
                >
                  {toc.label}
                </a>
              ))}
            </nav>

            {/* Shop this guide — the article's own product rail. With a live
                marketplace scope it renders REAL products (square feed photo,
                name, price, product-page link — the marketplace card's shape
                in the article template's design language); otherwise it keeps
                the static relatedProducts (with a supporting photo). */}
            {(shopProducts?.length || (!isProductCategory && data.relatedProducts.length > 0)) && (
              <div className="mt-6 border-t border-[#eceef0] pt-5">
                <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-[#6c726b]">
                  Shop this guide
                </div>
                <div className="space-y-3">
                  {shopProducts?.length
                    ? shopProducts.map((product) => (
                        <Link
                          key={product.id}
                          href={product.url}
                          className="group block border border-[#eceef0] bg-white p-3 transition-colors hover:border-[#087b72]"
                        >
                          <div className="aspect-square w-full overflow-hidden border border-[#eceef0] bg-white">
                            {/* eslint-disable-next-line @next/next/no-img-element -- live feed imagery (remote CDN hosts), same as the marketplace product cards */}
                            <img
                              src={product.image}
                              alt={product.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-contain"
                            />
                          </div>
                          <p className="mt-2 line-clamp-2 text-sm font-semibold leading-snug text-[#17191c]">
                            {product.title}
                          </p>
                          {product.category && (
                            <p className="mt-0.5 truncate text-[11px] text-[#6c726b]">{product.category}</p>
                          )}
                          <div className="mt-2 flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-[#17191c]">{product.price}</span>
                            <span className="border border-[#eceef0] px-2.5 py-1 text-[11px] font-semibold text-[#17191c] transition-colors group-hover:border-[#087b72] group-hover:text-[#087b72]">
                              View product
                            </span>
                          </div>
                        </Link>
                      ))
                    : data.relatedProducts.map((product) => (
                    <div key={product.id} className="border border-[#eceef0] bg-white p-3">
                      {fallbackImage && (
                        <div className="mb-2 aspect-square w-full overflow-hidden border border-[#eceef0] bg-white">
                          {/* eslint-disable-next-line @next/next/no-img-element -- static local art */}
                          <img
                            src={fallbackImage}
                            alt=""
                            loading="lazy"
                            className="h-full w-full object-contain"
                          />
                        </div>
                      )}
                      <p className="text-xs font-semibold leading-snug text-[#17191c]">{product.name}</p>
                      <p className="mt-0.5 text-[11px] text-[#6c726b]">{product.category}</p>
                      <div className="mt-2 flex items-center justify-between">
                        <span className="text-sm font-semibold text-[#17191c]">{product.price}</span>
                        <Link
                          href={/^[a-z0-9-]+$/.test(data.pillar) ? `/${data.pillar}` : "/shop"}
                          className="border border-border bg-white px-3 py-1.5 text-[11px] font-semibold text-brand-teal transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5"
                        >
                          Shop Now
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Author & reviewer stamp */}
            <div className="mt-6 space-y-2 border-t border-[#eceef0] pt-5 text-xs text-[#454b4f]">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 shrink-0 text-[#087b72]" />
                <span><strong>Author:</strong> {data.author.name}</span>
              </div>
              <div className="flex items-center gap-2 pt-1 text-[#6c726b]">
                <Clock className="h-4 w-4 shrink-0" />
                <span>{data.lastUpdated} · {data.readTime}</span>
              </div>
            </div>
          </div>
        </aside>

        {/* Longform editorial content (right rail) */}
        <article className="space-y-12 lg:col-span-8">

          {/* Executive intro summary */}
          <div className="border-l-4 border-[#087b72] border-y border-r border-[#eceef0] bg-[#fafafa] p-6 sm:p-7">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#6c726b]">
              {isProductCategory ? 'Category overview' : 'Care overview'}
            </p>
            <p className="text-base leading-relaxed text-[#17191c] sm:text-lg">
              {data.introSummary}
            </p>
          </div>

          {/* Deep content sections */}
          {data.sections.map((section) => (
            <section
              key={section.id}
              id={section.id}
              className="scroll-mt-28 border-t border-[#eceef0] pt-6 first:border-t-0 first:pt-0"
            >
              {section.title && (
                <h2 className="font-serif text-2xl tracking-tight text-[#17191c] sm:text-3xl mb-4">
                  {section.title}
                </h2>
              )}

              <p className="mb-6 text-base leading-relaxed text-[#454b4f]">
                {section.content}
              </p>

              {/* Tips checklist */}
              {section.tips && (
                <div className="my-6 border border-[#eceef0] bg-white p-6">
                  <h4 className="mb-4 text-xs font-semibold uppercase tracking-wider text-[#6c726b]">
                    {isProductCategory ? 'Selection tips' : 'Recommended protocol'}
                  </h4>
                  <ul className="space-y-3 text-sm text-[#454b4f]">
                    {section.tips.map((tip, idx) => (
                      <li key={idx} className="flex items-start gap-3">
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 bg-[#087b72]" />
                        <span>{tip}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Callout box: white canvas with a crisp teal border */}
              {section.callout && (
                <div className="my-6 border-2 border-[#087b72] bg-white p-6 text-sm leading-relaxed text-[#17191c]">
                  <div className="mb-1.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#087b72]">
                    <span className="inline-block h-2 w-2 bg-[#087b72]" />
                    <span>
                      {section.callout.type === 'pro-tip'
                        ? 'Pro tip'
                        : section.callout.type === 'warning'
                          ? 'A quick caution'
                          : 'Veterinary note'}
                      : {section.callout.title}
                    </span>
                  </div>
                  <p className="text-[#454b4f]">{section.callout.text}</p>
                </div>
              )}

              {/* Structured comparison data table */}
              {section.tableData && (
                <div className="my-6 overflow-x-auto border border-[#eceef0]">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="border-b border-[#eceef0] bg-[#fafafa] font-semibold text-[#17191c]">
                      <tr>
                        {section.tableData.headers.map((h, idx) => (
                          <th key={idx} className="whitespace-nowrap px-4 py-3.5">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eceef0] bg-white">
                      {section.tableData.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="transition-colors hover:bg-[#fafafa]">
                          {row.map((cell, cIdx) => (
                            <td key={cIdx} className={`px-4 py-3.5 text-[#454b4f] ${cIdx === 0 ? 'font-semibold text-[#17191c]' : ''}`}>
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ))}

          {isProductCategory && data.relatedArticles && data.relatedArticles.length > 0 && (
            <section id="related-categories" className="border-t border-[#eceef0] pt-8">
              <h2 className="font-serif text-2xl tracking-tight text-[#17191c] mb-5">
                Related {data.pillar} categories
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.relatedArticles.map((article) => (
                  <Link
                    key={article.path}
                    href={article.path.startsWith('/pawzsly-u') ? article.path : `/pawzsly-u${article.path}`}
                    className="flex items-center justify-between gap-3 border border-[#eceef0] p-4 text-sm font-semibold text-[#17191c] transition-colors hover:border-[#087b72] hover:text-[#087b72]"
                  >
                    <span>{article.title}</span>
                    <ChevronRight className="h-4 w-4 shrink-0" />
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Local Mid-South coverage — routes into the library's own local
              guides (marketplace voice, not single-store identity). */}
          {!isProductCategory && <section id="local-service-areas" className="border-t border-[#eceef0] pt-8">
            <div className="border border-[#ffffff2e] bg-[#17191c] p-8 text-white lg:p-10">
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#b9c0bc]">
                <MapPin className="h-4 w-4 text-[#087b72]" />
                <span>Mid-South care coverage</span>
              </div>
              <p className="font-serif text-2xl text-white mb-3">
                Serving pets across greater Memphis &amp; Shelby County
              </p>
              <p className="mb-6 max-w-xl text-sm leading-relaxed text-[#b9c0bc]">
                Whether you live near Midtown, Germantown, Bartlett, Collierville, or
                Arlington, All About Pawz providers offer full-service appointments and
                concierge pet care.
              </p>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {data.localServiceAreas.map((city, idx) => (
                  <Link
                    key={idx}
                    href={getCityPath(city)}
                    className="flex cursor-pointer items-center justify-between border border-[#ffffff2e] bg-[#ffffff14] p-3 text-xs font-semibold text-[#e7eae7] transition-colors hover:bg-[#087b72] hover:text-white"
                  >
                    <span>{city}, TN</span>
                    <ChevronRight className="h-3.5 w-3.5 opacity-60" />
                  </Link>
                ))}
              </div>
            </div>
          </section>
          }

          {/* FAQ accordion */}
          <section id="faq" className="border-t border-[#eceef0] pt-8">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#6c726b]">
              {isProductCategory ? 'Product category questions' : 'Care questions'}
            </div>
            <h2 className="font-serif text-2xl tracking-tight text-[#17191c] sm:text-3xl mb-6">
              Frequently asked questions
            </h2>

            <div className="space-y-3">
              {data.faqs.map((faq, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <div
                    key={idx}
                    className="border border-[#eceef0] bg-white"
                  >
                    <button
                      onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                      className="flex w-full cursor-pointer items-center justify-between gap-4 p-5 text-left text-base font-semibold text-[#17191c] transition-colors hover:text-[#087b72]"
                    >
                      <span>{faq.question}</span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-[#6c726b] transition-transform ${
                          isOpen ? 'rotate-180 text-[#087b72]' : ''
                        }`}
                      />
                    </button>

                    {isOpen && (
                      <div className="border-t border-[#eceef0] px-5 pb-5 pt-4 text-sm leading-relaxed text-[#454b4f]">
                        {faq.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

        </article>

      </div>
    </section>
  );
};
