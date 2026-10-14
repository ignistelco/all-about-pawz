'use client';

import React, { useEffect, useState } from 'react';

// ============================================================================
// LMS Cluster 9 — Platform Bridge, Roles & Integration surfaces.
//
// Component-coverage doctrine (Sunny, 2026-10-13): every table gets its
// component, shaped to the real lms.* columns (verified live against
// information_schema), standing in the shell now; hooks/APIs spin up fast
// later. A component standing ready with an honest state is COMPLETE — it
// never shows demo data.
//
// This file carries ONLY the homes the component map marked owed for
// Cluster 9 (15 tables). Before this file, 3 of them were named only in
// the Platform Bridge DomainTabShell placeholder in the LMS console and
// 12 had no surface.
//
// Read status today:
//   LIVE — every Cluster 9 table has an /api/admin/lms/* list route in
//   the established adminList pattern (all 15 built with this cluster),
//   so each section reads through useLmsList and renders its honest
//   empty state when the route answers. Where PostgREST does not expose
//   a table, the hook falls back to the standing-ready state rather than
//   claiming an empty table. lms.lms_roles holds 3 rows and
//   lms.lms_role_assignments 2 rows; the other 13 hold 0 rows today.
//   SECRET HYGIENE: credential values and token/session hashes
//   (integration_credentials.credential_value, lms_sessions
//   .session_token_hash, session_tokens.token_hash) are never selected
//   as display columns anywhere in this file.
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

