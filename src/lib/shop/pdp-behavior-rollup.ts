// ---------------------------------------------------------------------------
// pdp-behavior-rollup — precomputed shopper-behaviour scores for the PDP.
//
// ROOT CAUSE 1b: the PDP's behaviorScores ran an uncached 60-day scan
// over analytics_events (jsonb array expansion + a session self-join)
// inside EVERY cold PDP render. The PDP now reads this rollup table
// instead — one small indexed read — and never touches the raw scan.
//
// PATTERN (copied from the seller-kpi rollup): a table the readers
// serve from, plus a refresh job that rebuilds it from the raw log.
// The refresh runs through /api/cron/pdp-behavior-rollup (CRON_SECRET
// gate, same as /api/cron/seller-kpi-rollup); scheduling in vercel.json
// is deliberately NOT added here — cron registration belongs to the
// crons slice. Until the first refresh runs, the table is empty and
// the PDP degrades exactly as it did with no traffic: rails keep
// their original order (see readBehaviorScores).
//
// REFRESH SAFETY: the raw scan runs once per refresh into a STAGING
// table, never into the live table. The swap (TRUNCATE live +
// INSERT...SELECT from staging) runs in ONE transaction, so readers
// see the old scores whole until the commit, then the new scores
// whole — a partial or failed fill is never served. A session
// advisory lock serializes concurrent refreshes (second caller gets
// a busy verdict, not a second scan).
// ---------------------------------------------------------------------------

import type { PoolClient } from "pg"

export const BEHAVIOR_ROLLUP_TABLE = "public.pdp_behavior_scores"
const STAGING_TABLE = "public.pdp_behavior_scores_staging"
const ROLLUP_LOCK_KEY = 20261183

const DDL = `
CREATE TABLE IF NOT EXISTS ${BEHAVIOR_ROLLUP_TABLE} (
  kind text NOT NULL,
  item text NOT NULL,
  peer text NOT NULL DEFAULT '',
  score numeric NOT NULL,
  computed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, item, peer)
);
CREATE INDEX IF NOT EXISTS pdp_behavior_scores_item_idx
  ON ${BEHAVIOR_ROLLUP_TABLE} (item, kind);
ALTER TABLE ${BEHAVIOR_ROLLUP_TABLE} ENABLE ROW LEVEL SECURITY;
`

/** The PDP's old raw-scan query, verbatim in shape, as a rollup fill:
 *  item-level rows carry peer = '' (trending = 14-day views+adds,
 *  best = 60-day weighted purchases/adds); pair rows carry the
 *  co-viewed / co-bought peer, capped at the top 50 peers per item
 *  (the PDP renders at most 6 per rail from a ≤60-item pool). */
const FILL_SQL = `
WITH ev AS (
  SELECT e.event_name, e.session_id, e.created_at, it->>'item_id' AS item
  FROM analytics_events e, jsonb_array_elements(CASE WHEN jsonb_typeof(e.event_data->'items') = 'array' THEN e.event_data->'items' ELSE '[]'::jsonb END) it
  WHERE e.created_at > now() - interval '60 days'
    AND e.event_name IN ('view_item','add_to_cart','purchase') AND it->>'item_id' IS NOT NULL
),
item_scores AS (
  SELECT 'trending' AS kind, item, '' AS peer, count(*)::numeric AS score FROM ev
    WHERE event_name IN ('view_item','add_to_cart') AND created_at > now() - interval '14 days' GROUP BY item
  UNION ALL
  SELECT 'best', item, '', sum(CASE event_name WHEN 'purchase' THEN 5 WHEN 'add_to_cart' THEN 2 ELSE 0 END)::numeric FROM ev GROUP BY item
),
pair_scores AS (
  SELECT 'coViewed' AS kind, a.item AS item, b.item AS peer, count(DISTINCT b.session_id)::numeric AS score FROM ev a JOIN ev b ON a.session_id = b.session_id AND a.session_id <> ''
    WHERE a.item <> b.item AND a.event_name = 'view_item' AND b.event_name = 'view_item' GROUP BY a.item, b.item
  UNION ALL
  SELECT 'coBought', a.item, b.item, count(DISTINCT b.session_id)::numeric FROM ev a JOIN ev b ON a.session_id = b.session_id AND a.session_id <> ''
    WHERE a.item <> b.item AND a.event_name IN ('add_to_cart','purchase') AND b.event_name IN ('add_to_cart','purchase') GROUP BY a.item, b.item
),
ranked_pairs AS (
  SELECT kind, item, peer, score, ROW_NUMBER() OVER (PARTITION BY kind, item ORDER BY score DESC) AS rn FROM pair_scores
),
fresh AS (
  SELECT kind, item, peer, score FROM item_scores
  UNION ALL
  SELECT kind, item, peer, score FROM ranked_pairs WHERE rn <= 50
),
ins AS (
  INSERT INTO ${STAGING_TABLE} (kind, item, peer, score, computed_at)
  SELECT kind, item, peer, score, now() FROM fresh
  RETURNING 1
)
SELECT (SELECT count(*)::int FROM ins) AS inserted, (SELECT count(*)::int FROM fresh) AS expected
`

