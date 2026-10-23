'use client';

import React, { useEffect, useState } from 'react';

// ============================================================================
// LMS Cluster 5 — Skills, Credentials & Gamification surfaces.
//
// Component-coverage doctrine (Sunny, 2026-10-13): every table gets its
// component, shaped to the real lms.* columns (verified live against
// information_schema), standing in the shell now; hooks/APIs spin up fast
// later (after courses are authored). A component standing ready with an
// honest state is COMPLETE — it never shows demo data.
//
// This file carries ONLY the homes the component map marked owed for
// Cluster 5 (19 tables). No Cluster 5 table had a real component before
// this file — the skills / credentials / badges console tabs were
// DomainTabShell placeholders.
//
// Read status today:
//   LIVE — skills, skill_domains, badges, and credentials ride the
//   existing /api/admin/lms/* routes (the same adminList pattern as the
//   earlier clusters). Everything else renders its real column structure
//   with a standing-ready state until its read API lands.
//   All 19 tables hold 0 rows today, so live sections honestly render
//   their empty state when the route answers.
// ============================================================================

type Row = Record<string, any>;

interface ColDef {
  label: string;
  get: (r: Row) => string;
  right?: boolean;
}

// ------------------------------------------------------------------ helpers

const dash = '—';

function s(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  return String(v);
}

function idShort(v: any): string {
  const t = s(v);
  return t === dash ? dash : t.length > 13 ? `${t.slice(0, 8)}…` : t;
}

function dDate(v: any): string {
  if (!v) return dash;
  const dt = new Date(v);
  return Number.isNaN(dt.getTime()) ? s(v) : dt.toLocaleDateString();
}

