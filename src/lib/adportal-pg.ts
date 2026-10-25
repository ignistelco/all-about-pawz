import { Pool, type QueryResultRow } from "pg";

/**
 * Direct PostgreSQL connection pool — bypasses Prisma entirely.
 *
 * Used for operations that Prisma can't express cleanly:
 *   - INSERT into auth.users with crypt() for password hashing
 *   - DDL operations (CREATE FUNCTION, etc.)
 *
 * Connection details come from DATABASE_URL. The URL parsing is manual
 * because the password contains "!!" which can confuse URL parsers.
 */

// ---------------------------------------------------------------------------
// POOL HARDENING (2026-10-24, architecture audit root cause ⑤):
//  • globalThis singleton — a plain module-level `let` is instantiated PER
//    TURBOPACK CHUNK, so this file could silently run several pools in one
//    serverless process, each holding up to 5 session-mode sockets.
//  • TX-pooler preference — same resolution order as lib/pg.ts
//    (SUPABASE_DB_POOLER_URL → SUPABASE_TX_POOLER → SUPABASE_SESSION_POOLER
//    → DATABASE_URL), with the :5432→:6543 port swap for Supavisor hosts.
//    A direct :5432 connection parks one of the project's scarce dedicated
//    server sessions per pool client.
//  • Tight budget — max 2 (this pool serves API-key provisioning and DDL,
//    rare + low-concurrency), 15s idle, bounded connect/statement timeouts
//    so a saturated database fails fast instead of hanging the request.
// Lazily constructed: import is side-effect-free and never throws.
// ---------------------------------------------------------------------------
const globalStore = globalThis as unknown as { __aapawzAdportalPgPool?: Pool };

function resolveAdportalDbUrl(): string {
  const candidates = [
    process.env.SUPABASE_DB_POOLER_URL,
    process.env.SUPABASE_TX_POOLER,
    process.env.SUPABASE_SESSION_POOLER,
    process.env.DATABASE_URL,
  ];
  for (const raw of candidates) {
    let url = (raw || "").trim();
    if (url.startsWith('"') && url.endsWith('"')) url = url.slice(1, -1);
    if (url.startsWith("postgres")) return url;
  }
  throw new Error("DATABASE_URL is not set");
}

// Only Supavisor pooler hosts have a transaction endpoint; a direct
// db.<ref>.supabase.co host passes through untouched (same rule as pg.ts).
function toTransactionPooler(cs: string): string {
  if (!cs.includes("pooler.supabase.com")) return cs;
  return cs.replace(/:5432(?=\/)/, ":6543");
}

function getPool(): Pool {
  if (globalStore.__aapawzAdportalPgPool) return globalStore.__aapawzAdportalPgPool;

  const dbUrl = toTransactionPooler(resolveAdportalDbUrl());

  // Manual parse — pg's URL parser mishandles the "!!" in the password
  const m = dbUrl.match(/^postgresql:\/\/([^:]+):([^@]+)@([^:]+):(\d+)\/([^?]+)/);
  if (!m) {
    throw new Error(`Could not parse DATABASE_URL: ${dbUrl.slice(0, 30)}...`);
  }
  const [, user, password, host, portStr, database] = m;

  const pool = new Pool({
    host,
    port: Number(portStr),
    user,
    password,
    database,
    ssl: { rejectUnauthorized: false },
    // Rare admin surface (API keys, provisioning DDL) — 2 clients is ample.
    max: 2,
    // Short idle on the transaction pooler: these sockets are cheap to
    // re-dial and the pool should release its share of the server budget
    // as soon as the admin burst ends.
    idleTimeoutMillis: 15_000,
    connectionTimeoutMillis: 5_000,
    query_timeout: 15_000,
  });
  pool.on("error", (err) => {
    console.error("[adportal-pg] pool error:", err.message);
  });

  globalStore.__aapawzAdportalPgPool = pool;
  return pool;
}

export const pgPool = {
  query: <T extends QueryResultRow>(text: string, params?: unknown[]) => getPool().query<T>(text, params),
  end: () => globalStore.__aapawzAdportalPgPool?.end(),
};
