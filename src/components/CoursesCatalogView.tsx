'use client';

import React, { useState, useMemo, useEffect } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  Search,
  BookOpen,
  Award,
  Clock,
  ArrowRight,
  PawPrint,
  SlidersHorizontal,
  X,
  Shield,
  Layers,
  
  GraduationCap,
} from 'lucide-react';
import { COURSES_PROGRAMS, ProgramDetails } from '@/lib/courses-data';
import { ALL_CATALOG_MODULES, CatalogModule } from '@/lib/catalog-modules';

// Track code mapping to program id (15 pathways from the Leashed Course Catalog)
const TRACK_CODE_TO_PROGRAM_ID: Record<string, string> = {
  VET: 'vet',
  VTE: 'vte',
  VST: 'vst',
  VPM: 'vpm',
  VTN: 'vtn',
  PVM: 'pvm',
  VPT: 'vpt',
  EQN: 'eqn',
  GRO: 'gro',
  FEL: 'fel',
  ZKA: 'zka',
  PRT: 'prt',
  ABT: 'abt',
  ACA: 'aca',
  GSP: 'gsp',
};

// Pathway category groupings for the filter dropdown
const PATHWAY_CATEGORIES: Record<string, string[]> = {
  veterinary: ['VET', 'VTE', 'VST', 'VTN', 'PVM', 'VPT'], // clinical veterinary tracks
  practice_mgmt: ['VPM', 'GSP'],                          // business/operations tracks
  behavior_training: ['PRT', 'ABT'],                      // training & behavior
  grooming: ['GRO', 'FEL'],                               // grooming tracks
  animal_care: ['ACA', 'ZKA', 'EQN'],                     // entry-level & specialty animal care
};