function strList(v: any): string {
  if (!Array.isArray(v) || v.length === 0) return dash;
  return v.map(String).join(', ');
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
// PLATFORM BRIDGE SYNC — the commerce and CRM sync queues, the bridge
// sync log, platform conversion records, sponsored free-license grants,
// and the webhook delivery log.
// Mounted as the console Platform Bridge tab AND on /admin/lms-bridge.
// (Credential → salon conversion bookkeeping for lms.salon_conversions
// keeps its Cluster 5 home in the Credentials surface — not duplicated.)
// ============================================================================

export function BridgeSyncSurface() {
  const commerce = useLmsList('/api/admin/lms/commerce_sync_queue?limit=200');
  const crm = useLmsList('/api/admin/lms/crm_sync_queue?limit=200');
  const syncLog = useLmsList('/api/admin/lms/platform_bridge_sync_log?limit=200');
  const conversions = useLmsList('/api/admin/lms/conversion_records?limit=200');
  const licenses = useLmsList('/api/admin/lms/free_license_grants?limit=200');
  const webhooks = useLmsList('/api/admin/lms/webhook_log?limit=200');

  const commerceRows = commerce.live ? commerce.rows ?? [] : [];
  const commercePending = commerceRows.filter((r) => r.sync_status && r.sync_status !== 'synced' && r.sync_status !== 'completed').length;
  const crmRows = crm.live ? crm.rows ?? [] : [];
  const crmPending = crmRows.filter((r) => r.sync_status && r.sync_status !== 'synced' && r.sync_status !== 'completed').length;
  const logRows = syncLog.live ? syncLog.rows ?? [] : [];
  const failedRuns = logRows.filter((r) => r.sync_status === 'failed').length;

  const stats = [
    {
      label: 'Commerce queue',
      value: commerce.live ? String(commerceRows.length) : dash,
      sub: commerce.live ? `${commercePending} not yet synced` : 'lms.commerce_sync_queue · API pending',
    },
    {
      label: 'CRM queue',
      value: crm.live ? String(crmRows.length) : dash,
      sub: crm.live ? `${crmPending} not yet synced` : 'lms.crm_sync_queue · API pending',
    },
    {
      label: 'Sync runs',
      value: syncLog.live ? String(logRows.length) : dash,
      sub: syncLog.live ? 'lms.platform_bridge_sync_log · live read' : 'lms.platform_bridge_sync_log · API pending',
    },
    {
      label: 'Failed sync runs',
      value: syncLog.live ? String(failedRuns) : dash,
      sub: 'sync_status = failed',
    },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        The bridge between the academy and the rest of the platform: commerce and CRM sync
        queues, the sync run log, learner conversion records, sponsored free-license grants,
        and outbound webhook deliveries.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Commerce Sync Queue"
        description="LMS ↔ commerce synchronization — direction, entity, sync state, and errors. Reads live from the LMS API."
        table="commerce_sync_queue"
        live={commerce.live}
        rows={commerce.rows}
        columns={[
          { label: 'Direction', get: (r) => s(r.sync_direction) },
          { label: 'Entity', get: (r) => s(r.entity_type) },
          { label: 'Entity ID', get: (r) => idShort(r.entity_id) },
          { label: 'Status', get: (r) => s(r.sync_status) },
          { label: 'Error', get: (r) => trunc(r.error_message, 40) },
          { label: 'Processed', get: (r) => dDateTime(r.processed_at) },
          { label: 'Queued', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="CRM Sync Queue"
        description="LMS ↔ CRM synchronization — direction, entity, sync state, and errors. Reads live from the LMS API."
        table="crm_sync_queue"
        live={crm.live}
        rows={crm.rows}
        columns={[
          { label: 'Direction', get: (r) => s(r.sync_direction) },
          { label: 'Entity', get: (r) => s(r.entity_type) },
          { label: 'Entity ID', get: (r) => idShort(r.entity_id) },
          { label: 'Status', get: (r) => s(r.sync_status) },
          { label: 'Error', get: (r) => trunc(r.error_message, 40) },
          { label: 'Processed', get: (r) => dDateTime(r.processed_at) },
          { label: 'Queued', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Platform Bridge Sync Log"
        description="Bridge sync runs — records processed, succeeded, and failed per run. Reads live from the LMS API."
        table="platform_bridge_sync_log"
        live={syncLog.live}
        rows={syncLog.rows}
        columns={[
          { label: 'Sync', get: (r) => s(r.sync_type) },
          { label: 'Status', get: (r) => s(r.sync_status) },
          { label: 'Processed', get: (r) => num(r.records_processed), right: true },
          { label: 'Succeeded', get: (r) => num(r.records_succeeded), right: true },
          { label: 'Failed', get: (r) => num(r.records_failed), right: true },
          { label: 'Started By', get: (r) => idShort(r.started_by) },
          { label: 'Started', get: (r) => dDateTime(r.started_at) },
          { label: 'Completed', get: (r) => dDateTime(r.completed_at) },
        ]}
      />

      <LmsTableSection
        title="Conversion Records"
        description="Learner conversions across the platform — origin entity, CRM customer link, and conversion state. Reads live from the LMS API."
        table="conversion_records"
        live={conversions.live}
        rows={conversions.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Origin', get: (r) => s(r.origin_entity) },
          { label: 'Reference', get: (r) => s(r.origin_reference_id) },
          { label: 'CRM Customer', get: (r) => idShort(r.crm_customer_id) },
          { label: 'Status', get: (r) => s(r.conversion_status) },
          { label: 'Converted', get: (r) => dDateTime(r.converted_at) },
        ]}
      />

      <LmsTableSection
        title="Free License Grants"
        description="Sponsored free course licenses — sponsor, course, validity window, and revocation state. Reads live from the LMS API."
        table="free_license_grants"
        live={licenses.live}
        rows={licenses.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'License', get: (r) => s(r.license_type) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Sponsor', get: (r) => s(r.sponsor_name) },
          { label: 'Granted', get: (r) => dDateTime(r.granted_at) },
          { label: 'Expires', get: (r) => dDateTime(r.expires_at) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
        ]}
      />

      <LmsTableSection
        title="Webhook Log"
        description="Outbound webhook deliveries — event, target, response, and attempts. Reads live from the LMS API."
        table="webhook_log"
        live={webhooks.live}
        rows={webhooks.rows}
        columns={[
          { label: 'Webhook', get: (r) => s(r.webhook_type) },
          { label: 'Event', get: (r) => s(r.event_type) },
          { label: 'Target', get: (r) => trunc(r.target_url, 40) },
          { label: 'Response', get: (r) => num(r.response_status), right: true },
          { label: 'Attempts', get: (r) => num(r.attempt_count), right: true },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Logged', get: (r) => dDateTime(r.created_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// ROLES, ACCESS & INTEGRATION — LMS role grants with their scoped
// assignments as a panel, the platform role definitions, the sign-in
// method registry, integration credential metadata (values are never
// displayed), cross-tenant grants, LMS sessions, and session tokens
// (hashes are never displayed).
// Mounted on /admin/lms-bridge.
// ============================================================================

export function RolesAccessSurface() {
  const roles = useLmsList('/api/admin/lms/lms_roles?limit=200');
  const assignments = useLmsList('/api/admin/lms/lms_role_assignments?limit=200');
  const definitions = useLmsList('/api/admin/lms/role_definitions?limit=200');
  const methods = useLmsList('/api/admin/lms/auth_method_registry?limit=200');
  const credentials = useLmsList('/api/admin/lms/integration_credentials?limit=200');
  const grants = useLmsList('/api/admin/lms/cross_tenant_grants?limit=200');
  const staffGrants = useLmsList('/api/admin/lms/cross_tenant_staff_grants?limit=200');
  const sessions = useLmsList('/api/admin/lms/lms_sessions?limit=200');
  const tokens = useLmsList('/api/admin/lms/session_tokens?limit=200');

  const roleRows = roles.live ? roles.rows ?? [] : [];
  const activeRoles = roleRows.filter((r) => r.status === 'active').length;
  const assignmentRows = assignments.live ? assignments.rows ?? [] : [];
  const sessionRows = sessions.live ? sessions.rows ?? [] : [];
  const activeSessions = sessionRows.filter((r) => r.status === 'active').length;

  const stats = [
    {
      label: 'Role grants',
      value: roles.live ? String(roleRows.length) : dash,
      sub: roles.live ? 'lms.lms_roles · live read' : 'lms.lms_roles · API pending',
    },
    {
      label: 'Active roles',
      value: roles.live ? String(activeRoles) : dash,
      sub: 'status = active',
    },
    {
      label: 'Scoped assignments',
      value: assignments.live ? String(assignmentRows.length) : dash,
      sub: assignments.live ? 'lms.lms_role_assignments · live read' : 'lms.lms_role_assignments · API pending',
    },
    {
      label: 'Active sessions',
      value: sessions.live ? String(activeSessions) : dash,
      sub: 'status = active',
    },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Who can do what in the academy: role grants and their scoped assignments, the role
        definitions behind them, sign-in methods, integration credentials (metadata only —
        secret values are never shown), cross-tenant access grants, and learner sessions.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="LMS Roles"
        description="Role grants held by users in the academy — role, grant state, and expiry. Reads live from the LMS API."
        table="lms_roles"
        live={roles.live}
        rows={roles.rows}
        columns={[
          { label: 'User', get: (r) => idShort(r.user_id) },
          { label: 'Role', get: (r) => s(r.role) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Assigned By', get: (r) => idShort(r.assigned_by) },
          { label: 'Assigned', get: (r) => dDateTime(r.assigned_at) },
          { label: 'Expires', get: (r) => dDateTime(r.expires_at) },
        ]}
      />

      <LmsTableSection
        title="Role Assignments"
        description="Scoped role assignments — which role applies to which course, cohort, or the whole academy."
        table="lms_role_assignments"
        live={assignments.live}
        rows={assignments.rows}
        panelOf="lms_roles"
        columns={[
          { label: 'User', get: (r) => idShort(r.user_id) },
          { label: 'Role ID', get: (r) => idShort(r.role_id) },
          { label: 'Definition', get: (r) => idShort(r.role_definition_id) },
          { label: 'Scope', get: (r) => s(r.scope_type) },
          { label: 'Scope ID', get: (r) => idShort(r.scope_id) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Assigned', get: (r) => dDateTime(r.assigned_at) },
        ]}
      />

      <LmsTableSection
        title="Role Definitions"
        description="The platform role catalog — permission sets, system roles, and sign-off authority. Reads live from the LMS API."
        table="role_definitions"
        live={definitions.live}
        rows={definitions.rows}
        columns={[
          { label: 'Key', get: (r) => s(r.role_key) },
          { label: 'Label', get: (r) => s(r.label) },
          { label: 'Description', get: (r) => trunc(r.description, 50) },
          { label: 'Permissions', get: (r) => strList(r.permissions) },
          { label: 'System', get: (r) => boolYN(r.is_system) },
          { label: 'Can Sign Off', get: (r) => boolYN(r.can_sign_off) },
          { label: 'Max Level', get: (r) => s(r.signoff_max_level) },
        ]}
      />

      <LmsTableSection
        title="Auth Method Registry"
        description="Registered sign-in methods for the academy — provider, type, and active state. Reads live from the LMS API."
        table="auth_method_registry"
        live={methods.live}
        rows={methods.rows}
        columns={[
          { label: 'Code', get: (r) => s(r.method_code) },
          { label: 'Method', get: (r) => s(r.method_name) },
          { label: 'Type', get: (r) => s(r.method_type) },
          { label: 'Provider', get: (r) => s(r.provider) },
          { label: 'Order', get: (r) => num(r.display_order), right: true },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
        ]}
      />

      <LmsTableSection
        title="Integration Credentials"
        description="Third-party integration credential metadata — service, type, validity, and last use. Credential values themselves are never displayed here."
        table="integration_credentials"
        live={credentials.live}
        rows={credentials.rows}
        columns={[
          { label: 'Service', get: (r) => s(r.service_name) },
          { label: 'Type', get: (r) => s(r.credential_type) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Expires', get: (r) => dDateTime(r.expires_at) },
          { label: 'Last Used', get: (r) => dDateTime(r.last_used_at) },
        ]}
      />

      <LmsTableSection
        title="Cross-Tenant Grants"
        description="Resource access granted between tenants — resource, grant level, and expiry. Reads live from the LMS API."
        table="cross_tenant_grants"
        live={grants.live}
        rows={grants.rows}
        columns={[
          { label: 'Granting Tenant', get: (r) => idShort(r.granting_tenant_id) },
          { label: 'Receiving Tenant', get: (r) => idShort(r.receiving_tenant_id) },
          { label: 'Resource', get: (r) => s(r.resource_type) },
          { label: 'Level', get: (r) => s(r.grant_level) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Expires', get: (r) => dDateTime(r.expires_at) },
        ]}
      />

      <LmsTableSection
        title="Cross-Tenant Staff Grants"
        description="Staff access granted across tenants — who, from where, to where, and revocation state. Reads live from the LMS API."
        table="cross_tenant_staff_grants"
        live={staffGrants.live}
        rows={staffGrants.rows}
        columns={[
          { label: 'Staff', get: (r) => idShort(r.staff_user_id) },
          { label: 'From Tenant', get: (r) => idShort(r.source_tenant_id) },
          { label: 'To Tenant', get: (r) => idShort(r.target_tenant_id) },
          { label: 'Grant', get: (r) => s(r.grant_type) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Granted', get: (r) => dDateTime(r.granted_at) },
          { label: 'Expires', get: (r) => dDateTime(r.expires_at) },
        ]}
      />

      <LmsTableSection
        title="LMS Sessions"
        description="Learner sign-in sessions — device origin, activity window, and session state. Session token hashes are never displayed. Reads live from the LMS API."
        table="lms_sessions"
        live={sessions.live}
        rows={sessions.rows}
        columns={[
          { label: 'User', get: (r) => idShort(r.user_id) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'IP', get: (r) => s(r.ip_address) },
          { label: 'Started', get: (r) => dDateTime(r.started_at) },
          { label: 'Last Activity', get: (r) => dDateTime(r.last_activity_at) },
          { label: 'Ended', get: (r) => dDateTime(r.ended_at) },
        ]}
      />

      <LmsTableSection
        title="Session Tokens"
        description="Issued session tokens by user — issue, expiry, and revocation. Token hashes are never displayed. Reads live from the LMS API."
        table="session_tokens"
        live={tokens.live}
        rows={tokens.rows}
        columns={[
          { label: 'User', get: (r) => idShort(r.user_id) },
          { label: 'Issued', get: (r) => dDateTime(r.created_at) },
          { label: 'Expires', get: (r) => dDateTime(r.expires_at) },
          { label: 'Revoked', get: (r) => dDateTime(r.revoked_at) },
        ]}
      />
    </div>
  );
}
