/**
 * Admin API shared helper — Supabase REST via service role key.
 *
 * Standard contract (Agent A hooks depend on this):
 *   GET list   -> { data: T[], total: number }            (+ optional legacy alias)
 *   GET single -> { data: T }                              (404 if missing)
 *   POST       -> { data: T }                              (201)
 *   PATCH      -> { data: T }
 *   DELETE     -> { success: true }
 *   Errors     -> { error: string } with proper HTTP status
 *
 * Rules:
 * - tenant_id is always filtered/injected unless the table lacks the column
 *   (auto-fallback: on 400 mentioning tenant_id, retry without it).
 * - Missing/unexposed tables return { data: [], total: 0, _empty: true } — never crash.
 * - LMS routes (schema "lms") are served PG-NATIVE below: PostgREST cannot
 *   reach the lms schema (the recorded finding in lib/lms/admin-tables.ts —
 *   every lms call through sbFetch 404'd into the honest-empty, so the
 *   60-route admin LMS family never read or wrote a row). The pg path keeps
 *   this module's exact response contract.
 */
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { pgQuery, pgQueryStrict } from "@/lib/pg";
import { requireAdminApi } from "@/lib/admin/gate";
// M3: new admin routes gate on CAPABILITIES, not just admin-ness —
// requireCapabilityApi (capability + optional module leg) is the gate
// for migrated routes (admin/permissions, admin/settings/roles, admin
// crm appointments actions). The generic list/get/create helpers below
// keep their requireAdminApi gate for callers that bring no gate of
// their own. ONE DEFINITION PER GATE (workspace rule): a route that
// has already satisfied its own gate (requireModuleApi /
// requireCapabilityApi) for this request passes preGated so the helper
// does not stack a second, DIFFERENT gate on top — the stacked
// admin-only recheck silently refused module-granted staff (e.g. a
// tenant accountant) from the very Books lists their route gate had
// just admitted (found 2026-10-25, Track 4 accountant walk).
export { requireCapabilityApi } from "@/lib/capabilities/guards";
import { decodeBoundSelectionFromCookies } from "@/lib/admin/tenant-resolution";
import { SESSION_COOKIE_NAME, verifySessionToken, isSupabaseAdmin } from "@/lib/pawz-auth";
import { getCurrentUser } from "@/lib/auth/server";
import { resolveTenantId as resolveEnvTenantId } from "@/lib/tenant-id";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The caller's home tenant from their signed portal session, if the
 *  session carries the claim (sessions minted before the claim existed
 *  simply lack it). The payload is HMAC-verified — the tenant named
 *  there was resolved from the caller's own provisioning records at
 *  sign-in, so it is trustworthy as a DEFAULT (an explicit switcher
 *  selection still wins). */
function sessionHomeTenantFromCookies(cookie: string): string | null {
  try {
    for (const part of cookie.split(";")) {
      const eq = part.indexOf("=");
      if (eq < 0) continue;
      if (part.slice(0, eq).trim() !== SESSION_COOKIE_NAME) continue;
      const payload = verifySessionToken(decodeURIComponent(part.slice(eq + 1).trim()));
      const home = payload?.homeTenantId;
      return home && UUID_RE.test(home) ? home : null;
    }
  } catch {
    /* fall through */
  }
  return null;
}

const SB_URL = (process.env.SUPABASE_URL || "https://qdgfkxbkqcnuhckhvhzd.supabase.co").replace(/\/$/, "");
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

export const ADMIN_TENANT_ID = () => resolveEnvTenantId();

/** Cookie set by the tenant switcher (POST /api/admin/tenants/active). */
export const ACTIVE_TENANT_COOKIE = "pawz_active_tenant";

/**
 * Resolve the tenant for an admin API request.
 *
 * The tenant switcher stores the admin's chosen tenant in a cookie —
 * but the stored value is honored ONLY when it is identity-bound to
 * this caller (see lib/admin/tenant-resolution): a selection written
 * under another sign-in, or a legacy unbound value, is ignored. With
 * no valid selection, the caller's home tenant from their signed
 * portal session applies (a franchise caller defaults to THEIR
 * tenant); the master tenant is only the last resort, for callers
 * whose session carries no home-tenant claim. This sync path verifies
 * the binding against the portal session carried in the same request;
 * routes that can query the database should prefer
 * resolveActiveTenantId(), which additionally validates the selection
 * against the caller's entitled set live.
 */