export function CoursesCatalogView() {
  const [selectedPathway, setSelectedPathway] = useState<string>('all');
  const [selectedLevel, setSelectedLevel] = useState<string>('all');
  const [selectedDuration, setSelectedDuration] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<string>('featured');
  const [viewMode, setViewMode] = useState<'programs' | 'modules'>('programs');
  const [activeCourseModal, setActiveCourseModal] = useState<ProgramDetails | null>(null);

  // LMS half of the catalog: published lms.courses with their real
  // enrollment state (published + published version = enrollable) and
  // author cards. Static tracks are labelled from this data, never
  // assumed enrollable; LMS courses the static file never named get
  // their own section below the programs grid.
  type LmsCatalogCourse = {
    id: string; title: string; code: string | null; slug: string | null;
    description: string | null; category: string | null;
    stateBoardApproved: boolean | null; enrollable: boolean;
    authors: Array<{ name: string | null; title: string | null }>;
  };
  const [lmsCourses, setLmsCourses] = useState<LmsCatalogCourse[]>([]);
  // False "enrollment unavailable" fix: until the catalog fetch resolves,
  // no enrollment claim is rendered at all — an empty lmsCourses before
  // resolution is not evidence that no LMS course exists.
  const [lmsLoaded, setLmsLoaded] = useState(false);
  useEffect(() => {
    fetch('/api/learn/catalog', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { courses: [] }))
      .then((j) => setLmsCourses(Array.isArray(j.courses) ? j.courses : []))
      .catch(() => setLmsCourses([]))
      .finally(() => setLmsLoaded(true));
  }, []);
  const lmsByCode = useMemo(() => {
    const map: Record<string, LmsCatalogCourse> = {};
    for (const c of lmsCourses) if (c.code) map[c.code] = c;
    return map;
  }, [lmsCourses]);
  const staticCodes = new Set(COURSES_PROGRAMS.map((p) => p.code));
  const lmsOnly = lmsCourses.filter((c) => !c.code || !staticCodes.has(c.code));


  // 1. Filtered Modules from ALL_CATALOG_MODULES
  const filteredModules = useMemo(() => {
    return ALL_CATALOG_MODULES.filter((m) => {
      // Pathway filter (modules view)
      if (selectedPathway !== 'all') {
        const allowed = PATHWAY_CATEGORIES[selectedPathway];
        if (allowed && !allowed.includes(m.trackCode)) return false;
      }

      // Course Level filter
      if (selectedLevel !== 'all') {
        if (m.level !== selectedLevel) return false;
      }

      // Search Query filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesCode = m.code.toLowerCase().includes(q);
        const matchesTitle = m.title.toLowerCase().includes(q);
        const matchesDesc = m.description.toLowerCase().includes(q);
        const matchesTrack = m.trackTitle.toLowerCase().includes(q) || m.trackCode.toLowerCase().includes(q);
        const matchesCategory = m.category.toLowerCase().includes(q);
        const matchesSafety = (q.includes('safety') || q.includes('gate')) && !!m.safetyGate;
        const matchesPracticum = q.includes('practicum') && !!m.practicum;

        if (!matchesCode && !matchesTitle && !matchesDesc && !matchesTrack && !matchesCategory && !matchesSafety && !matchesPracticum) {
          return false;
        }
      }

      return true;
    });
  }, [selectedPathway, selectedLevel, searchQuery]);

  // 2. Map of matching modules grouped by program id for rich search previews
  const programMatchingModulesMap = useMemo(() => {
    const map: Record<string, CatalogModule[]> = {};
    if (!searchQuery.trim() && selectedLevel === 'all') return map;

    for (const m of filteredModules) {
      const progId = TRACK_CODE_TO_PROGRAM_ID[m.trackCode];
      if (progId) {
        if (!map[progId]) map[progId] = [];
        map[progId].push(m);
      }
    }
    return map;
  }, [filteredModules, searchQuery, selectedLevel]);

  // 3. Filtered & Sorted Programs
  const filteredPrograms = useMemo(() => {
    const list = COURSES_PROGRAMS.filter((p) => {
      // Pathway filter (programs view)
      if (selectedPathway !== 'all') {
        const allowed = PATHWAY_CATEGORIES[selectedPathway]?.map((c) => c.toLowerCase());
        if (allowed && !allowed.includes(p.id)) return false;
      }

      // Duration filter
      if (selectedDuration === 'short' && p.totalWeeks > 16) return false;
      if (selectedDuration === 'long' && p.totalWeeks <= 16) return false;

      // Course Level filter
      if (selectedLevel !== 'all') {
        const hasLevelModule = ALL_CATALOG_MODULES.some(
          (m) => TRACK_CODE_TO_PROGRAM_ID[m.trackCode] === p.id && m.level === selectedLevel
        );
        if (!hasLevelModule) return false;
      }

      // Search Query filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesTitle = p.title.toLowerCase().includes(q);
        const matchesCode = p.code.toLowerCase().includes(q);
        const matchesSubtitle = p.subtitle.toLowerCase().includes(q);
        const matchesOverview = p.overviewParagraphs.some((para) => para.toLowerCase().includes(q));
        const matchesHighlights = p.terms.some((t) =>
          t.courseHighlights.some(
            (ch) =>
              ch.code.toLowerCase().includes(q) ||
              ch.title.toLowerCase().includes(q) ||
              ch.description.toLowerCase().includes(q)
          )
        );
        const hasMatchedModules = (programMatchingModulesMap[p.id]?.length ?? 0) > 0;
        const matchesSafetyQuery = (q.includes('safety') || q.includes('gate')) && p.terms.some((t) =>
          t.courseHighlights.some((ch) => ch.title.toLowerCase().includes('safety gate'))
        );

        if (
          !matchesTitle &&
          !matchesCode &&
          !matchesSubtitle &&
          !matchesOverview &&
          !matchesHighlights &&
          !hasMatchedModules &&
          !matchesSafetyQuery
        ) {
          return false;
        }
      }

      return true;
    });

    // Sorting
    return [...list].sort((a, b) => {
      if (sortBy === 'hours') return b.totalClockHours - a.totalClockHours;
      if (sortBy === 'weeks') return b.totalWeeks - a.totalWeeks;
      if (sortBy === 'name') return a.title.localeCompare(b.title);
      return 0; // 'featured' keeps original curriculum order
    });
  }, [selectedPathway, selectedDuration, selectedLevel, searchQuery, sortBy, programMatchingModulesMap]);

  const hasActiveFilters =
    selectedPathway !== 'all' ||
    selectedLevel !== 'all' ||
    selectedDuration !== 'all' ||
    searchQuery.trim() !== '';

  const handleResetFilters = () => {
    setSelectedPathway('all');
    setSelectedLevel('all');
    setSelectedDuration('all');
    setSearchQuery('');
  };

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#17191c]">
      {/* Hero Header Banner — split grid: marble/cream left, image right */}
      <section className="grid grid-cols-1 lg:grid-cols-[1fr_1.25fr]">
        <div className="flex flex-col justify-center bg-white px-8 py-16 lg:px-12">
          <div className="flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-[#087b72]" strokeWidth={1.5} />
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#087b72]">ACADEMY CURRICULUM &amp; SYLLABUS</p>
          </div>

          <h1 className="mt-3 font-serif text-[34px] leading-[1.15] text-[#17191c]">
            View All Academy Courses
          </h1>
          <p className="mt-4 max-w-[460px] text-[13px] leading-[1.8] text-[#6c726b]">
            Explore our 15 career pathways and 147 courses. Search by module code, skill, or credential to find your path.
          </p>

          {/* Quick Route Shortcut to Enroll */}
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link href="/learn/enroll" className="inline-flex items-center justify-center gap-2 rounded-full bg-[#087b72] px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-[#126e68]">
              GET STARTED / ENROLL NOW
            </Link>
            <Link href="/learn/classroom" className="inline-flex items-center justify-center gap-2 rounded-full border border-[#eceef0] px-6 py-3 text-sm font-bold text-[#17191c] transition-colors hover:border-[#087b72] hover:text-[#087b72]">
              INTERACTIVE AI CLASSROOM
            </Link>
          </div>

          {/* 3 Pillars */}
          <div className="mt-10 grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-[#eceef0] pt-6">
            <div>
              <div className="flex items-center gap-2 text-[#087b72] mb-1">
                <Award className="w-4 h-4" strokeWidth={1.5} />
                <span className="text-[0.7rem] uppercase tracking-wider font-semibold text-[#6c726b]">15 Pathways</span>
              </div>
              <p className="text-[0.75rem] text-[#6c726b] leading-relaxed">
                Grooming, training, veterinary, behavior, practice management.
              </p>
            </div>

            <div>
              <div className="flex items-center gap-2 text-[#087b72] mb-1">
                <Clock className="w-4 h-4" strokeWidth={1.5} />
                <span className="text-[0.7rem] uppercase tracking-wider font-semibold text-[#6c726b]">Flexible Formats</span>
              </div>
              <p className="text-[0.75rem] text-[#6c726b] leading-relaxed">
                2 to 104 weeks with term-based and hands-on tracks.
              </p>
            </div>

            <div>
              <div className="flex items-center gap-2 text-[#087b72] mb-1">
                <BookOpen className="w-4 h-4" strokeWidth={1.5} />
                <span className="text-[0.7rem] uppercase tracking-wider font-semibold text-[#6c726b]">Hands-on Practice</span>
              </div>
              <p className="text-[0.75rem] text-[#6c726b] leading-relaxed">
                Key skills checks, real animals, and portfolios.
              </p>
            </div>
          </div>
        </div>

        {/* Right Photo Column — bright, no dark overlay */}
        <div className="relative min-h-[300px]">
          <img
            src="/images/pets_caregiver.jpg"
            alt="LEASHED Academy Students"
            className="absolute inset-0 h-full w-full object-cover"
          />
        </div>
      </section>

      {/* Main Catalog View: full-width to align with hero edges */}
      <main className="flex-1 w-full px-0 py-8 lg:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-0">
          {/* Left Sidebar Filters */}
          <aside className="lg:col-span-4 xl:col-span-3 space-y-6 px-8 lg:px-12">
            <div className="bg-white p-6 border border-[#eceef0] sticky top-24">
              {/* Academy Nav Header */}
              <div className="flex items-center justify-between pb-4 border-b border-[#eceef0]">
                <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-[#17191c] uppercase">
                  <BookOpen className="w-4 h-4 text-[#087b72]" />
                  <span>CURRICULUM TRACKS</span>
                </div>
                {hasActiveFilters && (
                  <button
                    onClick={handleResetFilters}
                    className="text-[0.7rem] font-bold text-[#087b72] hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>

              {/* Direct Pathway Quick Links to Syllabus Pages */}
              <div className="py-4 border-b border-[#eceef0] space-y-1 text-xs">
                {COURSES_PROGRAMS.map((prog) => (
                  <Link
                    key={prog.id}
                    href={`/learn/courses/${prog.slug}`}
                    className="flex items-center justify-between py-1.5 px-2 rounded-sm text-[#6c726b] hover:bg-[#f4f5f3] hover:text-[#17191c] font-medium transition-colors"
                  >
                    <span className="truncate">{prog.title}</span>
                    <span className="font-mono text-[0.68rem] text-[#6c726b] bg-[#f4f5f3] px-1.5 py-0.5 rounded">
                      {prog.code}
                    </span>
                  </Link>
                ))}
              </div>

              {/* Filter Controls */}
              <div className="pt-4 space-y-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#17191c] flex items-center gap-2">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#087b72]" />
                  <span>Filter Catalog</span>
                </h3>

                {/* Search Input with Clear Button */}
                <div>
                  <label className="block text-[0.72rem] font-bold text-[#6c726b] uppercase mb-1">
                    Search Course or Skill
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="e.g. VET-101, anatomy, surgical nursing, lion cut..."
                      className="w-full bg-white border border-[#eceef0] rounded-sm pl-3 pr-8 py-2 text-xs text-[#17191c] focus:outline-none focus:border-[#087b72]"
                    />
                    {searchQuery ? (
                      <button
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="absolute right-2.5 top-2.5 text-[#6c726b] hover:text-[#17191c]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <Search className="w-3.5 h-3.5 absolute right-2.5 top-2.5 text-[#6c726b]" />
                    )}
                  </div>
                </div>

                {/* Pathway Dropdown */}
                <div>
                  <label className="block text-[0.72rem] font-bold text-[#6c726b] uppercase mb-1">
                    Pathway
                  </label>
                  <select
                    value={selectedPathway}
                    onChange={(e) => setSelectedPathway(e.target.value)}
                    className="w-full bg-white border border-[#eceef0] rounded-sm px-3 py-2 text-xs text-[#17191c] font-medium focus:outline-none focus:border-[#087b72]"
                  >
                    <option value="all">All Pathways</option>
                    <option value="veterinary">Veterinary Clinical (VET, VTE, VST, VTN, PVM, VPT)</option>
                    <option value="practice_mgmt">Practice Management (VPM, GSP)</option>
                    <option value="behavior_training">Training &amp; Behavior (PRT, ABT)</option>
                    <option value="grooming">Grooming (GRO, FEL)</option>
                    <option value="animal_care">Animal Care (ACA, ZKA, EQN)</option>
                  </select>
                </div>

                {/* Course Level Dropdown */}
                <div>
                  <label className="block text-[0.72rem] font-bold text-[#6c726b] uppercase mb-1">
                    Course Level
                  </label>
                  <select
                    value={selectedLevel}
                    onChange={(e) => setSelectedLevel(e.target.value)}
                    className="w-full bg-white border border-[#eceef0] rounded-sm px-3 py-2 text-xs text-[#17191c] font-medium focus:outline-none focus:border-[#087b72]"
                  >
                    <option value="all">All Levels (100–400)</option>
                    <option value="100">100 Level – Foundation &amp; Safety</option>
                    <option value="200">200 Level – Core Skills</option>
                    <option value="300">300 Level – Advanced Skills</option>
                    <option value="400">400 Level – Hands-on Practice &amp; Capstone</option>
                  </select>
                </div>

                {/* Duration Filter */}
                <div>
                  <label className="block text-[0.72rem] font-bold text-[#6c726b] uppercase mb-1">
                    Duration
                  </label>
                  <select
                    value={selectedDuration}
                    onChange={(e) => setSelectedDuration(e.target.value)}
                    className="w-full bg-white border border-[#eceef0] rounded-sm px-3 py-2 text-xs text-[#17191c] font-medium focus:outline-none focus:border-[#087b72]"
                  >
                    <option value="all">All Durations</option>
                    <option value="short">Short Courses (≤ 16 Weeks)</option>
                    <option value="long">Comprehensive Programs (&gt; 16 Weeks)</option>
                  </select>
                </div>

                {/* Suggested Quick Search Chips */}
                <div className="pt-2">
                  <div className="text-[0.68rem] font-bold uppercase tracking-wider text-[#6c726b] mb-1.5">
                    Popular Inquiries
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {['Anatomy', 'VET-101', 'PRT-104', 'Surgical Nursing', 'Bathing', 'Obedience'].map((term) => (
                      <button
                        key={term}
                        onClick={() => setSearchQuery(term)}
                        className={`text-[0.68rem] px-2 py-0.5 rounded-sm border transition-colors ${
                          searchQuery.toLowerCase() === term.toLowerCase()
                            ? 'bg-[#087b72] text-white border-orange-700'
                            : 'bg-[#f4f5f3] text-[#6c726b] border-[#eceef0] hover:bg-[#dcebe6]'
                        }`}
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Advisor Callout Card */}
              <div className="mt-6 p-4 rounded-none bg-[#17191c] text-white">
                <div className="w-8 h-8 rounded-full bg-[#dcebe6] text-[#17191c] flex items-center justify-center mb-2.5">
                  <PawPrint className="w-4 h-4" />
                </div>
                <h4 className="font-serif text-sm font-bold mb-1">
                  Need Help Choosing?
                </h4>
                <p className="text-[0.75rem] text-white/80 leading-relaxed mb-3">
                  Talk to an admissions advisor to map your background to the best pathway.
                </p>
                <Link
                  href="/learn/enroll"
                  className="block text-center py-1.5 px-3 rounded-sm bg-white/10 hover:bg-white/20 text-[#dcebe6] text-xs font-bold transition-colors border border-white/15"
                >
                  Start Enrollment &amp; Advising
                </Link>
              </div>
            </div>
          </aside>

          {/* Right Main Catalog Content */}
          <section className="lg:col-span-8 xl:col-span-9 space-y-6 px-8 lg:px-12">
            {/* Top Toolbar: View Switcher + Count + Sort */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-[#eceef0]">
              {/* Tabs: Programs vs Modules */}
              <div className="flex items-center gap-1.5 bg-[#f4f5f3] p-1 rounded-none">
                <button
                  onClick={() => setViewMode('programs')}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-sm text-xs font-bold transition-all ${
                    viewMode === 'programs'
                      ? 'bg-white text-[#17191c] shadow-sm'
                      : 'text-[#6c726b] hover:text-[#17191c]'
                  }`}
                >
                  <BookOpen className="w-3.5 h-3.5 text-[#087b72]" />
                  <span>Programs &amp; Tracks</span>
                  <span className="text-[0.68rem] px-1.5 py-0.2 rounded-full bg-[#dcebe6] text-[#17191c]">
                    {filteredPrograms.length}
                  </span>
                </button>

                <button
                  onClick={() => setViewMode('modules')}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-sm text-xs font-bold transition-all ${
                    viewMode === 'modules'
                      ? 'bg-white text-[#17191c] shadow-sm'
                      : 'text-[#6c726b] hover:text-[#17191c]'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5 text-[#087b72]" />
                  <span>Course Modules Catalog</span>
                  <span className="text-[0.68rem] px-1.5 py-0.2 rounded-full bg-[#dcebe6] text-[#17191c]">
                    {filteredModules.length}
                  </span>
                </button>
              </div>

              {/* Sort By Dropdown */}
              <div className="flex items-center gap-2 self-end sm:self-auto">
                <span className="text-xs text-[#6c726b]">Sort by</span>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="bg-white border border-[#eceef0] rounded-sm px-2.5 py-1 text-xs text-[#17191c] font-medium focus:outline-none"
                >
                  <option value="featured">Featured (Curriculum Order)</option>
                  <option value="hours">Hours (High to Low)</option>
                  <option value="weeks">Duration (Weeks)</option>
                  <option value="name">Title (A-Z)</option>
                </select>
              </div>
            </div>

            {/* Active search summary notice */}
            {searchQuery && (
              <div className="p-3 bg-[#f4f5f3] rounded-none border border-[#eceef0] flex items-center justify-between text-xs text-[#6c726b]">
                <div>
                  Showing results for &ldquo;<strong>{searchQuery}</strong>&rdquo; across{' '}
                  <strong>{filteredPrograms.length}</strong> programs and{' '}
                  <strong>{filteredModules.length}</strong> course modules.
                </div>
                <button
                  onClick={() => setSearchQuery('')}
                  className="text-xs font-bold text-[#087b72] hover:underline"
                >
                  Clear search
                </button>
              </div>
            )}

            {/* VIEW MODE 1: PROGRAMS & TRACKS */}
            {viewMode === 'programs' && (
              <>
                {filteredPrograms.length === 0 ? (
                  <div className="bg-white rounded-none p-12 text-center border border-[#eceef0] space-y-4">
                    <div className="w-12 h-12 rounded-full bg-[#f4f5f3] text-[#087b72] flex items-center justify-center mx-auto">
                      <Search className="w-6 h-6" />
                    </div>
                    <h3 className="font-serif text-lg font-bold text-[#17191c]">No programs found</h3>
                    <p className="text-xs text-[#6c726b] max-w-md mx-auto">
                      We couldn&rsquo;t find any programs matching your current search or filter combination.
                    </p>
                    <button
                      onClick={handleResetFilters}
                      className="px-4 py-2 rounded-full bg-[#087b72] text-white font-bold text-xs hover:bg-[#126e68] transition-colors"
                    >
                      Reset All Filters
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {filteredPrograms.map((program) => {
                      const matchedModules = programMatchingModulesMap[program.id] || [];
                      return (
                        <div
                          key={program.id}
                          className="bg-white rounded-none border border-[#eceef0] overflow-hidden shadow-xs hover:shadow-md hover:border-[#087b72] transition-all flex flex-col justify-between"
                        >
                          <div>
                            {/* Top Image Banner with Badges - Crisp & Bright */}
                            <div className="relative w-full aspect-[16/9] bg-[#f4f5f3] overflow-hidden">
                              <Image
                                src={program.heroImage}
                                alt={program.title}
                                fill
                                sizes="(max-width: 768px) 100vw, 50vw"
                                className="object-cover object-center brightness-100 contrast-[1.01] transition-transform duration-500 hover:scale-105"
                                referrerPolicy="no-referrer"
                              />
                            </div>

                            {/* Card Body */}
                            <div className="p-5">
                              <h3 className="font-serif text-lg font-bold text-[#17191c] leading-snug mb-1.5 line-clamp-1">
                                {program.title}
                              </h3>
                              <p className="text-xs text-[#6c726b] leading-relaxed mb-4 line-clamp-2">
                                {program.subtitle}
                              </p>

                              {/* LMS enrollment state for this track — from
                                  the published LMS course, never assumed. */}
                              {(() => {
                                if (!lmsLoaded) {
                                  return (
                                    <p className="text-xs text-[#6c726b] mb-4">
                                      Checking enrollment…
                                    </p>
                                  );
                                }
                                const lms = lmsByCode[program.code];
                                if (!lms) {
                                  return (
                                    <p className="text-xs text-[#6c726b] mb-4">
                                      Catalog listing only — no LMS course yet, enrollment unavailable.
                                    </p>
                                  );
                                }
                                return (
                                  <p className="text-xs text-[#17191c] mb-4">
                                    {lms.enrollable
                                      ? 'Open for enrollment.'
                                      : 'Not yet enrollable — curriculum not published.'}
                                    {lms.authors.length > 0 && (
                                      <> Taught by {lms.authors.map((a) => a.name ?? 'Instructor').join(', ')}.</>
                                    )}
                                    {lms.stateBoardApproved === true && ' State board approved.'}
                                  </p>
                                );
                              })()}

                              {/* 3 Metric Pills */}
                              <div className="grid grid-cols-3 gap-2 p-2.5 rounded-none bg-white border border-[#eceef0] text-center mb-4">
                                <div>
                                  <div className="text-[0.68rem] text-[#6c726b] font-semibold uppercase">Duration</div>
                                  <div className="text-xs font-bold text-[#17191c]">{program.totalWeeks} Wks</div>
                                </div>
                                <div className="border-x border-[#eceef0]">
                                  <div className="text-[0.68rem] text-[#6c726b] font-semibold uppercase">Modules</div>
                                  <div className="text-xs font-bold text-[#17191c]">{program.totalModules}</div>
                                </div>
                                <div>
                                  <div className="text-[0.68rem] text-[#6c726b] font-semibold uppercase">Hours</div>
                                  <div className="text-xs font-bold text-[#17191c]">{program.totalClockHours}</div>
                                </div>
                              </div>

                              {/* Matched Modules Indicator (when user searches) */}
                              {matchedModules.length > 0 && searchQuery && (
                                <div className="mb-4 p-2.5 rounded-none bg-[#dcebe6]/70 border border-[#087b72]/30 text-xs">
                                  <div className="text-[0.68rem] font-bold text-[#17191c] uppercase tracking-wider mb-1.5 flex items-center gap-1">
                                    
                                    <span>Matched Courses in this Track ({matchedModules.length})</span>
                                  </div>
                                  <div className="space-y-1">
                                    {matchedModules.slice(0, 2).map((m) => (
                                      <div key={m.code} className="flex items-center gap-1.5 text-[0.72rem] text-[#17191c]">
                                        <span className="font-mono font-bold text-[#087b72]">{m.code}:</span>
                                        <span className="truncate">{m.title}</span>
                                        {m.safetyGate && (
                                          <span className="shrink-0 text-[0.62rem] px-1 rounded bg-[#087b72]/10 text-[#087b72] font-bold">
                                            Key Skills Check
                                          </span>
                                        )}
                                      </div>
                                    ))}
                                    {matchedModules.length > 2 && (
                                      <button
                                        onClick={() => setViewMode('modules')}
                                        className="text-[0.68rem] font-bold text-[#087b72] hover:underline block pt-1"
                                      >
                                        + {matchedModules.length - 2} more matching modules in catalog →
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )}

                              {/* 4 Term Breadcrumb Pills */}
                              <div className="space-y-1.5 mb-4">
                                <div className="text-[0.68rem] font-bold uppercase tracking-wider text-[#6c726b]">
                                  4-Term Integrated Curriculum:
                                </div>
                                <div className="grid grid-cols-2 gap-1.5 text-[0.72rem] text-[#6c726b]">
                                  {program.terms.map((t) => (
                                    <div
                                      key={t.termNumber}
                                      className="px-2 py-1 rounded-sm bg-[#f4f5f3] border border-[#eceef0] truncate font-medium flex items-center gap-1"
                                    >
                                      <span className="font-bold text-[#087b72]">T{t.termNumber}:</span>
                                      <span className="truncate">{t.name}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* Card Actions Footer */}
                          <div className="p-5 pt-0 flex items-center justify-between gap-3 border-t border-[#eceef0] mt-2">
                            {/* Basic Info Quick Modal Button */}
                            <button
                              onClick={() => setActiveCourseModal(program)}
                              className="text-xs font-semibold text-[#6c726b] hover:text-[#17191c] underline underline-offset-2"
                            >
                              Quick Overview
                            </button>

                            {/* See More Button Routing to Dedicated Course Page & Syllabus */}
                            <Link
                              href={`/learn/courses/${program.slug}`}
                              className="inline-flex items-center justify-center gap-2 rounded-full bg-[#087b72] px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-[#126e68]"
                            >
                              <span>Full Syllabus &amp; Schedule</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {/* LMS-only published courses: in the LMS catalog but not
                in the static tracks above. Same enrollment rule — no
                enroll link unless the course is actually enrollable. */}
            {viewMode === 'programs' && lmsOnly.length > 0 && (
              <div className="mt-10 space-y-4">
                <h2 className="font-serif text-lg font-bold text-[#17191c]">
                  Published academy courses not in the static tracks
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {lmsOnly.map((c) => (
                    <div key={c.id} className="bg-white rounded-none border border-[#eceef0] overflow-hidden shadow-xs p-5">
                      <h3 className="font-serif text-lg font-bold text-[#17191c] leading-snug mb-1.5">{c.title}</h3>
                      {c.description && (
                        <p className="text-xs text-[#6c726b] leading-relaxed mb-3 line-clamp-2">{c.description}</p>
                      )}
                      <p className="text-xs text-[#17191c] mb-3">
                        {c.enrollable ? 'Open for enrollment.' : 'Not yet enrollable — curriculum not published.'}
                        {c.authors.length > 0 && (
                          <> Taught by {c.authors.map((a) => a.name ?? 'Instructor').join(', ')}.</>
                        )}
                        {c.stateBoardApproved === true && ' State board approved.'}
                      </p>
                      {c.enrollable && c.slug && (
                        <Link
                          href={`/learn/courses/${c.slug}/enroll`}
                          className="inline-flex items-center justify-center gap-2 rounded-full bg-[#087b72] px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-[#126e68]"
                        >
                          Enroll <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* VIEW MODE 2: COURSE MODULES CATALOG (ALL 147 MODULES) */}
            {viewMode === 'modules' && (
              <div className="space-y-4">
                <div className="bg-white rounded-none p-5 border border-[#eceef0] shadow-sm">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#eceef0]">
                    <div>
                      <h2 className="font-serif text-lg font-bold text-[#17191c]">
                        Academic Course Modules Catalog
                      </h2>
                      <p className="text-xs text-[#6c726b]">
                        Showing {filteredModules.length} courses
                      </p>
                    </div>
                    {hasActiveFilters && (
                      <button
                        onClick={handleResetFilters}
                        className="text-xs font-bold text-[#087b72] hover:underline self-start sm:self-auto"
                      >
                        Reset All Filters
                      </button>
                    )}
                  </div>

                  {filteredModules.length === 0 ? (
                    <div className="py-12 text-center space-y-3">
                      <div className="w-12 h-12 rounded-full bg-[#f4f5f3] text-[#087b72] flex items-center justify-center mx-auto">
                        <Search className="w-6 h-6" />
                      </div>
                      <h3 className="font-serif text-base font-bold text-[#17191c]">No matching course modules found</h3>
                      <p className="text-xs text-[#6c726b] max-w-md mx-auto">
                        Try clearing or modifying your search terms to explore modules across all 6 pathways.
                      </p>
                      <button
                        onClick={handleResetFilters}
                        className="px-4 py-2 rounded-full bg-[#087b72] text-white font-bold text-xs hover:bg-[#126e68] transition-colors"
                      >
                        Clear Filters
                      </button>
                    </div>
                  ) : (
                    <div className="divide-y divide-[#eceef0] mt-2">
                      {filteredModules.map((m) => (
                        <div
                          key={m.code}
                          className="py-4 hover:bg-[#f4f5f3] px-3 -mx-3 rounded-none transition-colors flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                        >
                          <div className="space-y-1.5 flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#dcebe6] text-[#17191c]">
                                {m.code}
                              </span>
                              <span className="text-[0.68rem] font-bold uppercase tracking-wider text-[#087b72] bg-[#f4f5f3] px-2 py-0.5 rounded">
                                {m.trackTitle}
                              </span>
                              <span className="text-[0.68rem] text-[#6c726b] bg-[#f4f5f3] px-2 py-0.5 rounded">
                                Term {m.term} • Level {m.level}
                              </span>
                              {m.safetyGate && (
                                <span className="inline-flex items-center gap-1 text-[0.68rem] font-bold px-2 py-0.5 rounded bg-[#087b72] text-white">
                                  <Shield className="w-3 h-3" />
                                  <span>Key Skills Check</span>
                                </span>
                              )}
                              {m.practicum && (
                                <span className="inline-flex items-center gap-1 text-[0.68rem] font-bold px-2 py-0.5 rounded bg-[#17191c] text-white">
                                  <span>Hands-on Practice</span>
                                </span>
                              )}
                            </div>

                            <h3 className="font-serif text-base font-bold text-[#17191c]">
                              {m.title}
                            </h3>

                            <p className="text-xs text-[#6c726b] leading-relaxed">
                              {m.description}
                            </p>
                          </div>

                          <div className="sm:text-right shrink-0 flex sm:flex-col items-center sm:items-end justify-between gap-2">
                            <div className="text-xs font-bold text-[#17191c] bg-[#f4f5f3] sm:bg-transparent px-2.5 py-1 sm:p-0 rounded-sm">
                              {m.hours} Hours
                            </div>
                            <Link
                              href={`/learn/courses/${m.slug}`}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#087b72] hover:bg-[#126e68] text-white font-bold text-[0.72rem] transition-colors"
                            >
                              <span>View Track &amp; Syllabus</span>
                              <ArrowRight className="w-3 h-3" />
                            </Link>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Bottom Promo Banner */}
            <div className="mt-12 rounded-none bg-[#17191c] text-white p-8 relative overflow-hidden flex flex-col md:flex-row items-center justify-between gap-6 shadow-sm">
              <div className="max-w-xl z-10">
                <span className="text-[0.7rem] uppercase tracking-widest text-[#087b72] font-bold block mb-1">
                  CAREER OPPORTUNITY
                </span>
                <h3 className="font-serif text-2xl font-bold mb-2">
                  More Than a School — It’s a Future in Pet Care.
                </h3>
                <p className="text-xs text-white/80 leading-relaxed">
                  Build your hands-on skills, earn your credentials, and launch or advance the pet care business you want.
                </p>
              </div>

              <div className="z-10 shrink-0 flex flex-wrap gap-3">
                <Link
                  href="/learn/enroll"
                  className="px-6 py-3 rounded-full bg-[#dcebe6] hover:bg-[#cfe3dd] text-[#17191c] font-bold text-xs transition-colors shadow-sm inline-flex items-center gap-2"
                >
                  <span>Get Started / Enroll</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </section>
        </div>
      </main>

      {/* Quick Info Modal */}
      {activeCourseModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-none max-w-xl w-full p-6 sm:p-8 shadow-2xl border border-[#eceef0] relative max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setActiveCourseModal(null)}
              aria-label="Close dialog"
              className="absolute top-4 right-4 text-[#6c726b] hover:text-[#17191c] text-xl font-bold w-8 h-8 rounded-full bg-[#f4f5f3] flex items-center justify-center"
            >
              ×
            </button>

            <span className="text-[0.7rem] font-bold text-[#087b72] uppercase tracking-widest block mb-1">
              {activeCourseModal.code} • {activeCourseModal.credential}
            </span>
            <h3 className="font-serif text-2xl font-bold text-[#17191c] mb-2">
              {activeCourseModal.title}
            </h3>
            <p className="text-xs text-[#6c726b] leading-relaxed mb-6">
              {activeCourseModal.subtitle}
            </p>

            <div className="grid grid-cols-3 gap-3 p-3 rounded-none bg-white border border-[#eceef0] text-center mb-6">
              <div>
                <div className="text-[0.68rem] text-[#6c726b] uppercase font-bold">Total Duration</div>
                <div className="text-sm font-bold text-[#17191c]">{activeCourseModal.totalWeeksFormatted}</div>
              </div>
              <div className="border-x border-[#eceef0]">
                <div className="text-[0.68rem] text-[#6c726b] uppercase font-bold">Modules</div>
                <div className="text-sm font-bold text-[#17191c]">{activeCourseModal.totalModules}</div>
              </div>
              <div>
                <div className="text-[0.68rem] text-[#6c726b] uppercase font-bold">Instruction</div>
                <div className="text-sm font-bold text-[#17191c]">{activeCourseModal.totalClockHours} Hours</div>
              </div>
            </div>

            <div className="space-y-3 mb-6">
              <h4 className="font-serif text-sm font-bold text-[#17191c]">
                4-Term Progression Outline:
              </h4>
              {activeCourseModal.terms.map((t) => (
                <div key={t.termNumber} className="p-2.5 rounded-sm bg-[#f4f5f3] border border-[#eceef0] text-xs">
                  <div className="font-bold text-[#17191c] flex items-center justify-between">
                    <span>Term {t.termNumber}: {t.name}</span>
                    <span className="text-[#6c726b] font-normal">{t.clockHours} hrs • {t.durationWeeks}</span>
                  </div>
                  <p className="text-[0.72rem] text-[#6c726b] mt-0.5">{t.description}</p>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#eceef0]">
              <Link
                href="/learn/enroll"
                onClick={() => setActiveCourseModal(null)}
                className="px-4 py-2 rounded-full bg-[#dcebe6] text-[#17191c] font-bold text-xs hover:bg-[#cfe3dd] transition-colors"
              >
                Enroll Now
              </Link>

              <Link
                href={`/learn/courses/${activeCourseModal.slug}`}
                className="px-5 py-2 rounded-full bg-[#087b72] hover:bg-[#126e68] text-white font-bold text-xs transition-colors flex items-center gap-1.5"
              >
                <span>Full Syllabus &amp; Catalog</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
