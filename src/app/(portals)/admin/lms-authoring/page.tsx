'use client';
import Link from 'next/link';
import { LmsAuthoringToolSurface } from '@/components/pawz/LmsAuthoringSurfaces';

// LMS admin — Authoring Tool. The owner-facing authoring surface:
// category tree, course editor, module/lesson ordering with explicit
// Move controls, lesson writing (body, blocks, worked example, quick
// checks), and the one-action publish bridge. The generic table bench
// stays at /admin/lms-curriculum; sibling LMS admin pages are linked
// below the header, the same way they cross-link from the LMS console.
export default function LmsAuthoringPage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Authoring Tool</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          LMS admin — author courses end to end: categories, course, modules, lessons, and publishing to the Learning Center.
        </p>
        <nav aria-label="LMS admin pages" className="mt-3 flex flex-wrap gap-2 text-[12px] font-semibold">
          <Link href="/admin/lms-dashboard" className="rounded-full border border-border px-3 py-1 hover:bg-muted/60">LMS Dashboard</Link>
          <Link href="/admin/lms-curriculum" className="rounded-full border border-border px-3 py-1 hover:bg-muted/60">Curriculum Bench</Link>
          <Link href="/admin/lms-media" className="rounded-full border border-border px-3 py-1 hover:bg-muted/60">Media Library</Link>
          <Link href="/admin/lms-assessment" className="rounded-full border border-border px-3 py-1 hover:bg-muted/60">Assessment</Link>
          <Link href="/admin/lms-enrollment" className="rounded-full border border-border px-3 py-1 hover:bg-muted/60">Enrollment</Link>
        </nav>
      </div>
      <LmsAuthoringToolSurface />
    </div>
  );
}