export function resolveTenantId(req?: Request): string {
  try {
    const cookie = req?.headers.get("cookie") || "";
    const selected = decodeBoundSelectionFromCookies(cookie);
    if (selected) return selected;
    // No explicit selection: default to the CALLER'S home tenant from
    // their signed session — NOT unconditionally to master. Before this,
    // a franchise tenant who had not clicked the tenant switcher was
    // silently scoped to the MASTER tenant across this whole data
    // layer: they read headquarters' customers/orders and their own
    // writes landed on the master tenant. Routes that can query the
    // database should still prefer resolveActiveTenantId(), which
    // validates membership live; this claim is the sign-in-time default
    // for the sync surface (same trust model as the bound selection,
    // which is likewise validated when written, then trusted).
    const home = sessionHomeTenantFromCookies(cookie);
    if (home) return home;
  } catch {
    /* fall through */
  }
  return ADMIN_TENANT_ID();
}

export interface AdminListOpts {
  /** The calling route already satisfied its gate for this request —
   *  the helper must not re-gate with a different definition. */
  preGated?: boolean;
  schema?: string;
  search?: string;
  searchCols?: string[];
  limit?: number;
  offset?: number;
  order?: string;
  filters?: Record<string, string>;
  legacyKey?: string;
  noTenant?: boolean;
  pk?: string;
  /** Resolved tenant (e.g. via resolveTenantId(req)) — falls back to ADMIN_TENANT_ID() when omitted. */
  tenantId?: string;
}

export interface AdminRowOpts {
  /** See AdminListOpts.preGated — one definition per gate. */
  preGated?: boolean;
  schema?: string;
  legacyKey?: string;
  noTenant?: boolean;
  pk?: string;
  /** Resolved tenant (e.g. via resolveTenantId(req)) — falls back to ADMIN_TENANT_ID() when omitted. */
  tenantId?: string;
}

function escIlike(s: string): string {
  return s.replace(/[%*,()\\]/g, (m) => `\\${m}`);
}

async function sbFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`${SB_URL}/rest/v1/${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(init?.headers || {}),
    },
  });
}

function tablePath(table: string, schema: string): string {
  return schema === "public" ? table : `${schema}.${table}`;
}

function emptyList(note?: string) {
  return NextResponse.json({
    data: [],
    total: 0,
    _empty: true,
    ...(note ? { note } : {}),
  });
}

function withLegacy(payload: Record<string, any>, legacyKey?: string) {
  if (legacyKey && payload.data !== undefined) payload[legacyKey] = payload.data;
  return payload;
}

// ============================================================================
// PG-NATIVE LMS PATH — schema "lms" never reaches PostgREST (see header).
// Same contract as the REST path: list { data, total }, single { data },
// create 201 { data }, update { data }, delete { success: true }, missing
// table -> honest empty, missing row -> 404 { error }. Identifiers are
// validated against the live information_schema catalog before reaching
// SQL; every value is a bound parameter (the lib/lms/admin-tables.ts
// safety shape, generalized from its 11-table allowlist to any lms table
// a route names).
// ============================================================================

const lmsColCache = new Map<string, Set<string>>();

async function lmsColumns(table: string): Promise<Set<string>> {
  const cached = lmsColCache.get(table);
  if (cached) return cached;
  const rows = await pgQuery<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'lms' AND table_name = $1`,
    [table],
  );
  const cols = new Set(rows.map((r) => r.column_name));
  lmsColCache.set(table, cols);
  return cols;
}

