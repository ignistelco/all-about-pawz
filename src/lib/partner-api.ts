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

export interface ApiKeyScope {
  keyId: string;
  tenantId: string;
  sellerId: string | null;
  tier: string;
}

export function apiError(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

export async function authenticateApiKey(req: Request): Promise<ApiKeyScope | null> {
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return null;
  const keyHash = createHash("sha256").update(match[1].trim()).digest("hex");
  const rows = await pgQueryStrict<{ id: string; tenant_id: string; seller_id: string | null; tier: string }>(
    `SELECT id, tenant_id, seller_id, tier
       FROM public.api_keys
      WHERE key_hash = $1 AND status = 'active'`,
    [keyHash],
  );
  const row = rows[0];
  if (!row) return null;
  // Best-effort usage stamp; never blocks or fails the request.
  pgQueryStrict(`UPDATE public.api_keys SET last_used_at = now() WHERE id = $1`, [row.id]).catch(
    () => undefined,
  );
  return { keyId: row.id, tenantId: row.tenant_id, sellerId: row.seller_id, tier: row.tier };
}

export async function requireApiKey(
  req: Request,
): Promise<{ scope: ApiKeyScope } | { error: Response }> {
  try {
    const scope = await authenticateApiKey(req);
    if (!scope) {
      return {
        error: apiError(401, "unauthorized", "A valid API key is required. Send it as a Bearer <redacted>"),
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
