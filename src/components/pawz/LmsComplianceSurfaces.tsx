'use client';

import React, { useEffect, useState } from 'react';

// ============================================================================
// LMS Cluster 8 — Compliance, Audit & Outcomes surfaces.
//
// Component-coverage doctrine (Sunny, 2026-10-13): every table gets its
// component, shaped to the real lms.* columns (verified live against
// information_schema), standing in the shell now; hooks/APIs spin up fast
// later. A component standing ready with an honest state is COMPLETE — it
// never shows demo data.
//
// This file carries ONLY the homes the component map marked owed for
// Cluster 8 (11 tables). Before this file, 7 of them were named only in
// DomainTabShell placeholders in the LMS console and 4 had no surface.
//
// Read status today:
//   LIVE — every Cluster 8 table has an /api/admin/lms/* list route in
//   the established adminList pattern (all 11 built with this cluster),
//   so each section reads through useLmsList and renders its honest
//   empty state when the route answers. Where PostgREST does not expose
//   a table, the hook falls back to the standing-ready state rather than
//   claiming an empty table. lms.platform_audit_log holds 16 rows (the
//   only Cluster 8 table with data today); the rest hold 0 rows.
//   Views v_clock_hour_audit_summary and v_learner_clock_hours are NOT
//   homes in this cluster — the map owes them no component.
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

