'use client';

import React, { useEffect, useState } from 'react';

// ============================================================================
// LMS Cluster 10 — Learner Workspace & Files surfaces.
//
// Component-coverage doctrine (Sunny, 2026-10-13): every table gets its
// component, shaped to the real lms.* columns (verified live against
// information_schema), standing in the shell now; hooks/APIs spin up fast
// later. A component standing ready with an honest state is COMPLETE — it
// never shows demo data.
//
// This file carries ONLY the homes the component map marked owed for
// Cluster 10 (4 tables): the learner's file workspace — folders,
// uploads, shared links — in the customer portal, and storage usage on
// both sides. None of the four had any surface before this file.
//
// Read status today:
//   LIVE — all four tables have /api/admin/lms/* list routes in the
//   established adminList pattern (built with this cluster); the admin
//   storage surface reads through useLmsList with the honest
//   standing-ready fallback where PostgREST does not expose the table.
//   The portal panel reads learner-scoped rows from /api/customer/learn
//   (the learner's own folders, uploads, and links, plus their storage
//   usage row). All four tables hold 0 rows today.
//   SECRET HYGIENE: shared_links.password_hash is never selected by the
//   portal read and never rendered anywhere; share tokens are not
//   displayed either — the surfaces show link state, not the bearer URL.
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

function num(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const n = Number(v);
  return Number.isNaN(n) ? s(v) : n.toLocaleString();
}

