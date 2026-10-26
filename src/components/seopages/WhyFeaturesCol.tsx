'use client';

import React from 'react';
import {
  MonitorCheck,
  TrendingUp,
  Shapes,
  Calendar,
  Clock,
  MapPin,
  ShieldCheck,
  Phone,
  CheckCircle2,
  ArrowRight
} from 'lucide-react';
import Link from 'next/link';
import { GuidePageData } from '@/lib/seopages/types';

interface WhyFeaturesColProps {
  data: GuidePageData;
}

// "Why the care standards matter" — the site's global design language (white
// ground, ink, teal accents, Inter display + Inter body). The right-hand
// card routes to the REAL booking wizard (/book); the copy is marketplace
// voice, not single-store identity.
export const WhyFeaturesCol: React.FC<WhyFeaturesColProps> = ({ data }) => {
  return (
    <section className="my-14 lg:my-20">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">

        {/* Left column: 3 structured feature pillars */}
        <div className="flex flex-col items-start lg:col-span-7">
          <h2 className="font-serif text-3xl tracking-tight text-[#17191c] text-balance sm:text-4xl lg:text-5xl">
            {data.whyHeadline}
          </h2>

          <div className="space-y-9 my-10 w-full">
            {[0, 1, 2].map((i) => {
              const feature = data.whyFeatures[i];
              const icons = [MonitorCheck, TrendingUp, Shapes];
              const Icon = icons[i];
              return (
                <div key={i} className="flex items-start gap-5">
                  <div className="mt-0.5 flex h-12 w-12 shrink-0 items-center justify-center border border-[#eceef0] bg-[#fafafa] text-[#087b72]">
                    <Icon className="h-7 w-7 stroke-[1.6]" />
                  </div>
                  <div>
                    <h3 className="font-serif text-xl text-[#17191c] mb-2">
                      {feature?.title || 'Care from a team more pet owners trust'}
                    </h3>
                    <p className="max-w-xl text-sm leading-relaxed text-[#454b4f] sm:text-base">
                      {feature?.description || 'Veterinary-reviewed care standards, stress-free handling, and coat-specific protocols from the All About Pawz care network.'}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Learn more — routes into the real booking wizard */}
          <Link
            href="/book"
            className="border border-brand-teal/50 px-7 py-3 text-sm font-semibold text-brand-teal transition-colors hover:border-brand-teal hover:bg-brand-teal/5"
          >
            {data.whyCtaText}
          </Link>
        </div>

        {/* Right column: the booking card — hairline border, teal accents,
            and a real route into /book (no local modal, no fake numbers). */}
        <div className="w-full lg:col-span-5">
          <div className="flex flex-col justify-between border border-[#087b72] bg-white p-7 lg:p-8">
            <div>
              <div className="mb-4 flex items-center justify-between border-b border-[#eceef0] pb-3">
                <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#087b72]">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#087b72]" />
                  Book care appointments
                </span>
                <span className="border border-[#eceef0] bg-[#f4f5f3] px-2 py-0.5 text-[11px] font-semibold text-[#454b4f]">
                  Mobile &amp; in-store
                </span>
              </div>

              <h3 className="font-serif text-2xl text-[#17191c] mb-2">
                Book professional care for your pet
              </h3>

              <p className="mb-6 text-sm leading-relaxed text-[#454b4f]">
                Reserve your pet&apos;s appointment through the All About Pawz booking
                wizard: pick a service, a time, and a provider that fits your
                schedule.
              </p>

              {/* Verified features */}
              <div className="mb-6 space-y-3 border border-[#eceef0] bg-[#fafafa] p-4">
                <div className="flex items-start gap-3 text-xs text-[#454b4f]">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#087b72]" />
                  <span><strong>Rabies verification:</strong> vaccination records are checked before every appointment.</span>
                </div>
                <div className="flex items-start gap-3 text-xs text-[#454b4f]">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#087b72]" />
                  <span><strong>Flexible hours:</strong> morning and evening slots, six days a week.</span>
                </div>
                <div className="flex items-start gap-3 text-xs text-[#454b4f]">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#087b72]" />
                  <span><strong>Coverage:</strong> in-store appointments plus mobile concierge across the Mid-South.</span>
                </div>
              </div>
            </div>

            <div className="border-t border-[#eceef0] pt-4">
              <Link
                href="/book"
                className="mb-3 flex w-full items-center justify-center gap-2 bg-[#087b72] py-3.5 text-sm font-semibold tracking-wide text-white transition-colors hover:bg-[#126e68]"
              >
                <Calendar className="h-4 w-4" />
                <span>Open the booking wizard</span>
                <ArrowRight className="h-4 w-4" />
              </Link>

              <div className="flex items-center justify-between px-1 text-xs text-[#6c726b]">
                <span className="flex items-center gap-1.5 font-medium">
                  <Phone className="h-3.5 w-3.5 text-[#6c726b]" />
                  Call: (901) 722-1114
                </span>
                <span className="font-medium text-[#6c726b]">No waitlist deposit</span>
              </div>
            </div>
          </div>
        </div>

      </div>
    </section>
  );
};
