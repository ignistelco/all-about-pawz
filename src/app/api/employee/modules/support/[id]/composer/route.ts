import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import {
  levelAtLeast,
  resolveEmployeeModule,
} from "@/lib/employee/module-gate";
import {
  getTicketById, logTicketEvent,
} from "@/lib/support/tickets";
import {
  SUPPORT_MODULE_CODE,
  buildRenderContext,
  loadComposerShelf,
  renderTemplateString,
  resolveSignature,
  resolveTemplate,
  staffIdentity,
  visibilitySql,
} from "@/lib/employee/support";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// /api/employee/modules/support/[id]/composer — the composer shelf for
// the employee Support surface. The governing rule is the platform's
// own, stated in the desk's engine: ENGINES DRAFT, HUMANS SEND.
//   GET  → the tenant's effective macros, canned replies, and templates
//          (inheritance resolved; locked master rows named as locked).
//   POST → { kind: 'canned', cannedReplyId } — the canned reply rendered
//          against this ticket (+ the staffer's signature), returned as
//          composer text. Nothing is sent, nothing is written.
//          { kind: 'template', code } — the template resolved and
//          rendered against this ticket, returned as composer text.
//          { kind: 'macro', macroId } — the macro applied AS the acting
//          staff member, in the action grammar the config tables store:
//          field actions land on the ticket with their §4 events; reply
//          actions come back as DRAFTS for the composer (never sent);
//          internal_note actions land as events (§3); watchers and
//          staff notifications land in their stores. One 'macro_applied'
//          event closes the run, and the response reports applied /
//          drafts / skipped exactly as the desk's engine reports them.
//          { kind: 'delete_draft', draftId } — dismiss an engine draft
//          waiting on this ticket without sending it.
// ============================================================================