export type BehaviorRollupOutcome = {
  status: "refreshed" | "busy" | "failed"
  inserted?: number
  expected?: number
  error?: string
}

/** Rebuild the rollup from the raw log. Uses the caller's dedicated
 *  client (long statement timeout): this analytical scan must never
 *  run on the shared 8s render pool. */
export async function refreshPdpBehaviorScores(client: PoolClient): Promise<BehaviorRollupOutcome> {
  try {
    const lock = await client.query(`SELECT pg_try_advisory_lock($1) AS got`, [ROLLUP_LOCK_KEY])
    if (!lock.rows[0]?.got) return { status: "busy" }
    try {
      await client.query(DDL)
      await client.query(`DROP TABLE IF EXISTS ${STAGING_TABLE}`)
      await client.query(
        `CREATE TABLE ${STAGING_TABLE} (kind text NOT NULL, item text NOT NULL, peer text NOT NULL DEFAULT '', score numeric NOT NULL, computed_at timestamptz NOT NULL DEFAULT now())`,
      )
      const res = await client.query(FILL_SQL)
      const inserted = Number(res.rows[0]?.inserted ?? -1)
      const expected = Number(res.rows[0]?.expected ?? -1)
      if (inserted < 0 || inserted !== expected) {
        await client.query(`DROP TABLE IF EXISTS ${STAGING_TABLE}`)
        return { status: "failed", inserted, expected, error: "staging count mismatch — live table untouched" }
      }
      // Atomic swap: readers see old scores whole until this commits.
      await client.query("BEGIN")
      try {
        await client.query(`TRUNCATE TABLE ${BEHAVIOR_ROLLUP_TABLE}`)
        await client.query(`INSERT INTO ${BEHAVIOR_ROLLUP_TABLE} (kind, item, peer, score, computed_at) SELECT kind, item, peer, score, computed_at FROM ${STAGING_TABLE}`)
        await client.query("COMMIT")
      } catch (e) {
        await client.query("ROLLBACK").catch(() => null)
        throw e
      }
      await client.query(`DROP TABLE IF EXISTS ${STAGING_TABLE}`)
      return { status: "refreshed", inserted, expected }
    } finally {
      await client.query(`SELECT pg_advisory_unlock($1)`, [ROLLUP_LOCK_KEY]).catch(() => null)
    }
  } catch (e) {
    return { status: "failed", error: e instanceof Error ? e.message.slice(0, 500) : "rollup refresh failed" }
  }
}

export type BehaviorScores = {
  trending: Map<string, number>
  best: Map<string, number>
  coViewed: Map<string, number>
  coBought: Map<string, number>
}

export function emptyBehaviorScores(): BehaviorScores {
  return { trending: new Map(), best: new Map(), coViewed: new Map(), coBought: new Map() }
}

/** PDP read path: one indexed rollup read. Item-level rows (peer '')
 *  carry trending/best for every item; pair rows are scoped to this
 *  product. A missing/empty table (or any read failure — pgQuery
 *  never throws) yields empty maps, i.e. rails in original order:
 *  the exact pre-rollup no-traffic behaviour. The raw 60-day scan
 *  is NEVER run from the PDP again. */
export async function readBehaviorScores(
  pgQuery: <T>(text: string, params?: unknown[]) => Promise<T[]>,
  selfId: string,
): Promise<BehaviorScores> {
  const out = emptyBehaviorScores()
  const rows = await pgQuery<{ kind: string; item: string; peer: string; score: string }>(
    `SELECT kind, item, peer, score FROM ${BEHAVIOR_ROLLUP_TABLE}
      WHERE (peer = '' AND kind IN ('trending', 'best'))
         OR (item = $1 AND kind IN ('coViewed', 'coBought'))`,
    [selfId],
  )
  for (const r of rows) {
    const n = Number(r.score)
    if (!(n > 0)) continue
    if (r.kind === "trending" || r.kind === "best") out[r.kind].set(r.item, n)
    else if (r.kind === "coViewed" || r.kind === "coBought") out[r.kind].set(r.peer, n)
  }
  return out
}