// Write-path column lookup: unlike the lenient read path (which treats a
// failed catalog lookup as "table not found" and returns honest-empty),
// a write must NEVER proceed on a guessed catalog — a failed lookup here
// throws into the caller's 500 instead of letting an insert run blind
// and its swallowed failure surface as a 201 (see lmsCreate).
async function lmsColumnsStrict(table: string): Promise<Set<string>> {
  const rows = await pgQueryStrict<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'lms' AND table_name = $1`,
    [table],
  );
  const cols = new Set(rows.map((r) => r.column_name));
  lmsColCache.set(table, cols);
  return cols;
}

/**
 * The calling admin's auth user id, for filling author columns on create.
 * lms.author_id carries the AUTH user id (see lib/lms/teach.ts: a Teach
 * draft's author_id is actor.authUserId, and course visibility compares
 * author_id to the auth id) — never a made-up default. Resolution order
 * mirrors the admin gate (lib/admin/gate): the signed portal session
 * first (its sub is the auth id), then the Supabase session. Returns
 * null when no admin identity can be resolved — the caller must then
 * let the insert fail honestly, not invent an author.
 */
export async function adminAuthorIdFromSession(cookieHeader?: string | null): Promise<string | null> {
  try {
    if (cookieHeader) {
      for (const part of cookieHeader.split(";")) {
        const eq = part.indexOf("=");
        if (eq < 0) continue;
        if (part.slice(0, eq).trim() !== SESSION_COOKIE_NAME) continue;
        const payload = verifySessionToken(decodeURIComponent(part.slice(eq + 1).trim()));
        if (payload && payload.role === "admin" && payload.scope === "admin") return payload.sub;
      }
    } else {
      const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
      const payload = verifySessionToken(token);
      if (payload && payload.role === "admin" && payload.scope === "admin") return payload.sub;
    }
  } catch {
    /* fall through to the Supabase path */
  }
  try {
    const user = await getCurrentUser();
    if (user && (await isSupabaseAdmin(user.id))) return user.id;
  } catch {
    /* no resolvable admin identity */
  }
  return null;
}

async function lmsList(table: string, opts: AdminListOpts) {
  const {
    search = "",
    searchCols = [],
    limit = 100,
    offset = 0,
    order = "created_at.desc",
    filters = {},
    legacyKey,
    noTenant = false,
    pk = "id",
  } = opts;
  try {
    const cols = await lmsColumns(table);
    if (!cols.size) return emptyList(`lms.${table} not found`);
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (!noTenant && cols.has("tenant_id")) {
      params.push(opts.tenantId || ADMIN_TENANT_ID());
      clauses.push(`tenant_id = $${params.length}`);
    }
    for (const [k, v] of Object.entries(filters)) {
      if (!cols.has(k)) continue;
      params.push(v);
      clauses.push(`"${k}"::text = $${params.length}`);
    }
    const liveSearchCols = searchCols.filter((c) => cols.has(c));
    if (search && liveSearchCols.length) {
      params.push(`%${search}%`);
      clauses.push(`(${liveSearchCols.map((c) => `"${c}" ILIKE $${params.length}`).join(" OR ")})`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";

    let orderSql = "";
    const [orderCol, orderDir] = String(order || "").split(".");
    if (orderCol && cols.has(orderCol)) {
      orderSql = `ORDER BY "${orderCol}" ${orderDir === "asc" ? "ASC" : "DESC"}`;
    } else if (cols.has(pk)) {
      orderSql = `ORDER BY "${pk}" DESC`;
    }

    const countRows = await pgQuery<{ n: number }>(
      `SELECT count(*)::int AS n FROM lms."${table}" ${where}`,
      params,
    );
    const rows = await pgQuery<Record<string, unknown>>(
      `SELECT * FROM lms."${table}" ${where} ${orderSql} LIMIT ${Math.max(1, Math.min(limit || 100, 500))} OFFSET ${Math.max(0, offset || 0)}`,
      params,
    );
    return NextResponse.json(withLegacy({ data: rows, total: countRows[0]?.n ?? rows.length }, legacyKey));
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || `list ${table} failed` }, { status: 500 });
  }
}

async function lmsGet(table: string, id: string, opts: AdminRowOpts) {
  const { legacyKey, noTenant = false, pk = "id" } = opts;
  try {
    const cols = await lmsColumns(table);
    if (!cols.size) return emptyList(`lms.${table} not found`);
    if (!cols.has(pk)) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const params: unknown[] = [id];
    let sql = `SELECT * FROM lms."${table}" WHERE "${pk}"::text = $1`;
    if (!noTenant && cols.has("tenant_id")) {
      params.push(opts.tenantId || ADMIN_TENANT_ID());
      sql += ` AND tenant_id = $${params.length}`;
    }
    sql += ` LIMIT 1`;
    const rows = await pgQuery<Record<string, unknown>>(sql, params);
    if (!rows.length) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(withLegacy({ data: rows[0] }, legacyKey));
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || `get ${table} failed` }, { status: 500 });
  }
}

async function lmsCreate(table: string, body: any, opts: AdminRowOpts) {
  const { legacyKey, noTenant = false, pk = "id" } = opts;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  try {
    const cols = await lmsColumnsStrict(table);
    if (!cols.size) return NextResponse.json({ error: `lms.${table} not found` }, { status: 500 });
    const row: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
      if (!cols.has(k)) continue;
      if (k === pk || k === "created_at" || k === "updated_at") continue;
      row[k] = v;
    }
    if (!noTenant && cols.has("tenant_id")) row.tenant_id = opts.tenantId || ADMIN_TENANT_ID();
    // Author columns (e.g. announcements.author_id) are NOT NULL with no
    // default: a caller who omits one used to get a 201 carrying the
    // unpersisted input row, because pgQuery swallows the failed insert
    // into [] and the code returned `rows[0] ?? row`. Fill it from the
    // calling admin's session when resolvable; otherwise the insert
    // fails below and surfaces as a 500 — never a 201 for a row that
    // does not exist.
    if (cols.has("author_id") && (row.author_id === undefined || row.author_id === null)) {
      const authorId = await adminAuthorIdFromSession();
      if (authorId) row.author_id = authorId;
    }
    const keys = Object.keys(row);
    if (!keys.length) return NextResponse.json({ error: "No writable fields in body" }, { status: 400 });
    const rows = await pgQueryStrict<Record<string, unknown>>(
      `INSERT INTO lms."${table}" (${keys.map((k) => `"${k}"`).join(", ")})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")})
       RETURNING *`,
      keys.map((k) => row[k]),
    );
    if (!rows.length || !rows[0]) {
      return NextResponse.json({ error: `create ${table} failed: insert returned no row` }, { status: 500 });
    }
    return NextResponse.json(withLegacy({ data: rows[0] }, legacyKey), { status: 201 });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || `create ${table} failed` }, { status: 500 });
  }
}

async function lmsUpdate(table: string, id: string, body: any, opts: AdminRowOpts) {
  const { legacyKey, noTenant = false, pk = "id" } = opts;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  try {
    const cols = await lmsColumnsStrict(table);
    if (!cols.size) return NextResponse.json({ error: `lms.${table} not found` }, { status: 500 });
    if (!cols.has(pk)) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
      if (!cols.has(k)) continue;
      if (k === pk || k === "tenant_id" || k === "created_at") continue;
      params.push(v);
      sets.push(`"${k}" = $${params.length}`);
    }
    if (cols.has("updated_at")) sets.push(`updated_at = now()`);
    if (!sets.length) return NextResponse.json({ error: "No writable fields in body" }, { status: 400 });
    params.push(id);
    let sql = `UPDATE lms."${table}" SET ${sets.join(", ")} WHERE "${pk}"::text = $${params.length}`;
    if (!noTenant && cols.has("tenant_id")) {
      params.push(opts.tenantId || ADMIN_TENANT_ID());
      sql += ` AND tenant_id = $${params.length}`;
    }
    sql += ` RETURNING *`;
    // Strict: a failed update must throw into the 500 below, not surface
    // as a misleading 404. An empty result here means genuinely no row
    // matched, which is the only case that stays a 404.
    const rows = await pgQueryStrict<Record<string, unknown>>(sql, params);
    if (!rows.length) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(withLegacy({ data: rows[0] }, legacyKey));
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || `update ${table} failed` }, { status: 500 });
  }
}

async function lmsDelete(table: string, id: string, opts: AdminRowOpts) {
  const { noTenant = false, pk = "id" } = opts;
  try {
    const cols = await lmsColumnsStrict(table);
    if (!cols.size) return NextResponse.json({ error: `lms.${table} not found` }, { status: 500 });
    if (!cols.has(pk)) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const params: unknown[] = [id];
    let sql = `DELETE FROM lms."${table}" WHERE "${pk}"::text = $1`;
    if (!noTenant && cols.has("tenant_id")) {
      params.push(opts.tenantId || ADMIN_TENANT_ID());
      sql += ` AND tenant_id = $${params.length}`;
    }
    // Strict: a failed delete must throw into the 500 below, not
    // surface as a success for a row that was never deleted.
    await pgQueryStrict(sql, params);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || `delete ${table} failed` }, { status: 500 });
  }
}

export async function adminList(table: string, opts: AdminListOpts = {}) {
  // Admin gate (same as the write helpers below): every generic admin
  // read route funnels through here, and until now none of them had a
  // code gate — layout-level gating only. A non-admin caller must be
  // refused before any row is read.
  const gate = opts.preGated ? null : await requireAdminApi();
  if (gate) return gate;
  const {
    schema = "public",
    search = "",
    searchCols = [],
    limit = 100,
    offset = 0,
    order = "created_at.desc",
    filters = {},
    legacyKey,
    noTenant = false,
    pk = "id",
  } = opts;

  if (schema === "lms") return lmsList(table, opts);

  if (!SB_KEY) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not configured" }, { status: 500 });

  const params = new URLSearchParams();
  params.set("select", "*");
  const tid = opts.tenantId || ADMIN_TENANT_ID();
  if (!noTenant) params.set("tenant_id", `eq.${tid}`);
  for (const [k, v] of Object.entries(filters)) params.set(k, `eq.${v}`);
  if (search && searchCols.length > 0) {
    const term = escIlike(search);
    params.set("or", `(${searchCols.map((c) => `${c}.ilike.*${term}*`).join(",")})`);
  }
  params.set("order", order);
  params.set("limit", String(Math.max(1, Math.min(limit || 100, 500))));
  params.set("offset", String(Math.max(0, offset || 0)));

  try {
    const res = await sbFetch(`${tablePath(table, schema)}?${params.toString()}`);
    if (res.status === 404) {
      return emptyList(schema === "lms" ? "lms schema not exposed via PostgREST" : `table ${table} not found`);
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      if (!noTenant && /tenant_id/i.test(txt)) {
        return adminList(table, { ...opts, noTenant: true });
      }
      // Column (e.g. created_at) may not exist for ordering — retry unordered once
      if (/column .* does not exist/i.test(txt) && order !== pk) {
        return adminList(table, { ...opts, order: pk });
      }
      return NextResponse.json({ error: `list ${table} failed: ${txt.slice(0, 220)}` }, { status: 502 });
    }
    const rows = (await res.json()) as any[];
    return NextResponse.json(withLegacy({ data: rows, total: rows.length }, legacyKey));
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || `list ${table} failed` }, { status: 500 });
  }
}

export async function adminGet(table: string, id: string, opts: AdminRowOpts = {}) {
  // Admin gate (same as adminList above): every generic admin single-row
  // read funnels through here.
  const gate = opts.preGated ? null : await requireAdminApi();
  if (gate) return gate;
  const { schema = "public", legacyKey, noTenant = false, pk = "id" } = opts;
  if (schema === "lms") return lmsGet(table, id, opts);
  if (!SB_KEY) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not configured" }, { status: 500 });
  const params = new URLSearchParams();
  params.set("select", "*");
  params.set(pk, `eq.${id}`);
  if (!noTenant) params.set("tenant_id", `eq.${opts.tenantId || ADMIN_TENANT_ID()}`);
  params.set("limit", "1");
  try {
    const res = await sbFetch(`${tablePath(table, schema)}?${params.toString()}`);
    if (res.status === 404) return emptyList(schema === "lms" ? "lms schema not exposed via PostgREST" : `table ${table} not found`);
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      if (!noTenant && /tenant_id/i.test(txt)) return adminGet(table, id, { ...opts, noTenant: true });
      return NextResponse.json({ error: `get ${table} failed: ${txt.slice(0, 220)}` }, { status: 502 });
    }
    const rows = (await res.json()) as any[];
    if (!rows.length) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(withLegacy({ data: rows[0] }, legacyKey));
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || `get ${table} failed` }, { status: 500 });
  }
}

export async function adminCreate(table: string, body: any, opts: AdminRowOpts = {}) {
  // Admin gate (same as /api/admin/lms/publish): every generic admin
  // write route funnels through here, and until now none of them had a
  // code gate — layout-level gating only. A non-admin caller must be
  // refused before any row is written, including on the lms-schema
  // pg-native path below.
  const gate = opts.preGated ? null : await requireAdminApi();
  if (gate) return gate;
  const { schema = "public", legacyKey, noTenant = false, pk = "id" } = opts;
  if (schema === "lms") return lmsCreate(table, body, opts);
  if (!SB_KEY) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not configured" }, { status: 500 });
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  const row: Record<string, any> = { ...body };
  delete row[pk]; // never allow client-set PK on create
  if (!noTenant) row.tenant_id = opts.tenantId || ADMIN_TENANT_ID();
  try {
    const res = await sbFetch(tablePath(table, schema), { method: "POST", body: JSON.stringify(row) });
    if (res.status === 404) return emptyList(schema === "lms" ? "lms schema not exposed via PostgREST" : `table ${table} not found`);
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      if (!noTenant && /tenant_id/i.test(txt)) {
        delete row.tenant_id;
        return adminCreate(table, body, { ...opts, noTenant: true });
      }
      return NextResponse.json({ error: `create ${table} failed: ${txt.slice(0, 220)}` }, { status: 502 });
    }
    const rows = (await res.json()) as any[];
    // Same honesty rule as the LMS path: a 201 must carry the row the
    // database actually returned, never the unpersisted input.
    if (!rows.length || !rows[0]) {
      return NextResponse.json({ error: `create ${table} failed: insert returned no row` }, { status: 502 });
    }
    return NextResponse.json(withLegacy({ data: rows[0] }, legacyKey), { status: 201 });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || `create ${table} failed` }, { status: 500 });
  }
}

export async function adminUpdate(table: string, id: string, body: any, opts: AdminRowOpts = {}) {
  const gate = opts.preGated ? null : await requireAdminApi();
  if (gate) return gate;
  const { schema = "public", legacyKey, noTenant = false, pk = "id" } = opts;
  if (schema === "lms") return lmsUpdate(table, id, body, opts);
  if (!SB_KEY) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not configured" }, { status: 500 });
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  const row: Record<string, any> = { ...body };
  delete row[pk];
  delete row.tenant_id; // tenant is immutable via API
  delete row.created_at;
  const params = new URLSearchParams();
  params.set(pk, `eq.${id}`);
  if (!noTenant) params.set("tenant_id", `eq.${opts.tenantId || ADMIN_TENANT_ID()}`);
  try {
    const res = await sbFetch(`${tablePath(table, schema)}?${params.toString()}`, {
      method: "PATCH",
      body: JSON.stringify(row),
    });
    if (res.status === 404) return emptyList(schema === "lms" ? "lms schema not exposed via PostgREST" : `table ${table} not found`);
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      if (!noTenant && /tenant_id/i.test(txt)) return adminUpdate(table, id, body, { ...opts, noTenant: true });
      return NextResponse.json({ error: `update ${table} failed: ${txt.slice(0, 220)}` }, { status: 502 });
    }
    const rows = (await res.json()) as any[];
    if (!rows.length) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(withLegacy({ data: rows[0] }, legacyKey));
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || `update ${table} failed` }, { status: 500 });
  }
}

export async function adminDelete(table: string, id: string, opts: AdminRowOpts = {}) {
  const gate = opts.preGated ? null : await requireAdminApi();
  if (gate) return gate;
  const { schema = "public", noTenant = false, pk = "id" } = opts;
  if (schema === "lms") return lmsDelete(table, id, opts);
  if (!SB_KEY) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not configured" }, { status: 500 });
  const params = new URLSearchParams();
  params.set(pk, `eq.${id}`);
  if (!noTenant) params.set("tenant_id", `eq.${opts.tenantId || ADMIN_TENANT_ID()}`);
  try {
    const res = await sbFetch(`${tablePath(table, schema)}?${params.toString()}`, { method: "DELETE" });
    if (res.status === 404) return emptyList(schema === "lms" ? "lms schema not exposed via PostgREST" : `table ${table} not found`);
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      if (!noTenant && /tenant_id/i.test(txt)) return adminDelete(table, id, { ...opts, noTenant: true });
      return NextResponse.json({ error: `delete ${table} failed: ${txt.slice(0, 220)}` }, { status: 502 });
    }
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || `delete ${table} failed` }, { status: 500 });
  }
}

/** Parse pagination + search from a request URL. */
export function adminQuery(req: Request) {
  const { searchParams } = new URL(req.url);
  const limit = parseInt(searchParams.get("limit") || "100", 10);
  const offset = parseInt(searchParams.get("offset") || "0", 10);
  return {
    search: searchParams.get("search") || "",
    limit: Number.isFinite(limit) ? limit : 100,
    offset: Number.isFinite(offset) ? offset : 0,
    filters: Object.fromEntries(
      // "include" is a route-level expansion directive (e.g. the journal's
      // include=lines), never a column filter — passing it through made
      // PostgREST filter on a nonexistent `include` column and emptied
      // the Books / General Ledger surface (verified live 2026-10-25).
      [...searchParams.entries()].filter(([k]) => !["search", "limit", "offset", "order", "include"].includes(k)),
    ),
    order: searchParams.get("order") || undefined,
  };
}
