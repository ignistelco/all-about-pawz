// Server-side raw pg client for querying the live Supabase database.
// PostgREST (supabase-js) only exposes the public schema by default; the
// enterprise schema lives in multiple schemas (lms, crm, commerce, etc.).
// Raw pg bypasses PostgREST and can query any schema.
//
// POOL-BASED (was single-client). The previous implementation held ONE long-
// lived Client and shared it across every request. Under concurrent admin
// action bursts (e.g. /api/admin/*/actions), queries serialized on the
// single socket and timed out at 15s. Using pg.Pool gives us up to 10
// concurrent connections, auto-checked-out per query and released on
// completion. Each pgQuery/pgExec call acquires its own connection, so
// 12 parallel action handlers no longer block one another.

import { Pool, PoolClient } from "pg";

// ---------------------------------------------------------------------------
// SERVERLESS CONNECTION BUDGET (root-cause fix for EMAXCONNSESSION).
// The SESSION pooler (:5432) gives every client a DEDICATED server session
// and caps concurrent clients at pool_size: 15 per project. Production is
// serverless (Vercel): each warm lambda instance parks its pool connections
// with keepAlive + a 5-min idle timeout, so a handful of instances
// permanently consume all 15 slots — the project answers every new dial with
// (EMAXCONNSESSION), production pages 500 ("Application error: a server-side
// exception"), and local dev + scripts starve.
// The TRANSACTION pooler (:6543 — same pooler host, same credentials)
// multiplexes each query over a shared server pool: clients do not own
// sessions, so many concurrent workers coexist under the same server budget.
// This app's pg usage is plain single-statement reads/writes (no SET, no
// LISTEN, no advisory locks, no temp tables, no named prepared statements),
// which is exactly the surface transaction mode supports.
// SUPABASE_TX_POOLER overrides; session URIs are auto-upgraded by port swap.
// ---------------------------------------------------------------------------
const rawConnectionString =
  process.env.SUPABASE_TX_POOLER ||
  process.env.SUPABASE_SESSION_POOLER ||
  process.env.SUPABASE_DIRECT_CONNECTION ||
  "";

export function toTransactionPooler(cs: string): string {
  // Only Supavisor pooler hosts have a transaction endpoint; a DIRECT
  // (db.<ref>.supabase.co) connection must be passed through untouched.
  if (!cs.includes("pooler.supabase.com")) return cs;
  return cs.replace(/:5432(?=\/)/, ":6543");
}

const connectionString = toTransactionPooler(rawConnectionString);

/** Resolved pooler URI for consumers that need a one-off client (notifications). */
export const pgConnectionString = connectionString;

if (!connectionString && process.env.NODE_ENV !== "production") {
  console.error(
    "[pg] Missing SUPABASE_SESSION_POOLER env var — DB queries will return empty results.",
  );
}
// ---------------------------------------------------------------------------
// POOL SHAPE — still a process-wide singleton on globalThis (Turbopack-safe)
// with modest headroom. On the transaction pooler, client connections are
// cheap (they don't own server sessions), so POOL_MAX sizes local concurrency
// rather than a shared project budget.
// ---------------------------------------------------------------------------
const POOL_MAX = 5;

// globalThis survives Turbopack chunk duplication; a plain module-level
// `let` does not (each chunk gets its own copy of the module state).
const globalStore = globalThis as unknown as { __aapawzPgPool?: Pool };

function getPool(): Pool {
  if (globalStore.__aapawzPgPool) return globalStore.__aapawzPgPool;
  const pool = new Pool({
    connectionString,
    max: POOL_MAX,
    // KEEP-ALIVE BUDGET — the pool used to close idle connections after 30s,
    // so every request after a lull paid a full TLS handshake to the remote
    // Supabase region (~400-800ms) before the first byte of the query. That
    // handshake was the dominant "site is slow to render" cost on warm-browse
    // paths. Connections now stay parked for 5 min with TCP keepalives, so a
    // customer clicking through categories reuses a HOT socket instead of
    // re-handshaking per request.
    idleTimeoutMillis: 300_000,
    keepAlive: true,
    connectionTimeoutMillis: 5_000, // wait up to 5s for a free conn
    // Statement-level timeout — a single bad query can't lock the pool.
    // 8s ceiling (was 15s): one statement must fit well inside the <10s
    // page budget, and runWithRetry does NOT re-run a statement that
    // timed out (its cost is the query, not the connection), so a slow
    // statement surfaces once instead of stalling a render for 15s ×
    // retries. Genuinely long analytical work does not belong on this
    // shared render pool.
    query_timeout: 8_000,
    // Supabase pooler requires SSL.
    ssl: connectionString.includes("supabase.com") ? { rejectUnauthorized: false } : undefined,
  });
  // Pool errors can surface as 'idle client timeout' / 'connection ended'
  // events — log them so we see flakiness in dev.
  pool.on("error", (err) => {
    console.error("[pg] pool error:", err.message);
  });
  globalStore.__aapawzPgPool = pool;
  return pool;
}