function bytes(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const n = Number(v);
  if (Number.isNaN(n)) return s(v);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function pctUsed(r: Row): string {
  const used = Number(r.total_size_bytes);
  const limit = Number(r.storage_limit_bytes);
  if (Number.isNaN(used) || Number.isNaN(limit) || !limit) return dash;
  return `${((used / limit) * 100).toFixed(1)}%`;
}

function viewsOf(r: Row): string {
  if (r.currentViews === null || r.currentViews === undefined) return dash;
  return r.maxViews === null || r.maxViews === undefined
    ? String(r.currentViews)
    : `${r.currentViews} / ${r.maxViews}`;
}

function pctUsedCamel(r: Row): string {
  const used = Number(r.totalSizeBytes);
  const limit = Number(r.storageLimitBytes);
  if (Number.isNaN(used) || Number.isNaN(limit) || !limit) return dash;
  return `${((used / limit) * 100).toFixed(1)}%`;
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
// STORAGE (ADMIN) — per-learner storage usage against limits: the admin
// side of lms.storage_usage (the learner side is the portal panel below).
// Mounted on /admin/lms-workspace.
// ============================================================================

export function StorageAdminSurface() {
  const usage = useLmsList('/api/admin/lms/storage_usage?limit=200');

  const rows = usage.live ? usage.rows ?? [] : [];
  const totalFiles = rows.reduce((acc, r) => acc + (Number(r.total_files) || 0), 0);
  const totalBytes = rows.reduce((acc, r) => acc + (Number(r.total_size_bytes) || 0), 0);

  const stats = [
    {
      label: 'Learners tracked',
      value: usage.live ? String(rows.length) : dash,
      sub: usage.live ? 'lms.storage_usage · live read' : 'lms.storage_usage · API pending',
    },
    {
      label: 'Total files',
      value: usage.live ? num(totalFiles) : dash,
      sub: 'across tracked learners',
    },
    {
      label: 'Total stored',
      value: usage.live ? bytes(totalBytes) : dash,
      sub: 'sum of total_size_bytes',
    },
    {
      label: 'Workspace tables',
      value: '4',
      sub: 'folders · uploads · links · usage',
    },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Learner file storage at a glance: how much each learner stores against their limit.
        Folders, uploads, and shared links themselves live in the learner&apos;s portal
        workspace; this is the admin side of the storage ledger.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Storage Usage"
        description="Per-learner storage totals — file counts, bytes used against the limit, and last recalculation. Reads live from the LMS API."
        table="storage_usage"
        live={usage.live}
        rows={usage.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.user_id) },
          { label: 'Files', get: (r) => num(r.total_files), right: true },
          { label: 'Used', get: (r) => bytes(r.total_size_bytes), right: true },
          { label: 'Limit', get: (r) => bytes(r.storage_limit_bytes), right: true },
          { label: '% Used', get: (r) => pctUsed(r), right: true },
          { label: 'Last Calculated', get: (r) => dDateTime(r.last_calculated_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// PORTAL PANEL — the learner's file workspace: folders, uploads, shared
// links, and their storage usage. Mounted in the customer-portal Learn
// page; data read learner-scoped from /api/customer/learn.
// ============================================================================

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
    <section className="space-y-5">
      <div>
        <p className="text-[11px] font-bold tracking-[0.18em] uppercase text-[#6B8F3E]">{label}</p>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-[#5C6660]">{intro}</p>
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
  emptyText?: string;
  panelOf?: string;
}) {
  return (
    <div className={`rounded-2xl bg-white p-5 shadow-sm ring-1 ring-[#E4E7E2] ${panelOf ? 'ml-4' : ''}`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-[15px] font-semibold text-[#1D241F]">{title}</h3>
          <p className="mt-0.5 max-w-2xl text-[13px] text-[#5C6660]">{description}</p>
        </div>
        <span className="shrink-0 rounded-full bg-[#F1F4EE] px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[#5C6660]">
          lms.{table}
          {panelOf ? ` · panel of ${panelOf}` : ''}
          {live ? ' · live read' : ' · API pending'}
        </span>
      </div>
      <div className="mt-4 overflow-hidden rounded-xl ring-1 ring-[#E4E7E2]">
        <table className="w-full text-sm">
          <thead className="bg-[#F7F8F5]">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.label}
                  className={`px-4 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-[#5C6660] ${col.right ? 'text-right' : ''}`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {live && rows && rows.length > 0 &&
              rows.map((r, i) => (
                <tr key={String(r.id ?? i)} className="border-t border-[#E4E7E2]">
                  {columns.map((col) => (
                    <td
                      key={col.label}
                      className={`px-4 py-2 text-[13px] text-[#1D241F] ${col.right ? 'text-right' : ''}`}
                    >
                      {col.get(r)}
                    </td>
                  ))}
                </tr>
              ))}
            {live && (!rows || rows.length === 0) && (
              <tr className="border-t border-[#E4E7E2]">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-[#5C6660]">
                  {emptyText ?? `Nothing in lms.${table} yet.`}
                </td>
              </tr>
            )}
            {!live && (
              <tr className="border-t border-[#E4E7E2]">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-[#5C6660]">
                  Surface ready — shaped to lms.{table}. Your records will appear here once this feed is connected.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ portal data

export interface FileFolderData {
  id: string;
  name: string | null;
  folderType: string | null;
  courseId: string | null;
  fileCount: number | null;
  totalSizeBytes: number | null;
  isShared: boolean | null;
}

export interface FileUploadData {
  id: string;
  fileName: string | null;
  fileType: string | null;
  fileSizeBytes: number | null;
  uploadStatus: string | null;
  isStarred: boolean | null;
  downloadCount: number | null;
  createdAt: string | null;
}

export interface SharedLinkData {
  id: string;
  resourceType: string | null;
  accessLevel: string | null;
  isPasswordProtected: boolean | null;
  expiresAt: string | null;
  maxViews: number | null;
  currentViews: number | null;
  isActive: boolean | null;
}

export interface StorageUsageData {
  id: string;
  totalFiles: number | null;
  totalSizeBytes: number | null;
  storageLimitBytes: number | null;
  lastCalculatedAt: string | null;
}

// ------------------------------------------------------------ files panel

export function FilesPortalPanel({
  fileFolders,
  fileUploads,
  sharedLinks,
  storageUsage,
}: {
  fileFolders: FileFolderData[];
  fileUploads: FileUploadData[];
  sharedLinks: SharedLinkData[];
  storageUsage: StorageUsageData[];
}) {
  const folderRows = fileFolders as unknown as Row[];
  const uploadRows = fileUploads as unknown as Row[];
  const linkRows = sharedLinks as unknown as Row[];
  const usageRows = storageUsage as unknown as Row[];
  return (
    <PortalPanelShell
      label="My files & workspace"
      intro="Your learning workspace — folders, uploaded files, links you have shared, and your storage usage — read live from your learner record."
    >
      <PortalTableSection
        title="Folders"
        description="Your workspace folders, by course and type."
        table="file_folders"
        live
        rows={folderRows}
        emptyText="No folders yet — your workspace folders will appear here."
        columns={[
          { label: 'Folder', get: (r) => s(r.name) },
          { label: 'Type', get: (r) => s(r.folderType) },
          { label: 'Course', get: (r) => idShort(r.courseId) },
          { label: 'Files', get: (r) => num(r.fileCount), right: true },
          { label: 'Size', get: (r) => bytes(r.totalSizeBytes), right: true },
          { label: 'Shared', get: (r) => boolYN(r.isShared) },
        ]}
      />

      <PortalTableSection
        title="Files"
        description="Files you have uploaded — coursework, artifacts, and attachments."
        table="file_uploads"
        live
        rows={uploadRows}
        emptyText="No files uploaded yet."
        columns={[
          { label: 'File', get: (r) => s(r.fileName) },
          { label: 'Type', get: (r) => s(r.fileType) },
          { label: 'Size', get: (r) => bytes(r.fileSizeBytes), right: true },
          { label: 'Status', get: (r) => s(r.uploadStatus) },
          { label: 'Starred', get: (r) => boolYN(r.isStarred) },
          { label: 'Downloads', get: (r) => num(r.downloadCount), right: true },
          { label: 'Uploaded', get: (r) => dDateTime(r.createdAt) },
        ]}
      />

      <PortalTableSection
        title="Shared Links"
        description="Links you have created to share workspace resources — access level, views, and expiry."
        table="shared_links"
        live
        rows={linkRows}
        emptyText="No shared links yet."
        columns={[
          { label: 'Resource', get: (r) => s(r.resourceType) },
          { label: 'Access', get: (r) => s(r.accessLevel) },
          { label: 'Password', get: (r) => boolYN(r.isPasswordProtected) },
          { label: 'Views', get: (r) => viewsOf(r), right: true },
          { label: 'Expires', get: (r) => dDateTime(r.expiresAt) },
          { label: 'Active', get: (r) => boolYN(r.isActive) },
        ]}
      />

      <PortalTableSection
        title="Storage"
        description="Your storage usage against your workspace limit."
        table="storage_usage"
        live
        rows={usageRows}
        emptyText="No storage recorded yet — usage appears after your first upload."
        columns={[
          { label: 'Files', get: (r) => num(r.totalFiles), right: true },
          { label: 'Used', get: (r) => bytes(r.totalSizeBytes), right: true },
          { label: 'Limit', get: (r) => bytes(r.storageLimitBytes), right: true },
          { label: '% Used', get: (r) => pctUsedCamel(r), right: true },
          { label: 'Last Calculated', get: (r) => dDateTime(r.lastCalculatedAt) },
        ]}
      />
    </PortalPanelShell>
  );
}
