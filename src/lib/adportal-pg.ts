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
 *
 * POOL DISCIPLINE (recovery fix, 2026-10-24): this pool used to be a
 * module-scoped singleton on whatever port the URL carried — in
 * practice the SESSION pooler (:5432), where every client holds a
 * real server session, duplicated per Turbopack chunk, max 5 each.
 * The portal estate could therefore pin the project's session cap
 * by itself (a named root cause of the October saturation). Now:
 * the pool lives on globalThis (one per process, like lib/pg), the
 * port is forced to the TRANSACTION pooler (:6543) on pooler hosts —
 * this module's work is plain single-statement reads/writes, which
 * is exactly what transaction mode supports — max is 2, and idle
 * clients release after 15s instead of lingering.
 */

const globalStore = globalThis as unknown as { __aapawzAdportalPgPool?: Pool };

function getPool(): Pool {
  if (globalStore.__aapawzAdportalPgPool) return globalStore.__aapawzAdportalPgPool;

  // Try several env var names — Next.js sometimes loads from a nested .env
  // that overrides the project root .env.local. Prefer the explicit Supabase
  // pooler URL if available, fall back to DATABASE_URL.
  let dbUrl =
    process.env.SUPABASE_DB_POOLER_URL ||
    process.env.DATABASE_URL;

  if (!dbUrl) {
    throw new Error("DATABASE_URL is not set");
  }
  // Strip surrounding quotes if present (Next.js usually does this, but
  // some env-loading paths don't)
  if (dbUrl.startsWith('"') && dbUrl.endsWith('"')) {
    dbUrl = dbUrl.slice(1, -1);
  }

  // If it's not a postgres URL (e.g. file:... from a stray .env), bail out
  // with a clear message.
  if (!dbUrl.startsWith("postgres")) {
    throw new Error(
      `DATABASE_URL is not a postgres URL: ${dbUrl.slice(0, 50)}. ` +
      `Set SUPABASE_DB_POOLER_URL in .env.local to override.`,
    );
  }

  // Manual parse — pg's URL parser mishandles the "!!" in the password
  const m = dbUrl.match(/^postgresql:\/\/([^:]+):([^@]+)@([^:]+):(\d+)\/([^?]+)/);
  if (!m) {
    throw new Error(`Could not parse DATABASE_URL: ${dbUrl.slice(0, 30)}...`);
  }
  const [, user, password, host, portStr, database] = m;

  // Transaction pooler on pooler hosts (see the discipline note at
  // the top): a :5432 session-pooler port becomes :6543; a direct
  // db.<ref> host is left alone, mirroring lib/pg's transform.
  const port = host.includes("pooler.supabase.com") && Number(portStr) === 5432 ? 6543 : Number(portStr);

  const pool = new Pool({
    host,
    port,
    user,
    password,
    database,
    ssl: { rejectUnauthorized: false },
    max: 2,
    idleTimeoutMillis: 15_000,
  });
  globalStore.__aapawzAdportalPgPool = pool;

  return pool;
}

export const pgPool = {
  query: <T extends QueryResultRow>(text: string, params?: unknown[]) => getPool().query<T>(text, params),
  end: () => globalStore.__aapawzAdportalPgPool?.end(),
};