function dDateTime(v: any): string {
  if (!v) return dash;
  const dt = new Date(v);
  return Number.isNaN(dt.getTime())
    ? s(v)
    : `${dt.toLocaleDateString()} ${dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function pct(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const n = Number(v);
  return Number.isNaN(n) ? s(v) : `${n.toFixed(1)}%`;
}

function boolYN(v: any): string {
  if (v === null || v === undefined) return dash;
  return v ? 'Yes' : 'No';
}

function trunc(v: any, max = 90): string {
  const t = s(v);
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

function num(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const n = Number(v);
  return Number.isNaN(n) ? s(v) : n.toLocaleString();
}

function signedPoints(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const n = Number(v);
  if (Number.isNaN(n)) return s(v);
  return n > 0 ? `+${n.toLocaleString()}` : n.toLocaleString();
}

function strList(v: any): string {
  if (!Array.isArray(v) || v.length === 0) return dash;
  return v.map(String).join(', ');
}

function rankingsCount(v: any): string {
  return Array.isArray(v) ? String(v.length) : dash;
}

function period(a: any, b: any): string {
  if (!a && !b) return dash;
  return `${dDate(a)} – ${dDate(b)}`;
}

/** credential_requirements points at exactly one target per row. */
function requirementTarget(r: Row): string {
  if (r.skill_id) return `Skill ${idShort(r.skill_id)}`;
  if (r.course_id) return `Course ${idShort(r.course_id)}`;
  if (r.module_id) return `Module ${idShort(r.module_id)}`;
  if (r.required_clock_hours !== null && r.required_clock_hours !== undefined) {
    return `${s(r.required_clock_hours)} clock hours`;
  }
  return dash;
}

// ------------------------------------------------------------- data loading

interface ListState {
  rows: Row[] | null; // null = still loading (live sections only)
  live: boolean; // true only when the API actually returned rows data
}

function useLmsList(path: string): ListState {
  const [state, setState] = useState<ListState>({ rows: null, live: false });
  useEffect(() => {
    let cancelled = false;
    fetch(path)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return;
        if (d && Array.isArray(d.data) && !d._empty) {
          setState({ rows: d.data as Row[], live: true });
        } else {
          // Route exists but the lms schema read is not exposed yet — the
          // component stands ready rather than claiming an empty table.
          setState({ rows: [], live: false });
        }
      })
      .catch(() => {
        if (!cancelled) setState({ rows: [], live: false });
      });
    return () => {
      cancelled = true;
    };
  }, [path]);
  return state;
}

function useSkillDomainNames(): Record<string, string> {
  const domains = useLmsList('/api/admin/lms/skill_domains?limit=200');
  const map: Record<string, string> = {};
  if (domains.live && domains.rows) {
    for (const d of domains.rows) {
      if (d.id && d.name) map[String(d.id)] = String(d.name);
    }
  }
  return map;
}

function usePathwayNames(): Record<string, string> {
  const pathways = useLmsList('/api/admin/lms/pathways?limit=200');
  const map: Record<string, string> = {};
  if (pathways.live && pathways.rows) {
    for (const p of pathways.rows) {
      if (p.id && p.name) map[String(p.id)] = String(p.name);
    }
  }
  return map;
}

// ------------------------------------------------------------ shell pieces

function StatGrid({ stats }: { stats: { label: string; value: string; sub: string }[] }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      {stats.map((c) => (
        <div key={c.label} className="border border-border bg-card rounded-xl p-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{c.label}</p>
          <p className="text-3xl font-bold text-foreground mt-2">{c.value}</p>
          <p className="text-[11px] text-muted-foreground mt-1">{c.sub}</p>
        </div>
      ))}
    </div>
  );
}

function SurfaceIntro({ children }: { children: React.ReactNode }) {
  return <p className="text-[13px] text-muted-foreground max-w-3xl">{children}</p>;
}

function LmsTableSection({
  title,
  description,
  table,
  columns,
  rows,
  live,
  panelOf,
}: {
  title: string;
  description: string;
  table: string;
  columns: ColDef[];
  rows?: Row[] | null;
  live: boolean;
  panelOf?: string;
}) {
  return (
    <div className={`space-y-3 ${panelOf ? 'pl-4 border-l-2 border-muted' : ''}`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
          <p className="text-[13px] text-muted-foreground mt-0.5">{description}</p>
        </div>
        <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded bg-muted/60 text-muted-foreground">
          lms.{table}
          {panelOf ? ` · panel of ${panelOf}` : ''}
          {live ? ' · live read' : ' · API pending'}
        </span>
      </div>
      <div className="border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted/20">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.label}
                  className={`px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground ${col.right ? 'text-right' : 'text-left'}`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {live && rows === null && (
              <tr className="border-t border-border">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                  Loading…
                </td>
              </tr>
            )}
            {live && rows !== null && rows !== undefined && rows.length > 0 &&
              rows.map((r, i) => (
                <tr key={String(r.id ?? i)} className="border-t border-border">
                  {columns.map((col) => (
                    <td
                      key={col.label}
                      className={`px-4 py-2 text-[13px] text-foreground ${col.right ? 'text-right' : 'text-left'}`}
                    >
                      {col.get(r)}
                    </td>
                  ))}
                </tr>
              ))}
            {live && rows !== null && rows !== undefined && rows.length === 0 && (
              <tr className="border-t border-border">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                  No records in lms.{table} yet.
                </td>
              </tr>
            )}
            {!live && (
              <tr className="border-t border-border">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                  Surface ready — shaped to lms.{table}. Its read API spins up after courses are authored; no records are shown until then.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ============================================================================
// SKILLS REGISTRY — the skill domains and the skills inside them, the
// per-learner progress against those skills, and instructor sign-offs
// (with the event stream behind each sign-off as a panel).
// Mounted as the console Skills tab AND on /admin/lms-skills.
// ============================================================================

export function SkillsRegistrySurface() {
  const skillProgressList = useLmsList('/api/admin/lms/skill_progress?limit=200');
  const skillSignoffsList = useLmsList('/api/admin/lms/skill_signoffs?limit=200');
  const skillSignoffEventsList = useLmsList('/api/admin/lms/skill_signoff_events?limit=200');
  const skills = useLmsList('/api/admin/lms/skills?limit=200');
  const domains = useLmsList('/api/admin/lms/skill_domains?limit=200');
  const domainNames = useSkillDomainNames();
  const domainName = (r: Row) => domainNames[String(r.skill_domain_id)] || idShort(r.skill_domain_id);

  const skillRows = skills.live ? skills.rows ?? [] : [];
  const domainRows = domains.live ? domains.rows ?? [] : [];
  const coreCount = skillRows.filter((r) => r.is_core).length;

  const stats = [
    {
      label: 'Skills',
      value: skills.live ? String(skillRows.length) : dash,
      sub: skills.live ? 'lms.skills · live read' : 'lms.skills · API pending',
    },
    {
      label: 'Skill domains',
      value: domains.live ? String(domainRows.length) : dash,
      sub: domains.live ? 'lms.skill_domains · live read' : 'lms.skill_domains · API pending',
    },
    {
      label: 'Core skills',
      value: skills.live ? String(coreCount) : dash,
      sub: 'is_core = true',
    },
    { label: 'Sign-offs', value: dash, sub: 'lms.skill_signoffs · API pending' },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        The academy&apos;s skill registry: domains grouping the skills, the skills themselves with their
        proficiency levels, per-learner progress against each skill, and the instructor sign-offs that
        certify a skill — with the event stream behind every sign-off.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Skill Domains"
        description="The domains grouping skills — name, category, ordering, and active state. Reads live from the existing LMS API."
        table="skill_domains"
        live={domains.live}
        rows={domains.rows}
        columns={[
          { label: 'Domain', get: (r) => s(r.name) },
          { label: 'Slug', get: (r) => s(r.slug) },
          { label: 'Category', get: (r) => s(r.domain_category) },
          { label: 'Order', get: (r) => s(r.sort_order), right: true },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Skills"
        description="The skill registry — each skill in its domain, core flag, and the proficiency levels it is assessed at. Reads live from the existing LMS API."
        table="skills"
        live={skills.live}
        rows={skills.rows}
        columns={[
          { label: 'Skill', get: (r) => s(r.name) },
          { label: 'Domain', get: domainName },
          { label: 'Slug', get: (r) => s(r.slug) },
          { label: 'Core', get: (r) => boolYN(r.is_core) },
          { label: 'Proficiency Levels', get: (r) => strList(r.proficiency_levels) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Skill Progress"
        description="Per-learner progress against skills — competency level, progress, assessment history, and sign-off state."
        table="skill_progress"
        live={skillProgressList.live}
        rows={skillProgressList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Skill', get: (r) => idShort(r.skill_id) },
          { label: 'Competency', get: (r) => s(r.competency_level) },
          { label: 'Progress', get: (r) => pct(r.progress_percentage), right: true },
          { label: 'Last Score', get: (r) => s(r.last_assessment_score), right: true },
          { label: 'Assessments', get: (r) => s(r.assessment_count), right: true },
          { label: 'Signed Off', get: (r) => boolYN(r.is_signed_off) },
          { label: 'Last Assessed', get: (r) => dDate(r.last_assessed_at) },
        ]}
      />

      <LmsTableSection
        title="Skill Sign-offs"
        description="Instructor sign-offs certifying a learner's skill — level, method, verification, and safety-critical flags."
        table="skill_signoffs"
        live={skillSignoffsList.live}
        rows={skillSignoffsList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Skill', get: (r) => idShort(r.skill_id) },
          { label: 'Level', get: (r) => s(r.signoff_level) },
          { label: 'Method', get: (r) => s(r.signoff_method) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Safety Critical', get: (r) => boolYN(r.is_safety_critical) },
          { label: 'Verified By', get: (r) => idShort(r.verified_by) },
          { label: 'Verified', get: (r) => dDateTime(r.verified_at) },
        ]}
      />

      <LmsTableSection
        title="Skill Sign-off Events"
        description="The event stream behind skill sign-offs — who signed, at what level, with what evidence and status."
        table="skill_signoff_events"
        live={skillSignoffEventsList.live}
        rows={skillSignoffEventsList.rows}
        panelOf="skill_signoffs"
        columns={[
          { label: 'Skill', get: (r) => idShort(r.skill_id) },
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Signed By', get: (r) => idShort(r.signoff_user_id) },
          { label: 'Level', get: (r) => s(r.signoff_level) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Evidence', get: (r) => (r.evidence_url ? 'Attached' : dash) },
          { label: 'Recorded', get: (r) => dDateTime(r.created_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// CREDENTIALS — the credential definitions (with their skill and
// requirement panels), the credentials issued against them, verification
// and external-sync records, and salon conversions — the bridge payoff
// where a credential becomes a salon software license.
// ============================================================================

export function CredentialsSurface() {
  const credentialDefinitionsList = useLmsList('/api/admin/lms/credential_definitions?limit=200');
  const credentialDefinitionSkillsList = useLmsList('/api/admin/lms/credential_definition_skills?limit=200');
  const credentialRequirementsList = useLmsList('/api/admin/lms/credential_requirements?limit=200');
  const credentialVerificationsList = useLmsList('/api/admin/lms/credential_verifications?limit=200');
  const credentialSyncLogList = useLmsList('/api/admin/lms/credential_sync_log?limit=200');
  const salonConversionsList = useLmsList('/api/admin/lms/salon_conversions?limit=200');
  const credentials = useLmsList('/api/admin/lms/credentials?limit=200');
  const pathwayNames = usePathwayNames();
  const pathwayName = (r: Row) =>
    r.pathway_id ? pathwayNames[String(r.pathway_id)] || idShort(r.pathway_id) : dash;

  const credRows = credentials.live ? credentials.rows ?? [] : [];
  const revokedCount = credRows.filter((r) => r.revoked_at).length;

  const stats = [
    {
      label: 'Issued credentials',
      value: credentials.live ? String(credRows.length) : dash,
      sub: credentials.live ? 'lms.credentials · live read' : 'lms.credentials · API pending',
    },
    {
      label: 'Revoked',
      value: credentials.live ? String(revokedCount) : dash,
      sub: 'revoked_at set',
    },
    { label: 'Definitions', value: dash, sub: 'lms.credential_definitions · API pending' },
    { label: 'Salon conversions', value: dash, sub: 'lms.salon_conversions · API pending' },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Credential definitions — the credential types the academy can issue, the skills and requirements
        each one demands — and the credentials actually issued, their verification and external-sync
        records, and salon conversions, where an earned credential converts into a salon software license.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Credential Definitions"
        description="The credential types that can be issued — code, pathway, required clock hours, validity, and state-board recognition."
        table="credential_definitions"
        live={credentialDefinitionsList.live}
        rows={credentialDefinitionsList.rows}
        columns={[
          { label: 'Code', get: (r) => s(r.code) },
          { label: 'Credential', get: (r) => trunc(r.title, 50) },
          { label: 'Type', get: (r) => s(r.credential_type) },
          { label: 'Pathway', get: pathwayName },
          { label: 'Clock Hours', get: (r) => num(r.required_clock_hours), right: true },
          { label: 'Validity (months)', get: (r) => s(r.validity_months), right: true },
          { label: 'State Board', get: (r) => boolYN(r.is_state_board_recognized) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
        ]}
      />

      <LmsTableSection
        title="Credential Definition Skills"
        description="The skills attached to a credential definition — the level each must reach and whether it is safety-critical."
        table="credential_definition_skills"
        live={credentialDefinitionSkillsList.live}
        rows={credentialDefinitionSkillsList.rows}
        panelOf="credential_definitions"
        columns={[
          { label: 'Credential Definition', get: (r) => idShort(r.credential_definition_id) },
          { label: 'Skill', get: (r) => idShort(r.skill_id) },
          { label: 'Required Level', get: (r) => s(r.required_level) },
          { label: 'Safety Critical', get: (r) => boolYN(r.is_safety_critical) },
        ]}
      />

      <LmsTableSection
        title="Credential Requirements"
        description="What a credential requires — a skill, clock hours, or a course/module completion; exactly one target per row."
        table="credential_requirements"
        live={credentialRequirementsList.live}
        rows={credentialRequirementsList.rows}
        panelOf="credential_definitions"
        columns={[
          { label: 'Credential Definition', get: (r) => idShort(r.credential_definition_id) },
          { label: 'Requirement', get: (r) => s(r.requirement_type) },
          { label: 'Target', get: requirementTarget },
          { label: 'Min Score', get: (r) => s(r.required_score), right: true },
          { label: 'Min Competency', get: (r) => s(r.minimum_competency_level) },
          { label: 'Required', get: (r) => boolYN(r.is_required) },
          { label: 'Order', get: (r) => s(r.sort_order), right: true },
        ]}
      />

      <LmsTableSection
        title="Issued Credentials"
        description="Credentials and diplomas issued to learners — verification code, issue and expiry dates, issuer, and revocation state. Reads live from the existing LMS API."
        table="credentials"
        live={credentials.live}
        rows={credentials.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Credential', get: (r) => trunc(r.title, 50) },
          { label: 'Type', get: (r) => s(r.credential_type) },
          { label: 'Verification Code', get: (r) => s(r.verification_code) },
          { label: 'Issued', get: (r) => dDate(r.issue_date) },
          { label: 'Expires', get: (r) => dDate(r.expiry_date) },
          { label: 'Issuer', get: (r) => s(r.issuer_name) },
          { label: 'Revoked', get: (r) => (r.revoked_at ? dDate(r.revoked_at) : 'No') },
        ]}
      />

      <LmsTableSection
        title="Credential Verifications"
        description="Verification events and results for issued credentials — method, outcome, and who verified."
        table="credential_verifications"
        live={credentialVerificationsList.live}
        rows={credentialVerificationsList.rows}
        columns={[
          { label: 'Credential', get: (r) => idShort(r.credential_id) },
          { label: 'Method', get: (r) => s(r.verification_method) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Verified By', get: (r) => idShort(r.verified_by) },
          { label: 'Verified', get: (r) => dDateTime(r.verified_at) },
        ]}
      />

      <LmsTableSection
        title="Credential Sync Log"
        description="Syncs of credentials to external and verification systems — status, external reference, and any error."
        table="credential_sync_log"
        live={credentialSyncLogList.live}
        rows={credentialSyncLogList.rows}
        columns={[
          { label: 'Credential', get: (r) => idShort(r.credential_id) },
          { label: 'Sync Type', get: (r) => s(r.sync_type) },
          { label: 'Status', get: (r) => s(r.sync_status) },
          { label: 'External Ref', get: (r) => s(r.external_reference) },
          { label: 'Error', get: (r) => trunc(r.error_message, 60) },
          { label: 'Processed', get: (r) => dDateTime(r.processed_at) },
        ]}
      />

      <LmsTableSection
        title="Salon Conversions"
        description="Credential → salon software license conversions (the platform bridge payoff) — salon, converted learner, navigator, and outcome."
        table="salon_conversions"
        live={salonConversionsList.live}
        rows={salonConversionsList.rows}
        columns={[
          { label: 'Salon Customer', get: (r) => idShort(r.salon_customer_id) },
          { label: 'Branch', get: (r) => idShort(r.salon_branch_id) },
          { label: 'Converted Learner', get: (r) => idShort(r.converted_learner_id) },
          { label: 'Navigator', get: (r) => idShort(r.navigator_user_id) },
          { label: 'Status', get: (r) => s(r.conversion_status) },
          { label: 'Outreach', get: (r) => (r.outreach_method ? `${s(r.outreach_method)} · ${dDate(r.outreach_date)}` : dash) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// BADGES & GAMIFICATION — badge definitions, the badges learners earned,
// point balances and the ledger behind them, leaderboards (with their
// historical snapshots as a panel), and the gamification configuration.
// ============================================================================

export function BadgesGamificationSurface() {
  const learnerBadgesList = useLmsList('/api/admin/lms/learner_badges?limit=200');
  const learnerPointsList = useLmsList('/api/admin/lms/learner_points?limit=200');
  const pointTransactionsList = useLmsList('/api/admin/lms/point_transactions?limit=200');
  const leaderboardsList = useLmsList('/api/admin/lms/leaderboards?limit=200');
  const leaderboardSnapshotsList = useLmsList('/api/admin/lms/leaderboard_snapshots?limit=200');
  const gamificationSettingsList = useLmsList('/api/admin/lms/gamification_settings?limit=200');
  const badges = useLmsList('/api/admin/lms/badges?limit=200');

  const badgeRows = badges.live ? badges.rows ?? [] : [];
  const activeCount = badgeRows.filter((r) => r.is_active).length;

  const stats = [
    {
      label: 'Badge definitions',
      value: badges.live ? String(badgeRows.length) : dash,
      sub: badges.live ? 'lms.badges · live read' : 'lms.badges · API pending',
    },
    {
      label: 'Active badges',
      value: badges.live ? String(activeCount) : dash,
      sub: 'is_active = true',
    },
    { label: 'Badges earned', value: dash, sub: 'lms.learner_badges · API pending' },
    { label: 'Leaderboards', value: dash, sub: 'lms.leaderboards · API pending' },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Digital badges and the gamification layer: badge definitions (Open Badges compatible), the badges
        learners have earned, point balances and the transaction ledger behind them, leaderboards with
        their historical snapshots, and the tenant&apos;s gamification settings.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Badge Definitions"
        description="Badge definitions — criteria, artwork, points value, Open Badges compatibility, and status. Reads live from the existing LMS API."
        table="badges"
        live={badges.live}
        rows={badges.rows}
        columns={[
          { label: 'Badge', get: (r) => s(r.name) },
          { label: 'Slug', get: (r) => s(r.slug) },
          { label: 'Type', get: (r) => s(r.badge_type) },
          { label: 'Points Value', get: (r) => num(r.points_value), right: true },
          { label: 'Open Badges', get: (r) => boolYN(r.is_mozilla_open_badges_compatible) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Learner Badges"
        description="Badges earned by learners — who earned which badge, when, awarded by whom, and display state."
        table="learner_badges"
        live={learnerBadgesList.live}
        rows={learnerBadgesList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Badge', get: (r) => idShort(r.badge_id) },
          { label: 'Awarded', get: (r) => dDateTime(r.awarded_at) },
          { label: 'Awarded By', get: (r) => idShort(r.awarded_by) },
          { label: 'Displayed', get: (r) => boolYN(r.is_displayed) },
          { label: 'Verification Code', get: (r) => s(r.verification_code) },
        ]}
      />

      <LmsTableSection
        title="Learner Points"
        description="Point balances per learner — totals, this week and this month, and when points were last earned."
        table="learner_points"
        live={learnerPointsList.live}
        rows={learnerPointsList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Total Points', get: (r) => num(r.total_points), right: true },
          { label: 'This Week', get: (r) => num(r.points_this_week), right: true },
          { label: 'This Month', get: (r) => num(r.points_this_month), right: true },
          { label: 'Last Earned', get: (r) => dDateTime(r.last_earned_at) },
        ]}
      />

      <LmsTableSection
        title="Point Transactions"
        description="The point earning and spending ledger — every movement, its reason, and where it came from."
        table="point_transactions"
        live={pointTransactionsList.live}
        rows={pointTransactionsList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Points', get: (r) => signedPoints(r.points), right: true },
          { label: 'Reason', get: (r) => trunc(r.reason, 60) },
          { label: 'Source', get: (r) => s(r.source_type) },
          { label: 'Date', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Leaderboards"
        description="Leaderboard definitions and standings — scope (course or cohort), type, period, and ranked participants."
        table="leaderboards"
        live={leaderboardsList.live}
        rows={leaderboardsList.rows}
        columns={[
          { label: 'Type', get: (r) => s(r.leaderboard_type) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Cohort', get: (r) => idShort(r.cohort_id) },
          { label: 'Period', get: (r) => period(r.period_start, r.period_end) },
          { label: 'Ranked', get: (r) => rankingsCount(r.rankings), right: true },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
        ]}
      />

      <LmsTableSection
        title="Leaderboard Snapshots"
        description="Historical leaderboard snapshots kept for trend tracking — the rankings as they stood on each snapshot date."
        table="leaderboard_snapshots"
        live={leaderboardSnapshotsList.live}
        rows={leaderboardSnapshotsList.rows}
        panelOf="leaderboards"
        columns={[
          { label: 'Leaderboard', get: (r) => idShort(r.leaderboard_id) },
          { label: 'Snapshot Date', get: (r) => dDate(r.snapshot_date) },
          { label: 'Period', get: (r) => s(r.snapshot_period) },
          { label: 'Participants', get: (r) => num(r.total_participants), right: true },
          { label: 'Computed', get: (r) => dDateTime(r.computed_at) },
        ]}
      />

      <LmsTableSection
        title="Gamification Settings"
        description="The tenant's gamification configuration — points, leaderboards, contests, and the rewards marketplace, each on or off, and the leaderboard scope."
        table="gamification_settings"
        live={gamificationSettingsList.live}
        rows={gamificationSettingsList.rows}
        columns={[
          { label: 'Points', get: (r) => boolYN(r.points_enabled) },
          { label: 'Leaderboards', get: (r) => boolYN(r.leaderboards_enabled) },
          { label: 'Contests', get: (r) => boolYN(r.contests_enabled) },
          { label: 'Rewards Marketplace', get: (r) => boolYN(r.rewards_marketplace_enabled) },
          { label: 'Leaderboard Scope', get: (r) => s(r.leaderboard_scope) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />
    </div>
  );
}

// ------------------------------------------------------------ portal pieces

function PortalPanelShell({
  label,
  intro,
  children,
}: {
  label: string;
  intro: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={label} className="space-y-5">
      <div>
        <h2 className="text-[15px] font-semibold text-foreground">{label}</h2>
        <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">{intro}</p>
      </div>
      {children}
    </section>
  );
}

function PortalTableSection({
  title,
  description,
  table,
  columns,
  rows,
  live,
  emptyText,
  panelOf,
}: {
  title: string;
  description: string;
  table: string;
  columns: ColDef[];
  rows?: Row[] | null;
  live: boolean;
  /** Honest empty copy for a live table with no rows yet. */
  emptyText?: string;
  panelOf?: string;
}) {
  return (
    <div className={panelOf ? 'space-y-2.5 border-l-2 border-muted pl-4' : 'space-y-2.5'}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-[14px] font-semibold text-foreground">{title}</h3>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{description}</p>
        </div>
        <span className="shrink-0 rounded bg-muted/60 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          lms.{table}
          {panelOf ? ` · panel of ${panelOf}` : ''}
          {live ? ' · live read' : ' · API pending'}
        </span>
      </div>
      <div className="overflow-hidden rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/20">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.label}
                  className={`px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground ${col.right ? 'text-right' : 'text-left'}`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {live && rows !== null && rows !== undefined && rows.length > 0 &&
              rows.map((r, i) => (
                <tr key={String(r.id ?? i)} className="border-t">
                  {columns.map((col) => (
                    <td
                      key={col.label}
                      className={`px-4 py-2 text-[13px] text-foreground ${col.right ? 'text-right' : 'text-left'}`}
                    >
                      {col.get(r)}
                    </td>
                  ))}
                </tr>
              ))}
            {live && (rows === null || rows === undefined || rows.length === 0) && (
              <tr className="border-t">
                <td colSpan={columns.length} className="px-4 py-6 text-center text-[12.5px] text-muted-foreground">
                  {emptyText ?? `No records in lms.${table} yet.`}
                </td>
              </tr>
            )}
            {!live && (
              <tr className="border-t">
                <td colSpan={columns.length} className="px-4 py-6 text-center text-[12.5px] text-muted-foreground">
                  Surface ready — shaped to lms.{table}. Its read API spins up after courses are authored; no records are shown until then.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ============================================================================
// PORTAL — My Achievements: the learner's own earned badges, point
// balance and point history — all read LIVE from /api/customer/learn/home
// (lms.learner_badges JOIN lms.badges, lms.learner_points,
// lms.point_transactions), learner-scoped server-side. (§6.16.1.4.1 /
// §6.16.2.3.5 — the badges display is live, never a standing shell.)
// ============================================================================

export interface HomeBadgeData {
  id: string;
  name: string | null;
  slug: string | null;
  badgeType: string | null;
  pointsValue: number | null;
  iconUrl: string | null;
  awardedAt: string | null;
  isDisplayed: boolean;
  verificationCode: string | null;
}

export interface HomePointsData {
  totalPoints: number;
  pointsThisWeek: number;
  pointsThisMonth: number;
  lastEarnedAt: string | null;
}

export interface HomePointTxnData {
  id: string;
  points: number;
  reason: string | null;
  sourceType: string | null;
  createdAt: string | null;
}

export interface HomeSkillProgressData {
  id: string;
  skillName: string | null;
  competencyLevel: string | null;
  progressPercentage: number;
  lastAssessmentScore: number | null;
  assessmentCount: number;
  isSignedOff: boolean;
  signedOffLevel: string | null;
  lastAssessedAt: string | null;
}

export interface HomeMasteryData {
  averagePercentage: number;
  skillsTracked: number;
  signedOffCount: number;
  topSkill: { name: string | null; progressPercentage: number } | null;
}

export interface HomeConfidenceData {
  averageScore: number;
  latestScore: number;
  latestLevel: string | null;
  assessmentsCount: number;
  latestAt: string | null;
}

export function AchievementsPortalPanel({
  badges,
  points,
  pointTransactions,
}: {
  badges?: HomeBadgeData[];
  points?: HomePointsData | null;
  pointTransactions?: HomePointTxnData[];
}) {
  const badgeRows = (badges ?? []) as unknown as Row[];
  const pointRows = (points ? [points] : []) as unknown as Row[];
  const txnRows = (pointTransactions ?? []) as unknown as Row[];
  return (
    <PortalPanelShell
      label="My achievements"
      intro="The badges you have earned, your points balance and history — read live from your learner record."
    >
      <PortalTableSection
        title="My Badges"
        description="Badges you have earned — when each was awarded and its verification code."
        table="learner_badges"
        live
        rows={badgeRows}
        emptyText="No badges earned yet — badges you earn will appear here."
        columns={[
          { label: 'Badge', get: (r) => s(r.name ?? r.slug) },
          { label: 'Type', get: (r) => s(r.badgeType) },
          { label: 'Points', get: (r) => num(r.pointsValue), right: true },
          { label: 'Awarded', get: (r) => dDateTime(r.awardedAt) },
          { label: 'Displayed', get: (r) => boolYN(r.isDisplayed) },
          { label: 'Verification Code', get: (r) => s(r.verificationCode) },
        ]}
      />

      <PortalTableSection
        title="My Points"
        description="Your point balance — total earned, this week and this month."
        table="learner_points"
        live
        rows={pointRows}
        emptyText="No points yet — points you earn will appear here."
        columns={[
          { label: 'Total Points', get: (r) => num(r.totalPoints), right: true },
          { label: 'This Week', get: (r) => num(r.pointsThisWeek), right: true },
          { label: 'This Month', get: (r) => num(r.pointsThisMonth), right: true },
          { label: 'Last Earned', get: (r) => dDateTime(r.lastEarnedAt) },
        ]}
      />

      <PortalTableSection
        title="Point History"
        description="Every point you earned or spent, and why."
        table="point_transactions"
        live
        rows={txnRows}
        emptyText="No point activity yet."
        columns={[
          { label: 'Points', get: (r) => signedPoints(r.points), right: true },
          { label: 'Reason', get: (r) => trunc(r.reason, 60) },
          { label: 'Source', get: (r) => s(r.sourceType) },
          { label: 'Date', get: (r) => dDateTime(r.createdAt) },
        ]}
      />
    </PortalPanelShell>
  );
}

// ============================================================================
// PORTAL — Mastery / Confidence / Momentum / Time Learned (§6.16.1.4.3–
// 1.4.5, §6.16.2.8.1–2.8.2, 2.8.4–2.8.5). Every number here is a real
// lms value served by /api/customer/learn/home:
//   Mastery    — average of lms.skill_progress.progress_percentage
//   Confidence — lms.ai_competency_assessments.ai_confidence_score
//                (average + latest, on the AI's own score scale)
//   Momentum   — derived on the spot from the learner's real
//                lms.streak_tracking row (current/longest streak, last
//                active date) + points earned this week; the label is
//                a direct read of those numbers, shown beside them
//   Time       — sum of lms.reading_progress.time_spent_seconds
// A learner with no rows in a source gets that card's honest empty
// state — no score is invented to fill the space.
// ============================================================================

export interface HomeStreakData {
  enrollmentId: string | null;
  currentStreakDays: number;
  longestStreakDays: number;
  lastActiveDate: string | null;
  streakType: string | null;
}

function formatLearnedTime(totalSeconds: number): string {
  if (!totalSeconds) return '0 min';
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.round((totalSeconds % 3600) / 60);
  return h > 0 ? `${h} hr ${m} min` : `${m} min`;
}

function momentumOf(streaks: HomeStreakData[], pointsThisWeek: number | null): {
  label: string;
  detail: string;
} | null {
  const best = streaks.reduce<HomeStreakData | null>(
    (acc, s) => (acc === null || s.currentStreakDays > acc.currentStreakDays ? s : acc),
    null,
  );
  if (!best && pointsThisWeek === null) return null;
  const current = best?.currentStreakDays ?? 0;
  const lastActive = best?.lastActiveDate ? new Date(best.lastActiveDate) : null;
  const daysSince =
    lastActive && !Number.isNaN(lastActive.getTime())
      ? Math.max(0, Math.floor((Date.now() - lastActive.getTime()) / 86_400_000))
      : null;
  const label =
    daysSince === 0 && current >= 3
      ? 'Strong momentum'
      : daysSince !== null && daysSince <= 1 && current >= 1
        ? 'Building momentum'
        : daysSince !== null && daysSince > 1
          ? 'Paused — pick it back up today'
          : current >= 1
            ? 'Building momentum'
            : 'Not started yet';
  const parts: string[] = [];
  parts.push(`Current streak ${current} ${current === 1 ? 'day' : 'days'}`);
  if (best) parts.push(`longest ${best.longestStreakDays} ${best.longestStreakDays === 1 ? 'day' : 'days'}`);
  if (daysSince === 0) parts.push('last active today');
  else if (daysSince === 1) parts.push('last active yesterday');
  else if (daysSince !== null) parts.push(`last active ${daysSince} days ago`);
  if (pointsThisWeek !== null) parts.push(`${pointsThisWeek} points this week`);
  return { label, detail: parts.join(' · ') };
}

export function MasteryMomentumPortalPanel({
  mastery,
  skillProgress,
  confidence,
  streaks,
  points,
  readingTimeSeconds,
}: {
  mastery?: HomeMasteryData | null;
  skillProgress?: HomeSkillProgressData[];
  confidence?: HomeConfidenceData | null;
  streaks?: HomeStreakData[];
  points?: HomePointsData | null;
  readingTimeSeconds?: number;
}) {
  const skills = skillProgress ?? [];
  const momentum = momentumOf(streaks ?? [], points ? points.pointsThisWeek : null);
  const masteryPct = mastery ? Math.max(0, Math.min(100, mastery.averagePercentage)) : null;
  return (
    <PortalPanelShell
      label="Mastery, confidence & momentum"
      intro="Your skill mastery and AI-assessed confidence, the momentum behind your study streak, and the time you have spent reading — all from your real learner record."
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {/* Mastery Gauge — §6.16.1.4.3 / §6.16.2.8.1 */}
        <div className="rounded-lg border p-4">
          <h3 className="text-[14px] font-semibold text-foreground">Mastery Gauge</h3>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">
            Average progress across the skills being tracked for you (lms.skill_progress).
          </p>
          {mastery && masteryPct !== null ? (
            <>
              <p className="mt-3 text-[28px] font-semibold tabular-nums text-foreground">
                {masteryPct.toFixed(1)}%
              </p>
              <div
                className="mt-2 h-2.5 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-valuenow={Math.round(masteryPct)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Mastery"
              >
                <div className="h-full rounded-full bg-primary" style={{ width: `${masteryPct}%` }} />
              </div>
              <p className="mt-2 text-[12px] text-muted-foreground">
                {mastery.skillsTracked} {mastery.skillsTracked === 1 ? 'skill' : 'skills'} tracked ·{' '}
                {mastery.signedOffCount} signed off
                {mastery.topSkill?.name
                  ? ` · strongest: ${mastery.topSkill.name} (${mastery.topSkill.progressPercentage}%)`
                  : ''}
              </p>
              {skills.length > 0 && (
                <ul className="mt-3 space-y-1.5">
                  {skills.slice(0, 5).map((sRow) => (
                    <li key={sRow.id} className="flex items-baseline justify-between gap-3 text-[12.5px]">
                      <span className="min-w-0 truncate text-foreground">
                        {sRow.skillName ?? 'Skill'}
                        {sRow.competencyLevel ? (
                          <span className="text-muted-foreground"> · {sRow.competencyLevel.replaceAll('_', ' ')}</span>
                        ) : null}
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums text-primary">
                        {sRow.progressPercentage}%
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className="mt-3 text-[12.5px] leading-relaxed text-muted-foreground">
              No skill progress recorded yet — mastery appears here as your skills are assessed.
            </p>
          )}
        </div>

        {/* Confidence Indicator — §6.16.1.4.4 / §6.16.2.8.5 */}
        <div className="rounded-lg border p-4">
          <h3 className="text-[14px] font-semibold text-foreground">Confidence Level</h3>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">
            The AI competency assessments&apos; confidence in their verdicts on your work
            (lms.ai_competency_assessments), on the assessments&apos; own score scale.
          </p>
          {confidence ? (
            <>
              <p className="mt-3 text-[28px] font-semibold tabular-nums text-foreground">
                {confidence.latestScore}
              </p>
              <p className="mt-1 text-[12px] text-muted-foreground">
                Latest assessment confidence · average {confidence.averageScore} across{' '}
                {confidence.assessmentsCount}{' '}
                {confidence.assessmentsCount === 1 ? 'assessment' : 'assessments'}
                {confidence.latestLevel
                  ? ` · latest level: ${confidence.latestLevel.replaceAll('_', ' ')}`
                  : ''}
                {confidence.latestAt ? ` · ${dDate(confidence.latestAt)}` : ''}
              </p>
            </>
          ) : (
            <p className="mt-3 text-[12.5px] leading-relaxed text-muted-foreground">
              No AI competency assessments yet — confidence appears here once your work has been assessed.
            </p>
          )}
        </div>

        {/* Momentum Tracker — §6.16.1.4.5 / §6.16.2.8.2 */}
        <div className="rounded-lg border p-4">
          <h3 className="text-[14px] font-semibold text-foreground">Momentum</h3>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">
            Read from your learning streak (lms.streak_tracking) and this week&apos;s points.
          </p>
          {momentum ? (
            <>
              <p className="mt-3 text-[20px] font-semibold text-foreground">{momentum.label}</p>
              <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{momentum.detail}</p>
            </>
          ) : (
            <p className="mt-3 text-[12.5px] leading-relaxed text-muted-foreground">
              No learning streak recorded yet — it starts with your first study day.
            </p>
          )}
        </div>

        {/* Time Learned — §6.16.2.8.4 */}
        <div className="rounded-lg border p-4">
          <h3 className="text-[14px] font-semibold text-foreground">Time Learned</h3>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">
            Time spent reading, summed from your reading progress (lms.reading_progress).
          </p>
          <p className="mt-3 text-[28px] font-semibold tabular-nums text-foreground">
            {formatLearnedTime(readingTimeSeconds ?? 0)}
          </p>
          <p className="mt-1 text-[12px] text-muted-foreground">
            {(readingTimeSeconds ?? 0) > 0
              ? 'Recorded across the books and guides you have read here.'
              : 'No reading time recorded yet — it accrues as you read.'}
          </p>
        </div>
      </div>
    </PortalPanelShell>
  );
}
