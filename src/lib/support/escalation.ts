// ============================================================================
// Escalation evaluation (spec §10: support_escalation_rules —
// triggers sla_warning | breached | unassigned_age | reopened_n;
// actions notify | reassign | raise_priority | add_watcher).
//
// evaluateEscalations is the sweep an sla_sweep job (§13) will call:
// it scans the tenant's open tickets against every effective rule,
// stamps breach columns the moment a clock is provably breached, and
// applies each fired rule's action. Every firing writes exactly one
// primary event — 'sla_warning', 'sla_breached', or 'escalated' (§4) —
// whose payload names the rule, so a firing is auditable and the
// dedupe checks below can see it:
//
//   sla_warning  — skipped when an sla_warning event already exists
//                  for the same ticket + due timestamp.
//   reopened_n   — skipped when an escalated event for this rule
//                  already recorded the ticket's current reopened_count.
//   breached     — self-deduping: the breach column is stamped, and
//                  stamped tickets leave the candidate set.
//   unassigned_age — fires once per rule+ticket (an escalated event
//                  with that rule id is the marker) until the ticket
//                  gains an assignee and loses it again.
//
// Breach stamps record the DUE timestamp, not detection time: the
// breach happened when the clock ran out, whenever the sweep noticed.
// ============================================================================

import {
  loadEffectiveConfig, logEngineEvent, raisePriority,
  type ConfigRow, type SupportDb, type SupportTicketRow,
} from "./engine-shared"
import { ts } from "./engine-shared"
import { notifyAssignment, notifySupportStaff } from "./notifications"

export interface EscalationRuleRow extends ConfigRow {
  name: string
  trigger_type: "sla_warning" | "breached" | "unassigned_age" | "reopened_n"
  condition: Record<string, unknown>
  action: "notify" | "reassign" | "raise_priority" | "add_watcher"
  action_config: Record<string, unknown>
  is_active: boolean
  locked_by_master: boolean
  created_at: string
}

export interface EscalationFiring {
  ruleId: string
  ruleName: string
  triggerType: string
  ticketId: string
  ticketRef: string
  action: string
  detail: Record<string, unknown>
}

const OPEN_STATUSES = "('open','pending')"