const notAssigned = (write: boolean) =>
  NextResponse.json(
    {
      error: write
        ? "The Support area is not assigned to you at a level that can work tickets. Management sets the areas in each person's role."
        : "The Support area is not assigned to you. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

async function ctxId(ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return id;
}

async function visibleTicket(c: any, tenant: string, id: string, gate: any) {
  const params: unknown[] = [tenant];
  const vis = visibilitySql("t", params, gate);
  params.push(id);
  const r = await c.query(
    `SELECT t.id::text AS id FROM public.support_tickets t
      WHERE t.tenant_id = $1 AND ${vis} AND t.id = $${params.length}::uuid LIMIT 1`,
    params,
  );
  if (!r.rows[0]) return null;
  return getTicketById(c, tenant, id);
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const id = await ctxId(ctx);

  try {
    const out = await withPg(async (c) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(c, tenant, userId, SUPPORT_MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned(false);
      const ticket = await visibleTicket(c, tenant, id, gate);
      if (!ticket) return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
      const shelf = await loadComposerShelf(c, tenant);
      return NextResponse.json(shelf);
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/support/[id]/composer GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load the composer" }, { status: 500 });
  }
}

// ── The stored-action grammar (the same vocabulary support_macros.
// actions speaks at the desk — field writes + their §4 events, replies
// drafted, notes as events). Malformed actions are skipped with a
// reason, never thrown: one bad stored action must not wedge the run.
const PRIORITIES = ["low", "normal", "high", "urgent"];
const STATUSES = ["open", "pending", "resolved", "closed"];

function parseActions(raw: unknown): { actions: any[]; invalid: { index: number; reason: string }[] } {
  const actions: any[] = [];
  const invalid: { index: number; reason: string }[] = [];
  if (raw == null) return { actions, invalid };
  if (!Array.isArray(raw)) return { actions, invalid: [{ index: -1, reason: "actions is not an array" }] };
  raw.forEach((a: any, index: number) => {
    const bad = (reason: string) => invalid.push({ index, reason });
    if (typeof a !== "object" || a === null || typeof a.type !== "string") { bad("action has no type"); return; }
    switch (a.type) {
      case "set_priority":
        if (!PRIORITIES.includes(a.value)) { bad(`bad priority '${a.value}'`); return; }
        actions.push(a); return;
      case "set_status":
        if (!STATUSES.includes(a.value)) { bad(`bad status '${a.value}'`); return; }
        actions.push(a); return;
      case "set_category":
        if (typeof a.value !== "string" || !a.value) { bad("set_category needs a value"); return; }
        actions.push(a); return;
      case "assign_team":
        if (typeof a.team_id !== "string") { bad("assign_team needs team_id"); return; }
        actions.push(a); return;
      case "assign_staff":
      case "add_watcher":
        if (typeof a.staff_id !== "string") { bad(`${a.type} needs staff_id`); return; }
        actions.push(a); return;
      case "add_tags":
      case "remove_tags":
        if (!Array.isArray(a.tags)) { bad(`${a.type} needs a tags array`); return; }
        actions.push({ ...a, tags: a.tags.map(String) }); return;
      case "notify_staff":
        if (typeof a.staff_id !== "string") { bad("notify_staff needs staff_id"); return; }
        if (a.channel && !["in_app", "email", "push"].includes(a.channel)) { bad(`bad channel '${a.channel}'`); return; }
        actions.push(a); return;
      case "reply":
        actions.push(a); return;
      case "internal_note":
        if (typeof a.body !== "string") { bad("internal_note needs a body"); return; }
        actions.push(a); return;
      default:
        bad(`unknown action type '${a.type}'`);
    }
  });
  return { actions, invalid };
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const id = await ctxId(ctx);
  const payload = await req.json().catch(() => null);
  const kind = String(payload?.kind || "");

  try {
    const out = await withPg(async (c) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(c, tenant, userId, SUPPORT_MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "write")) return notAssigned(true);
      const ticket = await visibleTicket(c, tenant, id, gate);
      if (!ticket) return NextResponse.json({ ok: false, error: "Ticket not found" }, { status: 404 });
      const me = await staffIdentity(c, tenant, gate.staffId);
      const renderCtx = () => buildRenderContext(ticket);

      if (kind === "canned") {
        const cannedReplyId = String(payload?.cannedReplyId || "");
        if (!cannedReplyId) return NextResponse.json({ ok: false, error: "cannedReplyId is required" }, { status: 400 });
        const r = await c.query(
          `SELECT id::text AS id, title, body FROM public.support_canned_replies
            WHERE id = $2::uuid AND is_active
              AND (scope = 'master' OR (scope = 'tenant' AND tenant_id = $1))
            LIMIT 1`,
          [tenant, cannedReplyId],
        );
        const row = r.rows[0];
        if (!row) return NextResponse.json({ ok: false, error: "Canned reply not found" }, { status: 404 });
        const rendered = renderTemplateString(row.body, renderCtx());
        const signature = await resolveSignature(c, tenant, gate.staffId);
        const text = signature ? `${rendered.text}\n\n${signature}` : rendered.text;
        return NextResponse.json({ ok: true, kind, title: row.title, text, missing: rendered.missing });
      }

      if (kind === "template") {
        const code = String(payload?.code || "");
        if (!code) return NextResponse.json({ ok: false, error: "code is required" }, { status: 400 });
        const resolved = await resolveTemplate(c, tenant, code, String(payload?.locale || "en-US"));
        if (!resolved) return NextResponse.json({ ok: false, error: "Template not found" }, { status: 404 });
        const body = renderTemplateString(resolved.body, renderCtx());
        const subject = resolved.subject ? renderTemplateString(resolved.subject, renderCtx()) : null;
        return NextResponse.json({
          ok: true, kind,
          subject: subject?.text ?? null, body: body.text,
          missing: [...body.missing, ...(subject?.missing ?? [])],
          locked: resolved.locked, resolvedScope: resolved.scope, resolvedLocale: resolved.locale,
        });
      }

      if (kind === "delete_draft") {
        const draftId = String(payload?.draftId || "");
        if (!draftId) return NextResponse.json({ ok: false, error: "draftId is required" }, { status: 400 });
        await c.query(
          `DELETE FROM public.support_drafts
            WHERE tenant_id = $1 AND ticket_id = $2::uuid AND id = $3::uuid`,
          [tenant, id, draftId],
        );
        return NextResponse.json({ ok: true, kind });
      }

      if (kind === "macro") {
        const macroId = String(payload?.macroId || "");
        if (!macroId) return NextResponse.json({ ok: false, error: "macroId is required" }, { status: 400 });
        const mr = await c.query(
          `SELECT id::text AS id, name, actions FROM public.support_macros
            WHERE id = $2::uuid AND is_active
              AND (scope = 'master' OR (scope = 'tenant' AND tenant_id = $1))
            LIMIT 1`,
          [tenant, macroId],
        );
        const macro = mr.rows[0];
        if (!macro) return NextResponse.json({ ok: false, error: "Macro not found" }, { status: 404 });

        const { actions, invalid } = parseActions(macro.actions);
        const applied: { type: string; detail: Record<string, unknown> }[] = [];
        const drafts: { body: string; subject: string | null; missing: string[] }[] = [];
        const skipped: { type: string; reason: string }[] = invalid.map((i) => ({
          type: "macro_action", reason: `invalid stored action at index ${i.index}: ${i.reason}`,
        }));
        const event = async (type: string, detail: Record<string, unknown>) => {
          await logTicketEvent(c, tenant, ticket.id, {
            type, actorStaffId: gate.staffId, actorLabel: me.name,
            detail: { ...detail, macro_id: macro.id, macro_name: macro.name },
          }).catch(() => {});
        };

        for (const a of actions) {
          switch (a.type) {
            case "set_priority":
              await c.query(`UPDATE public.support_tickets SET priority = $2, updated_at = now() WHERE id = $1::uuid`, [ticket.id, a.value]);
              await event("priority_changed", { from: ticket.priority, to: a.value });
              applied.push({ type: a.type, detail: { to: a.value } });
              break;
            case "set_status": {
              const sets = ["status = $2", "updated_at = now()"];
              if (a.value === "resolved") sets.push("resolved_at = now()", "closed_at = NULL");
              else if (a.value === "closed") sets.push("closed_at = now()", "resolved_at = COALESCE(resolved_at, now())");
              else sets.push("resolved_at = NULL", "closed_at = NULL");
              await c.query(`UPDATE public.support_tickets SET ${sets.join(", ")} WHERE id = $1::uuid`, [ticket.id, a.value]);
              await event("status_changed", { from: ticket.status, to: a.value });
              applied.push({ type: a.type, detail: { to: a.value } });
              break;
            }
            case "set_category":
              await c.query(`UPDATE public.support_tickets SET category = $2, updated_at = now() WHERE id = $1::uuid`, [ticket.id, a.value]);
              await event("category_changed", { from: ticket.category, to: a.value });
              applied.push({ type: a.type, detail: { to: a.value } });
              break;
            case "assign_staff": {
              const chk = await c.query(
                `SELECT id FROM public.crm_staff WHERE id = $1::uuid AND tenant_id = $2 AND is_active`,
                [a.staff_id, tenant],
              );
              if (!chk.rows.length) { skipped.push({ type: a.type, reason: "assignee is not an active staff member of this tenant" }); break; }
              await c.query(`UPDATE public.support_tickets SET assigned_staff_id = $2::uuid, updated_at = now() WHERE id = $1::uuid`, [ticket.id, a.staff_id]);
              await event("assigned", { from: ticket.assignedStaffId, to: a.staff_id });
              applied.push({ type: a.type, detail: { to: a.staff_id } });
              break;
            }
            case "assign_team": {
              const chk = await c.query(
                `SELECT id FROM public.support_teams WHERE id = $1::uuid AND is_active AND (scope = 'master' OR tenant_id = $2)`,
                [a.team_id, tenant],
              );
              if (!chk.rows.length) { skipped.push({ type: a.type, reason: "team not found for this tenant" }); break; }
              const curTeam = await c.query(`SELECT assigned_team_id::text AS team FROM public.support_tickets WHERE id = $1::uuid`, [ticket.id]);
              await c.query(`UPDATE public.support_tickets SET assigned_team_id = $2::uuid, updated_at = now() WHERE id = $1::uuid`, [ticket.id, a.team_id]);
              await event("team_changed", { from: curTeam.rows[0]?.team ?? null, to: a.team_id });
              applied.push({ type: a.type, detail: { to: a.team_id } });
              break;
            }
            case "add_tags":
            case "remove_tags": {
              const cur = await c.query(`SELECT tags FROM public.support_tickets WHERE id = $1::uuid`, [ticket.id]);
              const existing: string[] = Array.isArray(cur.rows[0]?.tags) ? cur.rows[0].tags : [];
              const next = a.type === "add_tags"
                ? [...new Set([...existing, ...a.tags])]
                : existing.filter((t: string) => !a.tags.includes(t));
              await c.query(`UPDATE public.support_tickets SET tags = $2::text[], updated_at = now() WHERE id = $1::uuid`, [ticket.id, next]);
              await event("tag_changed", { from: existing, to: next });
              applied.push({ type: a.type, detail: { tags: next } });
              break;
            }
            case "add_watcher": {
              const chk = await c.query(
                `SELECT id FROM public.crm_staff WHERE id = $1::uuid AND tenant_id = $2`,
                [a.staff_id, tenant],
              );
              if (!chk.rows.length) { skipped.push({ type: a.type, reason: "watcher is not a staff member of this tenant" }); break; }
              await c.query(
                `INSERT INTO public.support_ticket_participants (tenant_id, ticket_id, participant_kind, staff_id)
                 VALUES ($1, $2::uuid, 'watcher', $3::uuid)
                 ON CONFLICT DO NOTHING`,
                [tenant, ticket.id, a.staff_id],
              ).catch(() => {});
              await event("watcher_added", { staffId: a.staff_id });
              applied.push({ type: a.type, detail: { staffId: a.staff_id } });
              break;
            }
            case "notify_staff": {
              const chk = await c.query(
                `SELECT id FROM public.crm_staff WHERE id = $1::uuid AND tenant_id = $2`,
                [a.staff_id, tenant],
              );
              if (!chk.rows.length) { skipped.push({ type: a.type, reason: "notify target is not a staff member of this tenant" }); break; }
              await c.query(
                `INSERT INTO public.support_notifications (tenant_id, recipient_staff_id, kind, channel, ticket_id, ref)
                 VALUES ($1, $2::uuid, $3, $4, $5::uuid, $6)`,
                [tenant, a.staff_id, a.kind || "macro", a.channel || "in_app", ticket.id, ticket.ticketRef],
              );
              applied.push({ type: a.type, detail: { staffId: a.staff_id } });
              break;
            }
            case "reply": {
              // Reply actions expand their references, then DRAFT —
              // an engine never sends.
              let bodyText: string | undefined = a.body;
              let missing: string[] = [];
              if (!bodyText && a.canned_reply_id) {
                const cr = await c.query(
                  `SELECT body FROM public.support_canned_replies
                    WHERE id = $2::uuid AND is_active
                      AND (scope = 'master' OR (scope = 'tenant' AND tenant_id = $1)) LIMIT 1`,
                  [tenant, a.canned_reply_id],
                );
                bodyText = cr.rows[0]?.body;
              }
              if (!bodyText && a.template_code) {
                const tpl = await resolveTemplate(c, tenant, a.template_code, "en-US");
                if (tpl) {
                  const rendered = renderTemplateString(tpl.body, renderCtx());
                  bodyText = rendered.text; missing = rendered.missing;
                }
              }
              if (!bodyText) { skipped.push({ type: a.type, reason: "reply has no body (expand canned_reply_id/template_code first)" }); break; }
              const renderedBody = renderTemplateString(bodyText, renderCtx());
              const renderedSubject = a.subject ? renderTemplateString(a.subject, renderCtx()) : null;
              drafts.push({
                body: renderedBody.text,
                subject: renderedSubject?.text ?? null,
                missing: [...missing, ...renderedBody.missing, ...(renderedSubject?.missing ?? [])],
              });
              applied.push({ type: a.type, detail: { drafted: true } });
              break;
            }
            case "internal_note": {
              const note = renderTemplateString(a.body, renderCtx());
              await event("internal_note", { body: note.text, source: "macro" });
              applied.push({ type: a.type, detail: { noted: true } });
              break;
            }
            default:
              skipped.push({ type: String(a.type), reason: "unsupported on this surface" });
          }
        }

        await logTicketEvent(c, tenant, ticket.id, {
          type: "macro_applied", actorStaffId: gate.staffId, actorLabel: me.name,
          detail: { macro_id: macro.id, macro_name: macro.name, applied: applied.length, drafts: drafts.length, skipped: skipped.length },
        }).catch(() => {});

        return NextResponse.json({
          ok: true, kind,
          macro: { id: macro.id, name: macro.name },
          applied, drafts, skipped,
        });
      }

      return NextResponse.json({ ok: false, error: `Unknown composer kind "${kind}"` }, { status: 400 });
    });
    return out ?? NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/support/[id]/composer POST]", e.message);
    return NextResponse.json({ ok: false, error: e.message || "Composer action failed" }, { status: 500 });
  }
}
