// Partner API (the public developer API documented at /developers).
//
// Authentication: `Authorization: Bearer <key>` where the key is a row in
// public.api_keys. Only the SHA-256 hash is stored; the plaintext is shown
// once at issuance. A key is scoped to one tenant, and optionally to one
// seller (seller_id NULL = tenant-wide, e.g. the house platform key).
// Every read below is filtered by the key's scope — a key never sees
// another tenant's data.
//
// Response conventions (per the published API reference): resource
// objects are JSON; collections return { data, next_cursor }; money is a
// decimal string with a currency field; failures are
// { error: { code, message } }.
//
// Data access: catalog/inventory read through the pg pool (the app role
// owns those tables). Orders read through the service-role REST API —
// commerce_orders / seller_orders are owned by another role and are
// RLS-walled from the pool role (RLS on, no policy), which is the
// platform's sanctioned bypass path, the same one docs-center uses.

import { createHash } from "node:crypto";
import { pgQueryStrict } from "@/lib/pg";
import { MASTER_TENANT_ID } from "@/lib/site-tenant-shared";

export interface ApiKeyScope {
  keyId: string;
  tenantId: string;
  sellerId: string | null;
  tier: string;
  // "portal" = issued from the developer dashboard (public.api_keys,
  // the imported dev portal's table); "legacy" = the interim
  // partner_api_keys table from the API's first ship.
  source: "portal" | "legacy";
  userId: string | null;
  scopes: string[];
}