async function eventExists(
  db: SupportDb, tenantId: string, ticketId: string,
  eventType: string, payloadMatch: Record<string, unknown>,
): Promise<boolean> {
  const { rows } = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM public.support_ticket_events
      WHERE tenant_id = $1::uuid AND ticket_id = $2::uuid AND event_type = $3
        AND payload @> $4::jsonb`,
    [tenantId, ticketId, eventType, JSON.stringify(payloadMatch)],
  )
  return (rows[0]?.n ?? 0) > 0
}

async function notifyRecipients(
  db: SupportDb, tenantId: string,
  rule: EscalationRuleRow, ticket: SupportTicketRow, kind: string,
): Promise<string[]> {
  const cfg = rule.action_config ?? {}
  const recipients = new Set<string>()
  if (typeof cfg.staff_id === "string") recipients.add(cfg.staff_id)
  if (cfg.assignee === true && ticket.assigned_staff_id) recipients.add(ticket.assigned_staff_id)
  if (typeof cfg.team_id === "string") {
    const { rows } = await db.query<{ staff_id: string }>(
      `SELECT staff_id::text AS staff_id FROM public.support_team_members
        WHERE tenant_id = $1::uuid AND team_id = $2::uuid AND is_available`,
      [tenantId, cfg.team_id],
    )
    for (const r of rows) recipients.add(r.staff_id)
  }
  const delivered: string[] = []
  for (const staffId of recipients) {
    const ok = await notifySupportStaff(db, tenantId, {
      recipientStaffId: staffId, kind, ticketId: ticket.id, ref: ticket.ticket_ref,
    })
    if (ok) delivered.push(staffId)
  }
  return delivered
}

async function applyRuleAction(
  db: SupportDb, tenantId: string,
  rule: EscalationRuleRow, ticket: SupportTicketRow, kind: string,
): Promise<Record<string, unknown>> {
  const cfg = rule.action_config ?? {}
  switch (rule.action) {
    case "notify": {
      const recipients = await notifyRecipients(db, tenantId, rule, ticket, kind)
      return { notified: recipients }
    }
    case "reassign": {
      const detail: Record<string, unknown> = {}
      if (typeof cfg.team_id === "string" && cfg.team_id !== ticket.assigned_team_id) {
        await db.query(
          `UPDATE public.support_tickets SET assigned_team_id = $3::uuid, updated_at = now()
            WHERE tenant_id = $1::uuid AND id = $2::uuid`,
          [tenantId, ticket.id, cfg.team_id],
        )
        detail.team_id = cfg.team_id
      }
      if (typeof cfg.staff_id === "string" && cfg.staff_id !== ticket.assigned_staff_id) {
        await db.query(
          `UPDATE public.support_tickets SET assigned_staff_id = $3::uuid, updated_at = now()
            WHERE tenant_id = $1::uuid AND id = $2::uuid`,
          [tenantId, ticket.id, cfg.staff_id],
        )
        detail.staff_id = cfg.staff_id
        await logEngineEvent(db, tenantId, ticket.id, {
          type: "assigned", actorType: "system",
          detail: { via: "escalation", rule_id: rule.id, from: ticket.assigned_staff_id, to: cfg.staff_id },
        })
        // §12: an escalation reassign is an assignment — the new
        // assignee is told, through the single path.
        await notifyAssignment(db, tenantId, ticket, cfg.staff_id)
      }
      return detail
    }
    case "raise_priority": {
      const steps = typeof cfg.steps === "number" ? cfg.steps : 1
      const to = raisePriority(ticket.priority, steps)
      if (to === ticket.priority) return { priority: ticket.priority, unchanged: true }
      await db.query(
        `UPDATE public.support_tickets SET priority = $3, updated_at = now()
          WHERE tenant_id = $1::uuid AND id = $2::uuid`,
        [tenantId, ticket.id, to],
      )
      await logEngineEvent(db, tenantId, ticket.id, {
        type: "priority_changed", actorType: "system",
        detail: { via: "escalation", rule_id: rule.id, from: ticket.priority, to },
      })
      return { from: ticket.priority, to }
    }
    case "add_watcher": {
      if (typeof cfg.staff_id !== "string") return { skipped: "action_config.staff_id missing" }
      const { rows } = await db.query(
        `SELECT id FROM public.support_ticket_participants
          WHERE tenant_id = $1::uuid AND ticket_id = $2::uuid
            AND participant_kind = 'watcher' AND staff_id = $3::uuid LIMIT 1`,
        [tenantId, ticket.id, cfg.staff_id],
      )
      if (rows.length === 0) {
        await db.query(
          `INSERT INTO public.support_ticket_participants (tenant_id, ticket_id, participant_kind, staff_id)
           VALUES ($1::uuid, $2::uuid, 'watcher', $3::uuid)`,
          [tenantId, ticket.id, cfg.staff_id],
        )
        await logEngineEvent(db, tenantId, ticket.id, {
          type: "watcher_added", actorType: "system",
          detail: { via: "escalation", rule_id: rule.id, staff_id: cfg.staff_id },
        })
      }
      return { watcher: cfg.staff_id }
    }
  }
}

async function candidateTickets(
  db: SupportDb, tenantId: string, where: string, params: unknown[],
): Promise<SupportTicketRow[]> {
  const { rows } = await db.query<SupportTicketRow>(
    `SELECT * FROM public.support_tickets
      WHERE tenant_id = $1::uuid AND deleted_at IS NULL AND merged_into_id IS NULL
        AND status IN ${OPEN_STATUSES} AND ${where}`,
    [tenantId, ...params],
  )
  return rows
}

export async function evaluateEscalations(
  db: SupportDb,
  tenantId: string,
  now: Date = new Date(),
  opts: { defaultWarningMinutes?: number } = {},
): Promise<{ rulesEvaluated: number; firings: EscalationFiring[] }> {
  const rules = await loadEffectiveConfig<EscalationRuleRow>(
    db, "support_escalation_rules", tenantId, "AND is_active",
  )
  const firings: EscalationFiring[] = []
  const nowIso = now.toISOString()

  const fire = async (
    rule: EscalationRuleRow, ticket: SupportTicketRow,
    eventType: string, detail: Record<string, unknown>,
  ) => {
    const actionDetail = await applyRuleAction(db, tenantId, rule, ticket, eventType)
    await logEngineEvent(db, tenantId, ticket.id, {
      type: eventType, actorType: "system",
      detail: {
        rule_id: rule.id, rule_name: rule.name, trigger_type: rule.trigger_type,
        action: rule.action, ...detail, ...actionDetail,
      },
    })
    firings.push({
      ruleId: rule.id, ruleName: rule.name, triggerType: rule.trigger_type,
      ticketId: ticket.id, ticketRef: ticket.ticket_ref, action: rule.action,
      detail: { ...detail, ...actionDetail },
    })
  }

  for (const rule of rules) {
    if (rule.trigger_type === "sla_warning") {
      const threshold = typeof rule.condition?.threshold_minutes === "number"
        ? rule.condition.threshold_minutes
        : (opts.defaultWarningMinutes ?? 30)
      const horizon = new Date(now.getTime() + threshold * 60000).toISOString()
      const tickets = await candidateTickets(db, tenantId,
        `((first_response_due_at > $2::timestamptz AND first_response_due_at <= $3::timestamptz AND first_public_reply_at IS NULL)
          OR (resolution_due_at > $2::timestamptz AND resolution_due_at <= $3::timestamptz AND resolved_at IS NULL))`,
        [nowIso, horizon])
      for (const ticket of tickets) {
        const clocks: { clock: string; due: Date }[] = []
        const frDue = ts(ticket.first_response_due_at)
        const resDue = ts(ticket.resolution_due_at)
        if (frDue && !ticket.first_public_reply_at && frDue > now && frDue.getTime() <= now.getTime() + threshold * 60000) {
          clocks.push({ clock: "first_response", due: frDue })
        }
        if (resDue && !ticket.resolved_at && resDue > now && resDue.getTime() <= now.getTime() + threshold * 60000) {
          clocks.push({ clock: "resolution", due: resDue })
        }
        for (const c of clocks) {
          const dup = await eventExists(db, tenantId, ticket.id, "sla_warning", { due_at: c.due.toISOString(), clock: c.clock })
          if (dup) continue
          await fire(rule, ticket, "sla_warning", {
            clock: c.clock, due_at: c.due.toISOString(),
            minutes_remaining: Math.round((c.due.getTime() - now.getTime()) / 60000),
          })
        }
      }
    }

    if (rule.trigger_type === "breached") {
      const tickets = await candidateTickets(db, tenantId,
        `((first_response_due_at < $2::timestamptz AND first_public_reply_at IS NULL AND first_response_breached_at IS NULL)
          OR (resolution_due_at < $2::timestamptz AND resolved_at IS NULL AND resolution_breached_at IS NULL))`,
        [nowIso])
      // Late completions (replied/resolved after the due, never stamped)
      // are breaches too — they surface in their own candidate pass.
      const { rows: lateRows } = await db.query<SupportTicketRow>(
        `SELECT * FROM public.support_tickets
          WHERE tenant_id = $1::uuid AND deleted_at IS NULL AND merged_into_id IS NULL
            AND ((first_public_reply_at IS NOT NULL AND first_response_due_at IS NOT NULL
                  AND first_public_reply_at > first_response_due_at AND first_response_breached_at IS NULL)
              OR (resolved_at IS NOT NULL AND resolution_due_at IS NOT NULL
                  AND resolved_at > resolution_due_at AND resolution_breached_at IS NULL))`,
        [tenantId],
      )
      const seen = new Set<string>()
      for (const ticket of [...tickets, ...lateRows]) {
        if (seen.has(ticket.id)) continue
        seen.add(ticket.id)
        const frDue = ts(ticket.first_response_due_at)
        const resDue = ts(ticket.resolution_due_at)
        if (frDue && !ticket.first_response_breached_at &&
            (!ticket.first_public_reply_at || ts(ticket.first_public_reply_at)! > frDue)) {
          await db.query(
            `UPDATE public.support_tickets SET first_response_breached_at = $3::timestamptz, updated_at = now()
              WHERE tenant_id = $1::uuid AND id = $2::uuid`,
            [tenantId, ticket.id, frDue.toISOString()],
          )
          await fire(rule, ticket, "sla_breached", { clock: "first_response", due_at: frDue.toISOString() })
        }
        if (resDue && !ticket.resolution_breached_at &&
            (!ticket.resolved_at || ts(ticket.resolved_at)! > resDue)) {
          await db.query(
            `UPDATE public.support_tickets SET resolution_breached_at = $3::timestamptz, updated_at = now()
              WHERE tenant_id = $1::uuid AND id = $2::uuid`,
            [tenantId, ticket.id, resDue.toISOString()],
          )
          await fire(rule, ticket, "sla_breached", { clock: "resolution", due_at: resDue.toISOString() })
        }
      }
    }

    if (rule.trigger_type === "unassigned_age") {
      const age = rule.condition?.age_minutes
      if (typeof age !== "number") continue
      const cutoff = new Date(now.getTime() - age * 60000).toISOString()
      const tickets = await candidateTickets(db, tenantId,
        `assigned_staff_id IS NULL AND status = 'open' AND created_at <= $2::timestamptz`,
        [cutoff])
      for (const ticket of tickets) {
        const dup = await eventExists(db, tenantId, ticket.id, "escalated", { rule_id: rule.id })
        if (dup) continue
        await fire(rule, ticket, "escalated", { age_minutes: age })
      }
    }

    if (rule.trigger_type === "reopened_n") {
      const count = rule.condition?.count
      if (typeof count !== "number") continue
      const tickets = await candidateTickets(db, tenantId,
        `reopened_count >= $2::int`,
        [count])
      for (const ticket of tickets) {
        const dup = await eventExists(db, tenantId, ticket.id, "escalated",
          { rule_id: rule.id, reopened_count: ticket.reopened_count })
        if (dup) continue
        await fire(rule, ticket, "escalated", { reopened_count: ticket.reopened_count, threshold: count })
      }
    }
  }
  return { rulesEvaluated: rules.length, firings }
}
