import type { Client } from "pg";
import { levelAtLeast, type EmployeeModuleGate } from "@/lib/employee/module-gate";

// ============================================================================
// Employee Support surface — shared helpers for the scoped Support work
// surface inside the employee portal (Sunny, 2026-10-14: "same for
// customer service. Support. That's where they live."). The support WORK
// surface lives here for assigned staff, franchise-scoped; the admin desk
// (/admin/messages + /api/admin/support/*) remains the oversight face
// over the SAME tickets. Response shapes mirror the desk's queue/detail
// routes so the two faces read identically; the gate is the employee side
// of the same grant store (src/lib/employee/module-gate.ts) on the
// 'support' module — the desk's own module code, whose registry carries
// the thirteen support.* permission codes (§20 §5).
//
// FRANCHISE SCOPE: the caller's tenant is a WHERE predicate in every
// statement. There is no cross-tenant view on this surface — not even
// for the master tenant; cross-tenant oversight is the admin desk's.
//
// §18 REGULATED GATES: the platform's own enforcement predicate is
// public.platform_has_permission(tenant, code): it resolves the code
// through platform_permission_registry to its module ('support' for
// every support.* code) and is true when the person holds that module
// at WRITE or FULL (platform admins aside). The §6 detail stores
// (dmca_details → support.dmca; privacy_request_details,
// chargeback_details, support_case_details → support.privacy) are gated
// on it in RLS (migration 20261044). The app connection does not run
// under auth.uid(), so this surface applies the identical predicate in
// the application layer: regulated detail renders only when the
// caller's effective 'support' level is write/full (an 'owner' staff
// record resolves to full in the gate, exactly as requireModuleApi and
// platform_has_permission treat owners/admins).
//
// VISIBILITY (§20 §2 + §18): a ticket's stored visibility_level is
// honored here — 'restricted' tickets are visible to their assignee,
// their restricted team's members, and confidential-path holders
// (support.confidential resolves to the same write/full predicate);
// 'confidential' tickets only to confidential-path holders. Anything
// else in the queue simply is not this person's work.
//
// INTERNAL NOTES (§20 §3, the tree's letter): internal notes are EVENTS
// (support_ticket_events, type 'internal_note', the note body in the
// event detail) — they never live in crm_messages, so no requester read
// path can surface them. Staff-written notes from the admin desk's
// older dual-write (flagged crm_messages rows) still render in the
// staff thread via listTicketMessages(includeInternal).
// ============================================================================

export const SUPPORT_MODULE_CODE = "support";

/** The §18 permission code a ticket's regulated detail store answers to,
 * or null when the ticket's category carries no §6 detail store. */
export function regulatedPermissionFor(category: string): string | null {
  switch (category) {
    case "dmca":
      return "support.dmca";
    case "privacy_request":
    case "chargeback":
    case "legal":
    case "law_enforcement":
    case "trust_safety":
      return "support.privacy";
    default:
      return null;
  }
}

/** platform_has_permission's app-layer mirror for one gate result. */
export function holdsGatePermission(gate: EmployeeModuleGate): boolean {
  return levelAtLeast(gate.level, "write");
}

/** support_tickets columns beyond the spine's TICKET_COLS — the engine
 * fields the desk's queue/detail responses carry (stamped SLA clocks,
 * visibility, team). Selected verbatim so both faces read identically. */
export const SUPPORT_ENGINE_COLS = `
  visibility_level, assigned_team_id::text AS assigned_team_id,
  sla_policy_id::text AS sla_policy_id,
  first_response_due_at::text AS first_response_due_at,
  next_reply_due_at::text AS next_reply_due_at,
  resolution_due_at::text AS resolution_due_at,
  first_response_breached_at::text AS first_response_breached_at,
  resolution_breached_at::text AS resolution_breached_at,
  last_requester_reply_at::text AS last_requester_reply_at,
  pending_reason, on_hold, tags, source_channel`;