function money(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const n = Number(v);
  return Number.isNaN(n) ? s(v) : `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

function hrs(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const n = Number(v);
  return Number.isNaN(n) ? s(v) : `${n.toLocaleString(undefined, { maximumFractionDigits: 2 })} h`;
}

function mins(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const n = Number(v);
  return Number.isNaN(n) ? s(v) : `${n.toLocaleString()} min`;
}

function period(r: Row, a: string, b: string): string {
  if (!r[a] && !r[b]) return dash;
  return `${dDate(r[a])} – ${dDate(r[b])}`;
}

function pctChange(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const n = Number(v);
  return Number.isNaN(n) ? s(v) : `${n > 0 ? '+' : ''}${n.toLocaleString(undefined, { maximumFractionDigits: 1 })}%`;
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
// CLOCK HOURS — the audit-grade clock-hour ledger and the per-learner
// audit-period rollup view behind state-board compliance.
// Mounted as the console Clock-Hour Ledger tab AND on /admin/lms-compliance.
// ============================================================================

export function ClockHoursSurface() {
  const ledger = useLmsList('/api/admin/lms/clock_hour_ledger?limit=200');
  const auditView = useLmsList('/api/admin/lms/clock_hour_audit_view?limit=200');

  const ledgerRows = ledger.live ? ledger.rows ?? [] : [];
  const verifiedCount = ledgerRows.filter((r) => r.verification_status === 'verified').length;
  const voidedCount = ledgerRows.filter((r) => r.voided_at).length;
  const viewRows = auditView.live ? auditView.rows ?? [] : [];
  const netHours = viewRows.reduce((acc, r) => acc + (Number(r.net_hours) || 0), 0);

  const stats = [
    {
      label: 'Ledger entries',
      value: ledger.live ? String(ledgerRows.length) : dash,
      sub: ledger.live ? 'lms.clock_hour_ledger · live read' : 'lms.clock_hour_ledger · API pending',
    },
    {
      label: 'Verified entries',
      value: ledger.live ? String(verifiedCount) : dash,
      sub: 'verification_status = verified',
    },
    {
      label: 'Voided entries',
      value: ledger.live ? String(voidedCount) : dash,
      sub: 'voided_at set',
    },
    {
      label: 'Net audited hours',
      value: auditView.live ? hrs(netHours) : dash,
      sub: auditView.live ? 'lms.clock_hour_audit_view · live read' : 'lms.clock_hour_audit_view · API pending',
    },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Audit-grade clock hours for state-board compliance: every computed minute in the
        ledger — its source, verification, supervision, and void trail — and the per-learner
        audit-period rollup the board reads.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Clock-Hour Ledger"
        description="Immutable clock-hour entries — computed vs verified minutes, verification state, supervision, and voids. Reads live from the LMS API."
        table="clock_hour_ledger"
        live={ledger.live}
        rows={ledger.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Source', get: (r) => s(r.source_type) },
          { label: 'Category', get: (r) => s(r.hour_category) },
          { label: 'Computed', get: (r) => mins(r.computed_minutes), right: true },
          { label: 'Verified', get: (r) => mins(r.verified_minutes), right: true },
          { label: 'Status', get: (r) => s(r.verification_status) },
          { label: 'Supervision', get: (r) => s(r.supervision_type) },
          { label: 'Session Start', get: (r) => dDateTime(r.session_started_at) },
          { label: 'Voided', get: (r) => boolYN(r.voided_at ? true : null) },
        ]}
      />

      <LmsTableSection
        title="Clock-Hour Audit View"
        description="Per-learner audit-period totals — computed, verified, and voided hours, net hours, and pending verifications. Reads live from the LMS API."
        table="clock_hour_audit_view"
        live={auditView.live}
        rows={auditView.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Audit Period', get: (r) => period(r, 'audit_period_start', 'audit_period_end') },
          { label: 'Computed', get: (r) => hrs(r.total_computed_hours), right: true },
          { label: 'Verified', get: (r) => hrs(r.total_verified_hours), right: true },
          { label: 'Voided', get: (r) => hrs(r.total_voided_hours), right: true },
          { label: 'Net', get: (r) => hrs(r.net_hours), right: true },
          { label: 'Entries', get: (r) => num(r.entries_count), right: true },
          { label: 'Pending', get: (r) => num(r.pending_verification_count), right: true },
          { label: 'Generated', get: (r) => dDateTime(r.generated_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// AUDIT LEDGER — the platform audit log with its field-level change
// details as a panel, plus consent records and data-retention policies.
// Mounted as the console Audit Ledger tab AND on /admin/lms-compliance.
// (The old shell also named lms.clock_hour_audit_view — its single home
// is the Clock Hours surface above, per the component map.)
// ============================================================================

export function AuditLedgerSurface() {
  const auditLog = useLmsList('/api/admin/lms/platform_audit_log?limit=200');
  const details = useLmsList('/api/admin/lms/audit_trail_details?limit=200');
  const consents = useLmsList('/api/admin/lms/consent_records?limit=200');
  const retention = useLmsList('/api/admin/lms/data_retention_policies?limit=200');

  const logRows = auditLog.live ? auditLog.rows ?? [] : [];
  const consentRows = consents.live ? consents.rows ?? [] : [];
  const grantedCount = consentRows.filter((r) => r.consent_status === 'granted').length;
  const retentionRows = retention.live ? retention.rows ?? [] : [];
  const activePolicies = retentionRows.filter((r) => r.is_active).length;

  const stats = [
    {
      label: 'Audit entries',
      value: auditLog.live ? String(logRows.length) : dash,
      sub: auditLog.live ? 'lms.platform_audit_log · live read' : 'lms.platform_audit_log · API pending',
    },
    {
      label: 'Change details',
      value: details.live ? String((details.rows ?? []).length) : dash,
      sub: details.live ? 'lms.audit_trail_details · live read' : 'lms.audit_trail_details · API pending',
    },
    {
      label: 'Consents granted',
      value: consents.live ? `${grantedCount} / ${consentRows.length}` : dash,
      sub: 'consent_status = granted',
    },
    {
      label: 'Active retention policies',
      value: retention.live ? String(activePolicies) : dash,
      sub: 'is_active = true',
    },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        The compliance trail: every audited action on the platform with its field-level
        changes, the consent record behind learner data use, and the retention policies
        that govern how long each record class is kept.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Platform Audit Log"
        description="Immutable audit trail for state-board and funder compliance — actor, action, target, and origin. Reads live from the LMS API."
        table="platform_audit_log"
        live={auditLog.live}
        rows={auditLog.rows}
        columns={[
          { label: 'When', get: (r) => dDateTime(r.created_at) },
          { label: 'Actor', get: (r) => idShort(r.actor_user_id) },
          { label: 'Role', get: (r) => s(r.actor_role) },
          { label: 'Action', get: (r) => s(r.action) },
          { label: 'Entity', get: (r) => s(r.target_entity_type) },
          { label: 'Entity ID', get: (r) => idShort(r.target_entity_id) },
          { label: 'IP', get: (r) => s(r.ip_address) },
        ]}
      />

      <LmsTableSection
        title="Audit Trail Details"
        description="Field-level old/new values behind each audit-log entry."
        table="audit_trail_details"
        live={details.live}
        rows={details.rows}
        panelOf="platform_audit_log"
        columns={[
          { label: 'Audit Entry', get: (r) => idShort(r.audit_log_id) },
          { label: 'Field', get: (r) => s(r.field_name) },
          { label: 'Change', get: (r) => s(r.change_type) },
          { label: 'Old Value', get: (r) => trunc(r.old_value, 40) },
          { label: 'New Value', get: (r) => trunc(r.new_value, 40) },
          { label: 'Logged', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Consent Records"
        description="Per-user consent records — type, grant/revoke state, and timestamps. Reads live from the LMS API."
        table="consent_records"
        live={consents.live}
        rows={consents.rows}
        columns={[
          { label: 'User', get: (r) => idShort(r.user_id) },
          { label: 'Consent', get: (r) => s(r.consent_type) },
          { label: 'Status', get: (r) => s(r.consent_status) },
          { label: 'Granted', get: (r) => dDateTime(r.granted_at) },
          { label: 'Revoked', get: (r) => dDateTime(r.revoked_at) },
        ]}
      />

      <LmsTableSection
        title="Data Retention Policies"
        description="How long each record class is retained and what happens when the period expires. Reads live from the LMS API."
        table="data_retention_policies"
        live={retention.live}
        rows={retention.rows}
        columns={[
          { label: 'Entity', get: (r) => s(r.entity_type) },
          { label: 'Retention', get: (r) => (r.retention_period_days == null ? dash : `${num(r.retention_period_days)} days`), right: true },
          { label: 'On Expiry', get: (r) => s(r.action_on_expiry) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// FUNDER REPORTS — compliance report runs, the compliance document
// register, and reports generated for funders.
// Mounted as the console Funder Reports tab AND on /admin/lms-compliance.
// ============================================================================

export function FunderReportsSurface() {
  const runs = useLmsList('/api/admin/lms/compliance_report_runs?limit=200');
  const documents = useLmsList('/api/admin/lms/compliance_documents?limit=200');
  const funder = useLmsList('/api/admin/lms/funder_reports?limit=200');

  const runRows = runs.live ? runs.rows ?? [] : [];
  const failedRuns = runRows.filter((r) => r.status === 'failed').length;
  const docRows = documents.live ? documents.rows ?? [] : [];
  const funderRows = funder.live ? funder.rows ?? [] : [];

  const stats = [
    {
      label: 'Report runs',
      value: runs.live ? String(runRows.length) : dash,
      sub: runs.live ? 'lms.compliance_report_runs · live read' : 'lms.compliance_report_runs · API pending',
    },
    {
      label: 'Failed runs',
      value: runs.live ? String(failedRuns) : dash,
      sub: 'status = failed',
    },
    {
      label: 'Compliance documents',
      value: documents.live ? String(docRows.length) : dash,
      sub: documents.live ? 'lms.compliance_documents · live read' : 'lms.compliance_documents · API pending',
    },
    {
      label: 'Funder reports',
      value: funder.live ? String(funderRows.length) : dash,
      sub: funder.live ? 'lms.funder_reports · live read' : 'lms.funder_reports · API pending',
    },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Funder and state-board reporting: every compliance report run and its result, the
        compliance document register with issue and expiry dates, and the reports generated
        for funders by period.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Compliance Report Runs"
        description="Generated compliance reports — type, run window, status, and errors. Reads live from the LMS API."
        table="compliance_report_runs"
        live={runs.live}
        rows={runs.rows}
        columns={[
          { label: 'Report', get: (r) => s(r.report_type) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Generated By', get: (r) => idShort(r.generated_by) },
          { label: 'Started', get: (r) => dDateTime(r.started_at) },
          { label: 'Completed', get: (r) => dDateTime(r.completed_at) },
          { label: 'Error', get: (r) => trunc(r.error_message, 40) },
        ]}
      />

      <LmsTableSection
        title="Compliance Documents"
        description="The compliance document register — licenses, filings, and certificates with issuers and expiry dates. Reads live from the LMS API."
        table="compliance_documents"
        live={documents.live}
        rows={documents.rows}
        columns={[
          { label: 'Document', get: (r) => s(r.document_name) },
          { label: 'Type', get: (r) => s(r.document_type) },
          { label: 'Issued By', get: (r) => s(r.issued_by) },
          { label: 'Issued', get: (r) => dDate(r.issued_date) },
          { label: 'Expires', get: (r) => dDate(r.expiry_date) },
          { label: 'Status', get: (r) => s(r.status) },
        ]}
      />

      <LmsTableSection
        title="Funder Reports"
        description="Reports produced for funders — funder, type, reporting period, and generation state. Reads live from the LMS API."
        table="funder_reports"
        live={funder.live}
        rows={funder.rows}
        columns={[
          { label: 'Funder', get: (r) => s(r.funder_name) },
          { label: 'Report', get: (r) => s(r.report_type) },
          { label: 'Period', get: (r) => period(r, 'period_start', 'period_end') },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Generated', get: (r) => dDateTime(r.generated_at) },
          { label: 'Generated By', get: (r) => idShort(r.generated_by) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// WORKFORCE OUTCOMES — verified learner outcomes (employment, wages,
// launches) and the placement tracking behind them (90/180/365-day
// retention checks).
// Mounted as the console Workforce Outcomes tab AND on /admin/lms-compliance.
// (The old shell also named lms.benefits_cliff_coaching — its Cluster 7
// home is the Support & Navigators surface in LmsCommsSurfaces.tsx.)
// ============================================================================

export function OutcomesSurface() {
  const outcomes = useLmsList('/api/admin/lms/workforce_outcomes?limit=200');
  const placements = useLmsList('/api/admin/lms/workforce_placement_tracking?limit=200');

  const outcomeRows = outcomes.live ? outcomes.rows ?? [] : [];
  const verifiedCount = outcomeRows.filter((r) => r.verified_at).length;
  const placementRows = placements.live ? placements.rows ?? [] : [];
  const employedCount = placementRows.filter((r) => r.is_employed).length;

  const stats = [
    {
      label: 'Outcomes recorded',
      value: outcomes.live ? String(outcomeRows.length) : dash,
      sub: outcomes.live ? 'lms.workforce_outcomes · live read' : 'lms.workforce_outcomes · API pending',
    },
    {
      label: 'Verified outcomes',
      value: outcomes.live ? String(verifiedCount) : dash,
      sub: 'verified_at set',
    },
    {
      label: 'Placements tracked',
      value: placements.live ? String(placementRows.length) : dash,
      sub: placements.live ? 'lms.workforce_placement_tracking · live read' : 'lms.workforce_placement_tracking · API pending',
    },
    {
      label: 'Currently employed',
      value: placements.live ? String(employedCount) : dash,
      sub: 'is_employed = true',
    },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        What the academy reports to funders: verified learner outcomes — employment, wage
        movement, business launches — and placement tracking with 90, 180, and 365-day
        retention checks.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Workforce Outcomes"
        description="Recorded learner outcomes — employer, wage and wage change, start date, and verification. Reads live from the LMS API."
        table="workforce_outcomes"
        live={outcomes.live}
        rows={outcomes.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Outcome', get: (r) => s(r.outcome_type) },
          { label: 'Employer', get: (r) => s(r.employer_name) },
          { label: 'Job', get: (r) => s(r.job_title) },
          { label: 'Wage', get: (r) => money(r.hourly_wage), right: true },
          { label: 'Wage Change', get: (r) => pctChange(r.wage_change_percent), right: true },
          { label: 'Started', get: (r) => dDate(r.employment_start_date) },
          { label: 'Verified Via', get: (r) => s(r.verification_method) },
        ]}
      />

      <LmsTableSection
        title="Workforce Placement Tracking"
        description="Placement follow-up — employer, employment status, and the 90/180/365-day still-employed checks. Reads live from the LMS API."
        table="workforce_placement_tracking"
        live={placements.live}
        rows={placements.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Employer', get: (r) => s(r.employer_name) },
          { label: 'Job', get: (r) => s(r.job_title) },
          { label: 'Started', get: (r) => dDate(r.start_date) },
          { label: 'Wage', get: (r) => money(r.hourly_wage), right: true },
          { label: 'Status', get: (r) => s(r.employment_status) },
          { label: 'Source', get: (r) => s(r.placement_source) },
          { label: '90d Employed', get: (r) => boolYN(r.day_90_still_employed) },
          { label: '180d Employed', get: (r) => boolYN(r.day_180_still_employed) },
          { label: '365d Employed', get: (r) => boolYN(r.day_365_still_employed) },
        ]}
      />
    </div>
  );
}