export function apiError(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

const scopeByRequest = new WeakMap<Request, ApiKeyScope>();

export async function authenticateApiKey(req: Request): Promise<ApiKeyScope | null> {
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return null;
  const keyHash = createHash("sha256").update(match[1].trim()).digest("hex");

  // Primary: developer-portal keys (public.api_keys). Tenant scope
  // resolves through the key's organization (organizations.tenant_id).
  const portalRows = await pgQueryStrict<{
    id: string;
    user_id: string;
    scopes: string[] | null;
    tenant_id: string | null;
  }>(
    `SELECT k.id, k.user_id, k.scopes, o.tenant_id
       FROM public.api_keys k
       LEFT JOIN public.organizations o ON o.id = k.organization_id
      WHERE k.key_hash = $1
        AND k.revoked = false
        AND (k.expires_at IS NULL OR k.expires_at > now())`,
    [keyHash],
  );
  const portal = portalRows[0];
  if (portal) {
    pgQueryStrict(`UPDATE public.api_keys SET last_used = now() WHERE id = $1`, [portal.id]).catch(
      () => undefined,
    );
    const scope: ApiKeyScope = {
      keyId: portal.id,
      tenantId: portal.tenant_id ?? MASTER_TENANT_ID,
      sellerId: null,
      tier: "partner",
      source: "portal",
      userId: portal.user_id,
      scopes: portal.scopes ?? [],
    };
    scopeByRequest.set(req, scope);
    return scope;
  }

  // Legacy: the interim partner_api_keys table (house key issued at the
  // API's first ship). Kept working until those keys are re-issued from
  // the developer dashboard.
  const rows = await pgQueryStrict<{ id: string; tenant_id: string; seller_id: string | null; tier: string }>(
    `SELECT id, tenant_id, seller_id, tier
       FROM public.partner_api_keys
      WHERE key_hash = $1 AND status = 'active'`,
    [keyHash],
  );
  const row = rows[0];
  if (!row) return null;
  // Best-effort usage stamp; never blocks or fails the request.
  pgQueryStrict(`UPDATE public.partner_api_keys SET last_used_at = now() WHERE id = $1`, [row.id]).catch(
    () => undefined,
  );
  const scope: ApiKeyScope = {
    keyId: row.id,
    tenantId: row.tenant_id,
    sellerId: row.seller_id,
    tier: row.tier,
    source: "legacy",
    userId: null,
    scopes: [],
  };
  scopeByRequest.set(req, scope);
  return scope;
}

// ---------------------------------------------------------------------------
// Usage metering for portal-issued keys: every authenticated API call is
// recorded in api_key_events and rolled into usage_daily, which is what
// the developer dashboard's Usage page reads. Best-effort — metering
// never blocks or fails the API response.
// ---------------------------------------------------------------------------

export function withUsageLog(
  handler: (req: Request, ctx: unknown) => Promise<Response>,
): (req: Request, ctx: unknown) => Promise<Response> {
  return async (req: Request, ctx: unknown) => {
    const started = Date.now();
    const res = await handler(req, ctx);
    const scope = scopeByRequest.get(req);
    if (scope?.source === "portal") {
      const duration = Date.now() - started;
      const path = new URL(req.url).pathname;
      const isError = res.status >= 400 ? 1 : 0;
      pgQueryStrict(
        `INSERT INTO public.api_key_events
           (api_key_id, user_id, method, path, status, duration_ms)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [scope.keyId, scope.userId, req.method, path, res.status, duration],
      ).catch(() => undefined);
      pgQueryStrict(
        `INSERT INTO public.usage_daily
           (api_key_id, user_id, day, request_count, error_count)
         VALUES ($1, $2, CURRENT_DATE, 1, $3)
         ON CONFLICT (api_key_id, day) DO UPDATE SET
           request_count = usage_daily.request_count + 1,
           error_count = usage_daily.error_count + $3,
           updated_at = now()`,
        [scope.keyId, scope.userId, isError],
      ).catch(() => undefined);
    }
    return res;
  };
}

export async function requireApiKey(
  req: Request,
): Promise<{ scope: ApiKeyScope } | { error: Response }> {
  try {
    const scope = await authenticateApiKey(req);
    if (!scope) {
      return {
        error: apiError(401, "unauthorized", "A valid API key is required. Send it as a Bearer token"),
      };
    }
    return { scope };
  } catch {
    return { error: apiError(503, "unavailable", "The API data store is unavailable just now.") };
  }
}

// ---------------------------------------------------------------------------
// Service-role REST reads (orders). Throws on transport/HTTP failure so
// callers can answer 503; an empty result is a real empty result.
// ---------------------------------------------------------------------------

const SB_URL = (
  process.env.SUPABASE_URL || "https://qdgfkxbkqcnuhckhvhzd.supabase.co"
).replace(/\/$/, "");
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

export async function sbSelect<T = Record<string, unknown>>(
  table: string,
  params: Record<string, string>,
): Promise<T[]> {
  if (!SB_KEY) throw new Error("service role not configured");
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`${SB_URL}/rest/v1/${table}?${qs}`, {
    headers: {
      apikey: SB_KEY,
      authorization: `Bearer ${SB_KEY}`,
      accept: "application/json",
    },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`rest ${table} ${res.status}`);
  return (await res.json()) as T[];
}

// ---------------------------------------------------------------------------
// Keyset pagination: ?limit= (default 50, max 200) and ?cursor= (opaque).
// ---------------------------------------------------------------------------

export function pageParams(req: Request): { limit: number; cursor: string | null } {
  const url = new URL(req.url);
  const raw = parseInt(url.searchParams.get("limit") ?? "", 10);
  const limit = Number.isFinite(raw) ? Math.min(Math.max(raw, 1), 200) : 50;
  return { limit, cursor: url.searchParams.get("cursor") };
}

export function encodeCursor(createdAt: string, id: string): string {
  return Buffer.from(`${createdAt}|${id}`, "utf8").toString("base64url");
}

export function decodeCursor(cursor: string | null): { createdAt: string; id: string } | null {
  if (!cursor) return null;
  try {
    const raw = Buffer.from(cursor, "base64url").toString("utf8");
    const [createdAt, id] = raw.split("|");
    return createdAt && id ? { createdAt, id } : null;
  } catch {
    return null;
  }
}

export function listResponse<T extends { created_at: string; id: string }>(
  rows: T[],
  limit: number,
): Response {
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const next_cursor =
    rows.length > limit && last ? encodeCursor(last.created_at, last.id) : null;
  return Response.json({ data: page, next_cursor });
}