/** Merge the engine fields onto a spine-mapped ticket (desk shape). */
export function withEngineFields(ticket: any, raw: any) {
  return {
    ...ticket,
    visibilityLevel: raw?.visibility_level ?? "standard",
    assignedTeamId: raw?.assigned_team_id ?? null,
    teamName: raw?.team_name ?? null,
    slaPolicyId: raw?.sla_policy_id ?? null,
    firstResponseDueAt: raw?.first_response_due_at ?? null,
    nextReplyDueAt: raw?.next_reply_due_at ?? null,
    resolutionDueAt: raw?.resolution_due_at ?? null,
    firstResponseBreachedAt: raw?.first_response_breached_at ?? null,
    resolutionBreachedAt: raw?.resolution_breached_at ?? null,
  };
}

/**
 * The §18 visibility predicate as a SQL fragment over alias `t`
 * (support_tickets) for the caller. Params are appended to `params`:
 * the caller's staff id and a boolean for the confidential path.
 * 'standard' (or NULL) is everyone's work; 'restricted' adds the
 * assignee and the restricted team's members; 'confidential' is the
 * confidential path only.
 */
export function visibilitySql(t: string, params: unknown[], gate: EmployeeModuleGate): string {
  params.push(gate.staffId, holdsGatePermission(gate));
  const staffParam = `$${params.length - 1}`;
  const confParam = `$${params.length}`;
  return `(
    COALESCE(${t}.visibility_level, 'standard') = 'standard'
    OR ${confParam}::boolean
    OR (COALESCE(${t}.visibility_level, 'standard') = 'restricted'
        AND (${t}.assigned_staff_id = ${staffParam}::uuid
             OR EXISTS (SELECT 1 FROM public.support_team_members stm
                         WHERE stm.team_id = ${t}.restricted_team_id
                           AND stm.staff_id = ${staffParam}::uuid
                           AND stm.tenant_id = ${t}.tenant_id)))
  )`;
}

