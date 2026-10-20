'use client';

import React from 'react';
import { 
  Megaphone, 
  Building2, 
  Check, 
  ArrowUpRight 
} from 'lucide-react';
import { GuidePageData } from '@/lib/seopages/types';

interface IncentivesRowProps {
  data: GuidePageData;
}

export const IncentivesRow: React.FC<IncentivesRowProps> = ({ data }) => {
  return (
    <section className="my-14 lg:my-20">
      {/* Section header */}
      <div className="flex flex-col items-start mb-10">

        {/* Section headline — the site's serif display voice */}
        <h2 className="font-serif text-3xl tracking-tight text-[#17191c] sm:text-4xl lg:text-5xl">
          {data.incentivesHeadline}
        </h2>

        {/* Subhead with anchor into the guide body */}
        <div className="flex flex-wrap items-center gap-2 text-base text-[#454b4f] sm:text-lg">
          <span>{data.incentivesSubhead}</span>
          <a
            href="#guide-content"
            className="inline-flex items-center gap-1 font-semibold text-[#087b72] transition-colors hover:underline"
          >
            <span>{data.incentivesLinkText}</span>
            <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
          </a>
        </div>

      </div>

      {/* 3 clean white cards — hairline borders, square corners (the design's card language) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {data.takeawayCards.map((card, idx) => (
          <div
            key={idx}
            className="bg-white border border-[#eceef0] p-7 lg:p-8 transition-colors hover:border-[#087b72] flex flex-col justify-between"
          >
            <div>
              {/* Minimal line icon */}
              <div className="w-12 h-12 flex items-center justify-start mb-6 text-[#087b72]">
                {idx === 0 && <Building2 className="w-10 h-10 stroke-[1.5]" />}
                {idx === 1 && <Megaphone className="w-10 h-10 stroke-[1.5]" />}
                {idx === 2 && <Check className="w-10 h-10 stroke-[1.5]" />}
              </div>

              {/* Card title */}
              <h3 className="font-serif text-xl text-[#17191c] mb-5">
                {card.title}
              </h3>

              {/* Checklist items */}
              <ul className="space-y-4 text-sm text-[#454b4f] leading-relaxed">
                {card.items.map((item, itemIdx) => (
                  <li key={itemIdx} className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-[#087b72] stroke-[2.5] shrink-0 mt-0.5" />
                    <span>
                      <strong className="font-semibold text-[#17191c]">
                        {item.highlight}
                      </strong>{' '}
                      {item.text}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

          </div>
        ))}
      </div>
    </section>
  );
};
