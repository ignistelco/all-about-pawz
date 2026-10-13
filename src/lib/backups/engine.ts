// ---------------------------------------------------------------------------
// Per-tenant backup engine — backups are a PAID add-on.
//
// Every tenant gets a backup scenario, but only tenants who purchased the
// add-on (public.tenants.backup_addon_enabled = true) can run one. The gate
// is enforced HERE, in the engine, so every caller (Settings API, nightly
// cron, the system "Run Backup" quick action) inherits it — hiding a button
// in the UI is not the gate.
//
// What a backup is: a point-in-time JSON snapshot of the tenant's rows from
// the core operational tables (BACKUP_TABLES below — every one verified as a
// base table carrying tenant_id), plus a manifest (tenant, timestamp,
// per-table row counts, total rows, sha256). The archive is uploaded to the
// PRIVATE `tenant-backups` storage bucket at <tenant_id>/<timestamp>.json
// and recorded in public.platform_backups. A backup is only ever marked
// 'completed' after the archive object is confirmed stored; any failure
// records status='failed' with the real error — never a false completed.
//
// Transport: the service-role Supabase REST + Storage APIs (the same
// supabaseConfig used by the customer-documents flow in
// src/app/api/admin/crm/documents/route.ts), so the engine runs identically
// on Vercel and from a local script — there is no second code path.
// ---------------------------------------------------------------------------

import { createHash } from "crypto";
import { supabaseConfig, supabaseReady } from "@/lib/repo";

export const BACKUP_BUCKET = "tenant-backups";

export const BACKUP_UPSELL_MESSAGE =
  "Backup & storage is a paid add-on for this tenant. Enable the backup add-on to run nightly backups and download archives.";

export class BackupNotEntitledError extends Error {
  code = "BACKUP_NOT_ENTITLED";
  constructor() {
    super(BACKUP_UPSELL_MESSAGE);
    this.name = "BackupNotEntitledError";
  }
}

// Core operational tables exported for every tenant backup. All verified
// live (2026-10-13) as base tables in `public` carrying a tenant_id column.
// Order is stable so archives diff cleanly.
export const BACKUP_TABLES = [
  // CRM
  "crm_customers",
  "crm_pets",
  "crm_customer_pets",
  "crm_appointments",
  "crm_appointment_pets",
  "crm_appointment_services",
  "crm_services",
  "crm_service_packages",
  "crm_staff",
  "crm_documents",
  "crm_notes",
  "crm_activity",
  "crm_messages",
  "crm_leads",
  "crm_grooming_records",
  // Shop storefront records
  "customers",
  "dogs",
  "bookings",
  // Commerce
  "commerce_orders",
  "commerce_order_items",
  "commerce_payments",
  "commerce_sales",
  "commerce_deposits",
  "commerce_refunds",
  "commerce_gift_cards",
  "commerce_shipping_labels",
  "commerce_catalog_items",
  // Invoicing (single invoice record — enterprise AR; the duplicate
  // storefront invoices/invoice_items tables were consolidated into
  // these and dropped 2026-10-13)
  "acct_ar_invoices",
  "acct_ar_invoice_lines",
  "acct_ar_receipts",
  // Communications
  "communications",
  "email_messages",
  "customer_notifications",
  // Accounting core (the books)
  "acct_chart_of_accounts",
  "acct_journal_entries",
  "acct_journal_lines",
  "acct_bank_accounts",
  // Inventory + purchasing
  "erp_inventory_balances",
  "erp_inventory_movements",
  "erp_purchase_orders",
  "erp_purchase_order_lines",
  // Tenant operations
  "order_cases",
  "ship_from_addresses",
  "tenant_locations",
] as const;

const PAGE_SIZE = 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BACKUP_TYPES = new Set(["full", "incremental", "export", "pre_migration"]);

export interface BackupRow {
  id: string;
  tenant_id: string;
  backup_type: string;
  scope: string;
  status: string;
  storage_url: string | null;
  size_bytes: number | null;
  checksum_sha256: string | null;
  row_counts: Record<string, number>;
  started_at: string | null;
  completed_at: string | null;
  error_message: string | null;
  requested_by: string | null;
  created_at: string;
}

export interface BackupResult {
  id: string;
  tenantId: string;
  status: "completed";
  storagePath: string;
  sizeBytes: number;
  checksumSha256: string;
  rowCounts: Record<string, number>;
  totalRows: number;
  tableCount: number;
  startedAt: string;
  completedAt: string;
}