/** The caller's staff display name + email, for event attribution. */
export async function staffIdentity(
  client: Client,
  tenant: string,
  staffId: string,
): Promise<{ name: string | null; email: string | null }> {
  const r = await client.query(
    `SELECT display_name, email FROM public.crm_staff
      WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
    [tenant, staffId],
  );
  return { name: r.rows[0]?.display_name ?? null, email: r.rows[0]?.email ?? null };
}

/** Active staff of the tenant — the assign picker's vocabulary (the
 * desk's own assignees shape). */
export async function listAssignees(client: Client, tenant: string) {
  const r = await client.query(
    `SELECT id::text AS id, display_name, role FROM public.crm_staff
      WHERE tenant_id = $1 AND is_active ORDER BY display_name ASC`,
    [tenant],
  );
  return r.rows;
}

// ── Composer: macros / canned replies / templates (§20 §10) ──────────
// The desk composer's shelf, re-gated. Config rows are inheritable:
// scope 'master' rows are platform defaults; scope 'tenant' rows belong
// to one tenant and shadow a master row (templates: same code; canned
// replies and macros: listed alongside, tenant first). Locked master
// rows can never be shadowed (the §0 rule the templates resolver keeps).

export interface EffectiveConfig {
  macros: any[];
  cannedReplies: any[];
  templates: any[];
}

export async function loadComposerShelf(client: Client, tenant: string): Promise<EffectiveConfig> {
  const visible = `(scope = 'master' OR (scope = 'tenant' AND tenant_id = $1))`;
  const macros = await client.query(
    `SELECT id::text AS id, name, description, scope, locked_by_master
       FROM public.support_macros
      WHERE is_active AND ${visible}
      ORDER BY (scope = 'tenant') DESC, name ASC`,
    [tenant],
  );
  const canned = await client.query(
    `SELECT id::text AS id, title, category_code, locale, scope, locked_by_master
       FROM public.support_canned_replies
      WHERE is_active AND ${visible}
      ORDER BY (scope = 'tenant') DESC, title ASC`,
    [tenant],
  );
  const templateRows = await client.query(
    `SELECT id::text AS id, code, name, channel, locale, scope, locked, locked_by_master
       FROM public.support_templates
      WHERE is_active AND ${visible}
      ORDER BY (scope = 'tenant') DESC, code ASC, locale ASC`,
    [tenant],
  );
  // One picker entry per template code — the row resolution reaches for
  // first (tenant scope before master, first locale in the chain).
  const byCode = new Map<string, any>();
  for (const row of templateRows.rows) if (!byCode.has(row.code)) byCode.set(row.code, row);
  return {
    macros: macros.rows.map((m: any) => ({
      id: m.id, name: m.name, description: m.description ?? null,
      scope: m.scope, lockedByMaster: m.locked_by_master,
    })),
    cannedReplies: canned.rows.map((r: any) => ({
      id: r.id, title: r.title, categoryCode: r.category_code ?? null,
      locale: r.locale, scope: r.scope, lockedByMaster: r.locked_by_master,
    })),
    templates: [...byCode.values()].map((t: any) => ({
      code: t.code, name: t.name, channel: t.channel, locale: t.locale,
      scope: t.scope, locked: t.locked,
    })),
  };
}

/** The render context the desk's templates engine builds for a ticket —
 * the same token paths ({{ticket.ref}}, {{requester.name}}, …). */
export function buildRenderContext(ticket: any): Record<string, unknown> {
  return {
    ticket: {
      id: ticket.id,
      ref: ticket.ticketRef,
      subject: ticket.subject,
      category: ticket.category,
      priority: ticket.priority,
      status: ticket.status,
      created_at: ticket.createdAt ?? null,
    },
    requester: {
      name: ticket.requesterName ?? null,
      email: ticket.requesterEmail ?? null,
      type: ticket.requesterType,
    },
  };
}

/** {{dotted.path}} substitution — the templates engine's semantics:
 * unresolved tokens render empty and are reported in `missing`. */
export function renderTemplateString(
  body: string,
  ctx: Record<string, unknown>,
): { text: string; missing: string[] } {
  const missing: string[] = [];
  const text = body.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, path: string) => {
    let cur: unknown = ctx;
    for (const part of path.split(".")) {
      if (cur == null || typeof cur !== "object") { cur = undefined; break; }
      cur = (cur as Record<string, unknown>)[part];
    }
    if (cur === undefined || cur === null) { missing.push(path); return ""; }
    return String(cur);
  });
  return { text, missing };
}

function localeChain(locale: string): string[] {
  const chain = [locale];
  const lang = locale.split("-")[0];
  if (lang && lang !== locale) chain.push(lang);
  if (!chain.includes("en-US")) chain.push("en-US");
  return chain;
}

/** Resolve a template by code for the tenant: tenant rows shadow master
 * rows of the same code unless the master row is locked; locale falls
 * back along the chain. Mirrors the templates engine's resolution. */
export async function resolveTemplate(
  client: Client,
  tenant: string,
  code: string,
  locale: string,
): Promise<any | null> {
  const r = await client.query(
    `SELECT id::text AS id, code, name, channel, subject, body, locale, scope, locked
       FROM public.support_templates
      WHERE code = $2 AND is_active
        AND (scope = 'master' OR (scope = 'tenant' AND tenant_id = $1))
      ORDER BY (scope = 'tenant') DESC, locale ASC`,
    [tenant, code],
  );
  if (!r.rows.length) return null;
  const chain = localeChain(locale || "en-US");
  const tenantRows = r.rows.filter((x: any) => x.scope === "tenant");
  const masterRows = r.rows.filter((x: any) => x.scope === "master");
  const lockedMaster = masterRows.find((x: any) => x.locked);
  const pools = lockedMaster ? [masterRows] : [tenantRows, masterRows];
  for (const pool of pools) {
    if (!pool.length) continue;
    for (const loc of chain) {
      const hit = pool.find((x: any) => x.locale === loc);
      if (hit) return hit;
    }
    return pool[0];
  }
  return null;
}

/** The acting staff member's signature: their own default first, then a
 * team default, then their latest — the templates engine's order. */
export async function resolveSignature(
  client: Client,
  tenant: string,
  staffId: string,
): Promise<string | null> {
  const r = await client.query(
    `SELECT body FROM public.support_signatures
      WHERE tenant_id = $1
        AND (staff_id = $2::uuid OR (staff_id IS NULL AND team_id IS NOT NULL))
      ORDER BY (staff_id = $2::uuid) DESC, is_default DESC, created_at DESC
      LIMIT 1`,
    [tenant, staffId],
  );
  return r.rows[0]?.body ?? null;
}