// Backwards-compat: returns a checked-out client for callers that still
// want a Client reference (e.g. withPg-style transaction blocks). Caller
// is responsible for releasing.
export async function getPg(): Promise<PoolClient> {
  return getPool().connect();
}

/**
 * getPg() with connect retries. A single pool connect can hit a transient
 * SSL/pooler failure ("error establishing an SSL connection") even while
 * the pool itself is healthy — pgQuery's runWithRetry covers one-off
 * queries, but callers that check out a client for a multi-statement
 * transaction (e.g. the payroll-run engine) need the same resilience at
 * acquisition time. Additive: existing getPg() behavior is unchanged.
 */
export async function getPgWithRetry(attempts = 4): Promise<PoolClient> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await getPool().connect();
    } catch (e) {
      lastErr = e;
      if (attempt < attempts - 1) {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1) ** 2));
      }
    }
  }
  throw lastErr;
}

// Run a parameterized query and return rows; never throws (logs + returns []).
const TRANSIENT = /too many clients|connection|terminated|timeout|ECONNRESET|ECONNREFUSED|EAI_AGAIN|remaining connection slots|08006|08001|08003|08004|08007/i;
// A statement timeout (server-side SQLSTATE 57014, or the driver's own
// query_timeout firing) means the QUERY is expensive — retrying re-pays
// the full cost and doubles the stall. It is never retried.
const STATEMENT_TIMEOUT = /statement timeout|query read timeout/i;

// ---------------------------------------------------------------------------
// CIRCUIT BREAKER — outage fast-fail (root-cause fix for "DB episode = every
// page stalls 10s before degrading"). During a database episode, each read
// used to pay the FULL connection-attempt budget (5s connect × 2 attempts)
// before its caller's last-good/fallback path could engage — a saturated
// pooler turned every pageview into a multi-second stall even when this
// process already held a perfectly good last value. The breaker trips after
// BREAKER_THRESHOLD consecutive connection-class failures and, for a
// cooldown window, throws CircuitOpenError IMMEDIATELY — callers land in
// their degrade paths in microseconds instead of seconds. Statement
// timeouts and SQL errors (the query's own fault) never trip it; a
// successful probe (half-open) closes it again.
// ---------------------------------------------------------------------------
const BREAKER_THRESHOLD = 3;
const BREAKER_COOLDOWN_MS = 30_000;

export class CircuitOpenError extends Error {
  constructor() {
    super("[pg] circuit open — database connection failures in progress");
    this.name = "CircuitOpenError";
  }
}

type BreakerState = { fails: number; openedAt: number | null };
const breakerStore = globalThis as unknown as { __aapawzPgBreaker?: BreakerState };
function breaker(): BreakerState {
  if (!breakerStore.__aapawzPgBreaker) breakerStore.__aapawzPgBreaker = { fails: 0, openedAt: null };
  return breakerStore.__aapawzPgBreaker;
}
function recordFailure(msg: string) {
  if (STATEMENT_TIMEOUT.test(msg) || !TRANSIENT.test(msg)) return;
  const b = breaker();
  b.fails += 1;
  if (b.fails >= BREAKER_THRESHOLD && b.openedAt === null) {
    b.openedAt = Date.now();
    console.error(
      `[pg] circuit OPEN for ${BREAKER_COOLDOWN_MS / 1000}s after ${b.fails} consecutive connection failures — degrade paths will fast-fail`,
    );
  }
}
function recordSuccess() {
  const b = breaker();
  if (b.openedAt !== null || b.fails > 0) {
    // Closed again: a probe (or ordinary traffic) got through.
    b.fails = 0;
    b.openedAt = null;
  }
}
function breakerOpen(): boolean {
  const b = breaker();
  if (b.openedAt === null) return false;
  if (Date.now() - b.openedAt >= BREAKER_COOLDOWN_MS) {
    // HALF-OPEN: let one real attempt through. If it fails, recordFailure
    // re-opens on the next threshold hit; if it succeeds, recordSuccess
    // resets. (fails = THRESHOLD-1 so a single failure re-trips instantly.)
    b.openedAt = null;
    b.fails = BREAKER_THRESHOLD - 1;
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// LAST-KNOWN-GOOD READ SNAPSHOTS — bounded per-query cache of the most
// recent successful rows, keyed by (sql + params). pgQueryResilient serves
// these when the live read fails (including breaker-open fast-fail), so a
// read that has EVER succeeded keeps rendering for maxStaleMs during a
// full outage. Bounded to LKG_MAX_ENTRIES with insertion-order eviction;
// snapshots are refreshed (re-dated) on every success.
// ---------------------------------------------------------------------------
const LKG_MAX_ENTRIES = 200;
type LkgEntry = { rows: unknown[]; at: number };
const lkgStore = globalThis as unknown as {
  __aapawzPgLkg?: Map<string, LkgEntry>;
};
function lkg(): Map<string, LkgEntry> {
  if (!lkgStore.__aapawzPgLkg) lkgStore.__aapawzPgLkg = new Map();
  return lkgStore.__aapawzPgLkg;
}
function lkgKey(text: string, params: unknown[]): string {
  let tail = "";
  try {
    tail = params.map((p) => JSON.stringify(p) ?? "null").join("¦");
  } catch {
    tail = `#${params.length}`;
  }
  if (tail.length > 512) tail = tail.slice(0, 512);
  return `${text}|${tail}`;
}
function recordLkg(key: string, rows: unknown[]) {
  const m = lkg();
  // Re-insert to refresh recency order, then evict the oldest over budget.
  m.delete(key);
  m.set(key, { rows, at: Date.now() });
  if (m.size > LKG_MAX_ENTRIES) {
    const oldest = m.keys().next().value;
    if (oldest !== undefined) m.delete(oldest);
  }
}

async function runWithRetry<T>(text: string, params: unknown[]): Promise<T[]> {
  // Fast-fail while the breaker is open: callers with last-good data serve
  // it at once; the error below is NEVER fed back into the breaker's own
  // counters (that would keep it open forever).
  if (breakerOpen()) throw new CircuitOpenError();
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const client = await getPool().connect();
      try {
        const { rows } = await client.query(text, params);
        recordSuccess();
        return rows as T[];
      } finally {
        client.release();
      }
    } catch (e) {
      lastErr = e;
      const msg = e instanceof Error ? e.message : String(e);
      if ((e as { code?: string })?.code === "57014" || STATEMENT_TIMEOUT.test(msg)) break;
      if (!TRANSIENT.test(msg)) break;
      recordFailure(msg);
      if (attempt < 1) {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1) ** 2));
      }
    }
  }
  throw lastErr;
}