function requireConfig() {
  if (!supabaseReady || !supabaseConfig.url || !supabaseConfig.key) {
    throw new Error("Supabase is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing) — backup cannot run.");
  }
  return { url: supabaseConfig.url.replace(/\/$/, ""), key: supabaseConfig.key as string };
}

function restHeaders(key: string, extra: Record<string, string> = {}): Record<string, string> {
  return { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...extra };
}

async function restJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { url, key } = requireConfig();
  const res = await fetch(`${url}/rest/v1/${path}`, { ...init, headers: restHeaders(key, (init.headers as Record<string, string>) || {}) });
  if (!res.ok) {
    const t = await res.text().catch(() => res.statusText);
    throw new Error(`Supabase REST ${init.method || "GET"} ${path.split("?")[0]} failed (${res.status}): ${t.slice(0, 400)}`);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

// ---------------------------------------------------------------------------
// Entitlement
// ---------------------------------------------------------------------------

export async function getBackupEntitlement(tenantId: string): Promise<{ entitled: boolean; tenantName: string | null }> {
  const rows = await restJson<Array<{ name: string | null; backup_addon_enabled: boolean }>>(
    `tenants?id=eq.${encodeURIComponent(tenantId)}&select=name,backup_addon_enabled`,
  );
  if (!rows || rows.length === 0) return { entitled: false, tenantName: null };
  return { entitled: rows[0].backup_addon_enabled === true, tenantName: rows[0].name ?? null };
}

export async function listEntitledTenants(): Promise<Array<{ id: string; name: string | null }>> {
  return restJson<Array<{ id: string; name: string | null }>>(
    `tenants?backup_addon_enabled=eq.true&select=id,name&order=created_at.asc`,
  );
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** Every row a tenant owns in one table, paginated past the PostgREST cap. */
async function fetchTenantRows(table: string, tenantId: string): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  let offset = 0;
  for (;;) {
    const page = await restJson<Record<string, unknown>[]>(
      `${table}?tenant_id=eq.${encodeURIComponent(tenantId)}&select=*&limit=${PAGE_SIZE}&offset=${offset}`,
    );
    const rows = Array.isArray(page) ? page : [];
    out.push(...rows);
    if (rows.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  return out;
}

export async function listTenantBackups(tenantId: string, limit = 50): Promise<BackupRow[]> {
  const rows = await restJson<BackupRow[]>(
    `platform_backups?tenant_id=eq.${encodeURIComponent(tenantId)}&select=*&order=created_at.desc&limit=${Math.min(Math.max(limit, 1), 200)}`,
  );
  return Array.isArray(rows) ? rows : [];
}

export async function getTenantBackup(tenantId: string, backupId: string): Promise<BackupRow | null> {
  if (!UUID_RE.test(backupId)) return null;
  const rows = await restJson<BackupRow[]>(
    `platform_backups?id=eq.${encodeURIComponent(backupId)}&tenant_id=eq.${encodeURIComponent(tenantId)}&select=*&limit=1`,
  );
  return rows && rows.length > 0 ? rows[0] : null;
}

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

async function insertBackupRow(row: Record<string, unknown>): Promise<BackupRow> {
  const rows = await restJson<BackupRow[]>("platform_backups", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(row),
  });
  if (!rows || rows.length === 0) throw new Error("platform_backups insert returned no row");
  return rows[0];
}

async function updateBackupRow(id: string, patch: Record<string, unknown>): Promise<void> {
  await restJson(`platform_backups?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify(patch),
  });
}

async function uploadArchive(storagePath: string, body: Buffer): Promise<void> {
  const { url, key } = requireConfig();
  const res = await fetch(`${url}/storage/v1/object/${BACKUP_BUCKET}/${storagePath}`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", "x-upsert": "false" },
    // Copy into a plain Uint8Array — fetch's BodyInit rejects Node's Buffer type.
    body: new Uint8Array(body),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => res.statusText);
    throw new Error(`Storage upload to ${BACKUP_BUCKET}/${storagePath} failed (${res.status}): ${t.slice(0, 400)}`);
  }
}

export interface RunBackupOptions {
  /** auth.users id of the admin who asked, when known (platform_backups.requested_by FK). */
  requestedBy?: string | null;
  /** platform_backups.backup_type vocabulary; the snapshot itself is always full. */
  backupType?: string;
  /** Where the run came from ("settings" | "cron" | "quick_action") — recorded in the manifest. */
  source?: string;
}

export async function runTenantBackup(tenantId: string, opts: RunBackupOptions = {}): Promise<BackupResult> {
  requireConfig();

  // The add-on gate lives in the engine: no caller can run a backup for a
  // tenant who hasn't purchased it.
  const { entitled, tenantName } = await getBackupEntitlement(tenantId);
  if (!entitled) throw new BackupNotEntitledError();

  const backupType = opts.backupType && BACKUP_TYPES.has(opts.backupType) ? opts.backupType : "full";
  const startedAt = new Date();
  const startedIso = startedAt.toISOString();
  const stamp = startedIso.replace(/[:.]/g, "-");
  const storagePath = `${tenantId}/${stamp}.json`;

  // Record the attempt up front so a crash mid-run leaves a truthful
  // 'running'/'failed' row, not silence. requested_by is an FK to
  // auth.users — if the caller's id isn't one, retry without it rather than
  // failing the whole backup on the audit field.
  const baseRow: Record<string, unknown> = {
    tenant_id: tenantId,
    backup_type: backupType,
    scope: "tenant",
    status: "running",
    started_at: startedIso,
    row_counts: {},
  };
  let record: BackupRow;
  try {
    record = await insertBackupRow(
      opts.requestedBy && UUID_RE.test(opts.requestedBy) ? { ...baseRow, requested_by: opts.requestedBy } : baseRow,
    );
  } catch {
    record = await insertBackupRow(baseRow);
  }

  try {
    const data: Record<string, Record<string, unknown>[]> = {};
    const rowCounts: Record<string, number> = {};
    let totalRows = 0;
    for (const table of BACKUP_TABLES) {
      const rows = await fetchTenantRows(table, tenantId);
      data[table] = rows;
      rowCounts[table] = rows.length;
      totalRows += rows.length;
    }

    const completedAt = new Date();
    const archive = {
      format: "aapawz-tenant-backup",
      version: 1,
      backup_id: record.id,
      tenant_id: tenantId,
      tenant_name: tenantName,
      created_at: completedAt.toISOString(),
      source: opts.source || "manual",
      snapshot: "full",
      manifest: { tables: rowCounts, total_rows: totalRows, table_count: BACKUP_TABLES.length },
      data,
    };
    const body = Buffer.from(JSON.stringify(archive), "utf8");
    const checksum = createHash("sha256").update(body).digest("hex");

    // The row is marked completed ONLY after the archive object is stored.
    await uploadArchive(storagePath, body);

    await updateBackupRow(record.id, {
      status: "completed",
      storage_url: storagePath,
      size_bytes: body.byteLength,
      checksum_sha256: checksum,
      row_counts: rowCounts,
      completed_at: completedAt.toISOString(),
      error_message: null,
    });

    return {
      id: record.id,
      tenantId,
      status: "completed",
      storagePath,
      sizeBytes: body.byteLength,
      checksumSha256: checksum,
      rowCounts,
      totalRows,
      tableCount: BACKUP_TABLES.length,
      startedAt: startedIso,
      completedAt: completedAt.toISOString(),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // Best-effort: record the failure truthfully. The original error is what
    // propagates either way.
    await updateBackupRow(record.id, {
      status: "failed",
      completed_at: new Date().toISOString(),
      error_message: message.slice(0, 1000),
    }).catch(() => null);
    const wrapped = new Error(message) as Error & { backupId?: string };
    wrapped.backupId = record.id;
    throw wrapped;
  }
}

// ---------------------------------------------------------------------------
// Downloads — 1-hour signed URLs, minted only for the owning tenant's rows.
// ---------------------------------------------------------------------------

export async function signBackupDownload(
  tenantId: string,
  backupId: string,
): Promise<{ url: string; expiresIn: number; backup: BackupRow }> {
  const backup = await getTenantBackup(tenantId, backupId);
  if (!backup) throw new Error("Backup not found for this tenant");
  if (backup.status !== "completed" || !backup.storage_url) {
    throw new Error(`Backup is not downloadable (status: ${backup.status})`);
  }
  const { url, key } = requireConfig();
  const res = await fetch(`${url}/storage/v1/object/sign/${BACKUP_BUCKET}`, {
    method: "POST",
    headers: restHeaders(key),
    body: JSON.stringify({ expiresIn: 3600, paths: [backup.storage_url] }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => res.statusText);
    throw new Error(`Could not sign download URL (${res.status}): ${t.slice(0, 300)}`);
  }
  const rows = (await res.json()) as Array<{ path?: string; signedURL?: string }>;
  const signed = rows?.find((r) => r.path === backup.storage_url)?.signedURL || rows?.[0]?.signedURL;
  if (!signed) throw new Error("Could not sign download URL (empty response)");
  return { url: `${url}/storage/v1${signed}`, expiresIn: 3600, backup };
}
