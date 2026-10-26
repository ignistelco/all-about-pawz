'use client';

import React from 'react';

// ============================================================================
// Shared helpers for the LMS Authoring Tool (/admin/lms-authoring).
//
// Everything here rides the EXISTING pg-native admin routes
// (/api/admin/lms/* backed by lib/lms/admin-tables) — no new data layer.
// FAIL-SOFT CONTRACT: when the database doesn't answer, the routes return
// 500 and fetchList reports live:false with zero rows; surfaces render an
// honest "couldn't reach the database" state and never cached or invented
// content.
// ============================================================================

export type Row = Record<string, any>;

export function s(v: any): string {
  if (v === null || v === undefined || v === '') return '—';
  return String(v);
}

export function str(v: any): string {
  return v === null || v === undefined ? '' : String(v);
}

export function dDate(v: any): string {
  if (!v) return '—';
  const dt = new Date(v);
  return Number.isNaN(dt.getTime()) ? String(v) : dt.toLocaleDateString();
}

export function idShort(v: any): string {
  const t = str(v);
  return t.length > 13 ? `${t.slice(0, 8)}…` : t;
}

/** URL slug from a title — courses/modules/lessons carry slug NOT NULL. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

// --------------------------------------------------------------------- fetch

export interface ListResult {
  /** true only when the route returned a real row array (DB answered). */
  live: boolean;
  rows: Row[];
}

export async function fetchList(path: string): Promise<ListResult> {
  try {
    const res = await fetch(path);
    if (!res.ok) return { live: false, rows: [] };
    const d = await res.json().catch(() => null);
    if (d && Array.isArray(d.data) && !d._empty) return { live: true, rows: d.data as Row[] };
    return { live: false, rows: [] };
  } catch {
    return { live: false, rows: [] };
  }
}

export async function fetchRow(path: string, id: string): Promise<Row | null> {
  try {
    const res = await fetch(`${path}/${id}`);
    if (!res.ok) return null;
    const d = await res.json().catch(() => null);
    return (d?.data as Row) ?? null;
  } catch {
    return null;
  }
}

async function writeJson(
  path: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  body?: Record<string, unknown>,
): Promise<Row> {
  const res = await fetch(path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || `Save failed (${res.status}) — the database may be unreachable.`);
  }
  return (data?.data as Row) ?? {};
}

export function postRow(path: string, body: Record<string, unknown>): Promise<Row> {
  return writeJson(path, 'POST', body);
}

export function patchRow(path: string, id: string, body: Record<string, unknown>): Promise<Row> {
  return writeJson(`${path}/${id}`, 'PATCH', body);
}

export function deleteRow(path: string, id: string): Promise<Row> {
  return writeJson(`${path}/${id}`, 'DELETE');
}

// ------------------------------------------------------------------- ordering

export const bySortOrder = (a: Row, b: Row): number =>
  (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) ||
  String(a.title || '').localeCompare(String(b.title || ''));

/**
 * Move one item up/down inside its already sort_order-sorted sibling list
 * and PERSIST the new order: the whole sibling set is renumbered in steps
 * of 10 (10, 20, 30, …) and every row whose sort_order changes is written
 * through the table's [id] PATCH route (lmsTableUpdate → UPDATE …
 * RETURNING). Learner reads order by sort_order, so the persisted values
 * ARE the authored order. Throws on the first failed write; callers
 * reload either way, and a partial renumber still leaves unique,
 * correctly-ordered values for the rows that did write.
 */
export async function moveInOrder(
  basePath: string,
  sortedRows: Row[],
  index: number,
  dir: -1 | 1,
): Promise<void> {
  const j = index + dir;
  if (index < 0 || j < 0 || j >= sortedRows.length) return;
  const next = [...sortedRows];
  const tmp = next[index];
  next[index] = next[j];
  next[j] = tmp;
  for (let i = 0; i < next.length; i++) {
    const want = (i + 1) * 10;
    if ((Number(next[i].sort_order) || 0) !== want) {
      await patchRow(basePath, String(next[i].id), { sort_order: want });
    }
  }
}

/** Next free sort_order for a new sibling: max + 10 (steps of 10). */
export function nextSortOrder(siblings: Row[]): number {
  const max = siblings.reduce((m, r) => Math.max(m, Number(r.sort_order) || 0), 0);
  return max + 10;
}

// ------------------------------------------------------------------ UI pieces

export const inputCls =
  'w-full rounded-lg border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring';

export const btnCls =
  'rounded-lg bg-primary px-4 py-2 text-[13px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50';

export const btnGhostCls =
  'rounded-lg border border-border px-3 py-1.5 text-[12px] font-semibold text-foreground hover:bg-muted/60 disabled:opacity-50';

export const btnSmallCls =
  'rounded border border-border px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted/60 disabled:opacity-50';

export function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="mb-1 block text-xs font-medium text-muted-foreground">{children}</span>
  );
}

export function MoveButtons({
  onUp,
  onDown,
  upDisabled,
  downDisabled,
  busy,
}: {
  onUp: () => void;
  onDown: () => void;
  upDisabled: boolean;
  downDisabled: boolean;
  busy: boolean;
}) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      <button
        type="button"
        aria-label="Move up"
        title="Move up"
        disabled={upDisabled || busy}
        onClick={onUp}
        className={btnSmallCls}
      >
        ↑ Up
      </button>
      <button
        type="button"
        aria-label="Move down"
        title="Move down"
        disabled={downDisabled || busy}
        onClick={onDown}
        className={btnSmallCls}
      >
        ↓ Down
      </button>
    </span>
  );
}

export function PublishedBadge({ published }: { published: boolean }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide ${
        published
          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
          : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
      }`}
    >
      {published ? 'Published' : 'Draft'}
    </span>
  );
}

export type SaveState = { kind: 'idle' | 'saving' | 'done' | 'error'; message?: string };
export const IDLE: SaveState = { kind: 'idle' };

export function SaveStateNote({ state }: { state: SaveState }) {
  if (state.kind === 'done') {
    return <p className="text-[13px] text-emerald-600">{state.message || 'Saved.'}</p>;
  }
  if (state.kind === 'error') {
    return <p className="text-[13px] text-destructive">{state.message || 'Save failed — try again.'}</p>;
  }
  return null;
}