/**
 * Resilient READ: strict semantics with a last-known-good parachute.
 * Success → rows are returned AND snapshotted. Failure (any transient
 * error, statement timeout, or breaker-open fast-fail) → the most recent
 * successful snapshot for THIS (sql, params) is served while it is younger
 * than maxStaleMs; with no usable snapshot, the error propagates so
 * callers keep their existing "never cache a failure" verdicts.
 *
 * Wire read-path queries that render public surfaces through this —
 * SEO rows, feature flags, taxonomy — never writes (writes must fail
 * loudly; strict/pgExec semantics are unchanged).
 */
export async function pgQueryResilient<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
  opts: { maxStaleMs?: number } = {},
): Promise<T[]> {
  // Same config guard as pgQuery/pgQueryStrict: without a connection
  // string, the pool would dial localhost and surface a noisy
  // AggregateError per attempt — throw the clear config error instead.
  if (!connectionString) throw new Error("[pg] no connection string configured");
  const maxStaleMs = opts.maxStaleMs ?? 15 * 60_000;
  const key = lkgKey(text, params);
  try {
    const rows = await runWithRetry<T>(text, params);
    recordLkg(key, rows);
    return rows;
  } catch (e) {
    const snap = lkg().get(key);
    if (snap && Date.now() - snap.at <= maxStaleMs) {
      console.error(
        "[pg] resilient read serving last-good snapshot after:",
        e instanceof Error ? e.message : String(e),
      );
      return snap.rows as T[];
    }
    throw e;
  }
}

// Never throws: failures are logged and surface as []. Use pgQueryStrict where
// an empty result would be wrong to cache (ISR pages, static params).
export async function pgQuery<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  if (!connectionString) return [];
  try {
    return await runWithRetry<T>(text, params);
  } catch (e) {
    console.error("[pg] query failed:", e instanceof Error ? e.message : String(e));
    return [];
  }
}

// Same as pgQuery but throws after retries, so Next keeps the last good ISR
// page instead of caching an empty one.
export async function pgQueryStrict<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  if (!connectionString) throw new Error("[pg] no connection string configured");
  return runWithRetry<T>(text, params);
}

// Run a parameterized write (INSERT/UPDATE/DELETE); returns rows affected; never throws.
export async function pgExec(
  text: string,
  params: unknown[] = [],
): Promise<number> {
  if (!connectionString) return 0;
  // Same guard as pgQuery: connect() failures must not escape as rejections.
  try {
    const client = await getPool().connect();
    try {
      const { rowCount } = await client.query(text, params);
      return rowCount ?? 0;
    } finally {
      client.release();
    }
  } catch (e) {
    console.error("[pg] exec failed:", e instanceof Error ? e.message : String(e));
    return 0;
  }
}
