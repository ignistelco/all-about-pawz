'use client';

import Link from 'next/link';
import { CircleHelp, GraduationCap, UserRound } from 'lucide-react';
import {
  LEARN_SECTIONS,
  LearnSectionNav,
  LearnSectionShell,
} from '@/components/pawz/customer/learn-sections';

// §6.16.15 More: tools & settings grouped here — the section index, plus
// the profile and help doors. Profile detail stays behind the profile
// page (this page never re-implements it).
export default function LearnMorePage() {
  const tools = LEARN_SECTIONS.filter((s) => !['home', 'more'].includes(s.key));

  return (
    <LearnSectionShell
      active="more"
      title="More"
      intro="Every Learning Center tool in one place, plus your profile and help."
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Link
          href="/customer/settings"
          className="rounded-xl border bg-card p-5 shadow-sm transition-shadow hover:shadow-md"
        >
          <span className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-full bg-primary/10">
              <UserRound className="size-5 text-primary" />
            </span>
            <span>
              <span className="block text-[15px] font-semibold text-foreground">My Profile &amp; Settings</span>
              <span className="block text-[12.5px] text-muted-foreground">
                Your account, profile pages, and learner preferences.
              </span>
            </span>
          </span>
        </Link>
        <Link
          href="/customer/support"
          className="rounded-xl border bg-card p-5 shadow-sm transition-shadow hover:shadow-md"
        >
          <span className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-full bg-primary/10">
              <CircleHelp className="size-5 text-primary" />
            </span>
            <span>
              <span className="block text-[15px] font-semibold text-foreground">Help &amp; Support</span>
              <span className="block text-[12.5px] text-muted-foreground">
                Ask the team anything — replies land in your support thread.
              </span>
            </span>
          </span>
        </Link>
      </div>

      <section aria-label="All learning tools" className="space-y-3">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
          <GraduationCap className="size-4 text-primary" /> All learning tools
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {tools.map((s) => {
            const Icon = s.icon;
            return (
              <Link
                key={s.key}
                href={s.href}
                className="rounded-xl border bg-card p-4 shadow-sm transition-shadow hover:shadow-md"
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="size-5 text-primary" aria-hidden="true" />
                  <span className="text-[14px] font-semibold text-foreground">{s.label}</span>
                </span>
                <span className="mt-1.5 block text-[12px] leading-relaxed text-muted-foreground">
                  {s.blurb}
                </span>
              </Link>
            );
          })}
        </div>
        <div className="pt-2">
          <LearnSectionNav active="more" />
        </div>
      </section>
    </LearnSectionShell>
  );
}
