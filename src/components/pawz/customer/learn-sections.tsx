'use client';

// ============================================================================
// Learning Center section pages — the pages behind the classroom canvas
// components (Customer Portal Tree §6.16). The canvas carries the
// components in one surface; each dock destination also has a real page
// here in the customer portal, on the portal design system, fed by
// GET /api/customer/learn/sections (learner-scoped, real lms rows,
// honest empty states — the LMS data is thin today, and the pages say
// so rather than dressing up samples).
// ============================================================================

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CalendarDays,
  ClipboardList,
  FolderOpen,
  GraduationCap,
  HelpCircle,
  House,
  Layers,
  Library,
  MessageSquare,
  NotebookPen,
  Share2,
  StickyNote,
  Trophy,
  Video,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

export interface LearnSectionDef {
  key: string;
  label: string;
  href: string;
  icon: typeof House;
  blurb: string;
}

// The §6.16.1.2 bottom dock, as portal pages. Home is /customer/learn.
export const LEARN_SECTIONS: LearnSectionDef[] = [
  { key: 'home', label: 'Home', href: '/customer/learn', icon: House, blurb: 'Your courses, progress, and catalog' },
  { key: 'lessons', label: 'Lessons', href: '/customer/learn/lessons', icon: BookOpen, blurb: 'Every lesson in your enrolled courses' },
  { key: 'assignments', label: 'Assignments', href: '/customer/learn/assignments', icon: ClipboardList, blurb: 'Work your courses have assigned' },
  { key: 'quizzes', label: 'Quizzes', href: '/customer/learn/quizzes', icon: HelpCircle, blurb: 'Checks and your attempts so far' },
  { key: 'grades', label: 'Grades', href: '/customer/learn/grades', icon: Trophy, blurb: 'Your grade book — scores and feedback' },
  { key: 'notes', label: 'Notes', href: '/customer/learn/notes', icon: StickyNote, blurb: 'Notes you have kept while learning' },
  { key: 'books', label: 'Books / Reads', href: '/customer/learn/books', icon: Library, blurb: 'Reading lists and reading progress' },
  { key: 'calendar', label: 'Calendar', href: '/customer/learn/calendar', icon: CalendarDays, blurb: 'Live sessions and cohort events' },
  { key: 'messages', label: 'Messages', href: '/customer/learn/messages', icon: MessageSquare, blurb: 'School messages and conversations' },
  { key: 'files', label: 'Files / Uploads', href: '/customer/learn/files', icon: FolderOpen, blurb: 'Files you have uploaded' },
  { key: 'notebook', label: 'Notebook', href: '/customer/learn/notebook', icon: NotebookPen, blurb: 'Your notebook sections and pages' },
  { key: 'media', label: 'Media', href: '/customer/learn/media', icon: Layers, blurb: 'Published course media' },
  { key: 'meet', label: 'Meet', href: '/customer/learn/meet', icon: Video, blurb: 'Live sessions for your courses' },
  { key: 'share', label: 'Share', href: '/customer/learn/share', icon: Share2, blurb: 'Your share links and study groups' },
  { key: 'more', label: 'More', href: '/customer/learn/more', icon: GraduationCap, blurb: 'Tools, settings, and help' },
];

export function LearnSectionNav({ active }: { active: string }) {
  return (
    <nav aria-label="Learning Center sections" className="flex flex-wrap gap-1.5">
      {LEARN_SECTIONS.map((s) => {
        const Icon = s.icon;
        const isActive = s.key === active;
        return (
          <Link
            key={s.key}
            href={s.href}
            aria-current={isActive ? 'page' : undefined}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-colors',
              isActive
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground',
            )}
          >
            <Icon className="size-3.5" aria-hidden="true" />
            {s.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function useLearnSection<T = any>(section: string) {
  const [data, setData] = useState<T | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch(`/api/customer/learn/sections?section=${encodeURIComponent(section)}`)
      .then(async (r) => {
        if (r.status === 401) {
          setUnauthorized(true);
          return null;
        }
        if (!r.ok) {
          setPageError('Could not load this page right now.');
          return null;
        }
        return r.json();
      })
      .then((d) => {
        if (!d) return;
        setData(d as T);
        setPageError(null);
      })
      .catch(() => setPageError('Could not load this page right now.'));
  }, [section]);

  useEffect(() => {
    load();
  }, [load]);

  const loading = data === null && !unauthorized && !pageError;
  return { data, unauthorized, pageError, loading, reload: load };
}

export function LearnSectionShell({
  active,
  title,
  intro,
  children,
}: {
  active: string;
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-6 md:p-8">
      <div>
        <Link
          href="/customer/learn"
          className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-primary underline-offset-2 hover:underline"
        >
          <ArrowLeft className="size-3.5" />
          My Learning
        </Link>
        <p className="mt-3 text-[10.5px] font-bold uppercase tracking-[0.22em] text-primary">
          Learning Center
        </p>
        <h1 className="mt-1.5 text-[28px] font-semibold leading-tight text-foreground">
          {title}
        </h1>
        <p className="mt-1 text-[13.5px] text-muted-foreground">{intro}</p>
      </div>
      <LearnSectionNav active={active} />
      {children}
    </div>
  );
}

export function LearnSectionStates({
  unauthorized,
  pageError,
  loading,
  onRetry,
}: {
  unauthorized: boolean;
  pageError: string | null;
  loading: boolean;
  onRetry: () => void;
}) {
  if (unauthorized) {
    return (
      <div className="rounded-xl border bg-card p-8 text-center shadow-sm">
        <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-muted">
          <GraduationCap className="size-7 text-primary" />
        </div>
        <h2 className="mt-4 text-[20px] font-semibold text-foreground">
          Sign in to open your classroom
        </h2>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted-foreground">
          Your session has expired. Sign in again to see your learning.
        </p>
        <Button
          asChild
          className="mt-5 h-10 rounded-lg px-5 text-[12px] font-bold uppercase tracking-[0.12em]"
        >
          <Link href="/access-customer">Sign in</Link>
        </Button>
      </div>
    );
  }
  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-32 rounded-xl" />
      </div>
    );
  }
  if (pageError) {
    return (
      <div className="rounded-xl border bg-card p-6 text-center shadow-sm">
        <AlertTriangle className="mx-auto size-7 text-warning" />
        <p className="mt-3 text-[14px] font-medium text-foreground">{pageError}</p>
        <Button
          variant="outline"
          onClick={onRetry}
          className="mt-4 h-10 rounded-lg text-[12px] font-semibold"
        >
          Try again
        </Button>
      </div>
    );
  }
  return null;
}

export function LearnEmptyState({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof House;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border bg-card p-8 text-center shadow-sm">
      <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-muted">
        <Icon className="size-7 text-primary" />
      </div>
      <h2 className="mt-4 text-[18px] font-semibold text-foreground">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-md text-[13.5px] leading-relaxed text-muted-foreground">
        {children}
      </p>
    </div>
  );
}

export const prettyDateTime = (iso: string | null): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
};

export const prettyDate = (iso: string | null): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};
