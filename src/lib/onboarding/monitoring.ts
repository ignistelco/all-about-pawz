import "server-only";
import { pgExec, pgQuery } from "@/lib/pg";
import { sendEmail } from "@/lib/email";
import { transitionCase } from "./engine";
import { POLICY } from "./gates-config";

// ============================================================================
// onboarding/monitoring.ts — post-activation monitoring (spec §6),
// worker E4. Driven by the /api/cron/onboarding-monitor route.
//
// The job reads every expiry and rescreening date and moves cases:
//
//   * 30 / 14 / 7 days before an expiry (capability expires_at — vet
//     state licenses, pharmacy state/controlled licenses — and gate
//     expires_at — licenses, insurance): a reminder email to the case's
//     applicant. The stages already sent are recorded on the row's
//     data.reminder_stages_sent, so a daily run NEVER resends a stage.
//   * Expiry with no renewal: the capability → LAPSED. Restriction is
//     PER-CAPABILITY (spec §6): a vet loses only that state's standing
//     (the case goes RESTRICTED only when ALL of its telemedicine
//     capabilities have lapsed); a pharmacy case goes RESTRICTED when
//     any of its license/controlled capabilities lapses.
//   * No renewal after the grace period (POLICY.monitoring.graceDays
//     .default — 30 days): case RESTRICTED → SUSPENDED.
//   * Sanctions rescreening: a G5 gate whose data.rescreen_due_at has
//     arrived is FLAGGED (data.rescreen_status='due' + an event). The
//     screening itself is a vendor / manual act (owner-gated) — the
//     job only schedules and flags; it never passes or fails G5.
//
// The vet state-opening job (spec §4) lives in vet.ts:
// openStateForTelemedicine(jurisdiction).
// ============================================================================

// POLICY values from E1's gates-config (spec §6): reminder stages
// [30, 14, 7] and a 30-day post-restriction grace period by default.
export const MONITORING_GRACE_DAYS = Number(POLICY.monitoring.graceDays.default ?? 30);
export const REMINDER_STAGES: number[] = [...POLICY.monitoring.reminderDaysBeforeExpiry]
  .map(Number)
  .filter((n) => Number.isFinite(n) && n > 0)
  .sort((a, b) => b - a);

const DAY_MS = 86_400_000;

interface CapabilityRow {
  id: string;
  case_id: string;
  capability: string;
  jurisdiction: string;
  status: string;
  expires_at: string | null;
  data: Record<string, unknown> | null;
}

interface CaseRow {
  id: string;
  type: string;
  state: string;
  applicant_email: string;
}

interface GateRow {
  id: string;
  case_id: string;
  gate_key: string;
  status: string;
  expires_at: string | null;
  data: Record<string, unknown> | null;
}

async function recordEvent(caseId: string, fromState: string | null, toState: string | null, reason: string): Promise<void> {
  await pgExec(
    `INSERT INTO onboarding_events (case_id, from_state, to_state, actor, reason)
     VALUES ($1::uuid, $2, $3, 'system:onboarding-monitor', $4)`,
    [caseId, fromState, toState ?? fromState, reason],
  );
}

async function mergeCapabilityData(id: string, caseId: string, patch: Record<string, unknown>): Promise<void> {
  await pgExec(
    `UPDATE capabilities SET data = COALESCE(data, '{}'::jsonb) || $3::jsonb WHERE id = $1::uuid AND case_id = $2::uuid`,
    [id, caseId, JSON.stringify(patch)],
  );
}

async function mergeGateData(id: string, caseId: string, patch: Record<string, unknown>): Promise<void> {
  await pgExec(
    `UPDATE onboarding_gates SET data = COALESCE(data, '{}'::jsonb) || $3::jsonb WHERE id = $1::uuid AND case_id = $2::uuid`,
    [id, caseId, JSON.stringify(patch)],
  );
}

function daysUntil(iso: string, now: Date): number {
  return Math.floor((new Date(iso).getTime() - now.getTime()) / DAY_MS);
}

/** The tightest reminder stage due at `days` (null when none is due). */
function dueStage(days: number): number | null {
  const due = REMINDER_STAGES.filter((s) => days <= s);
  return due.length ? Math.min(...due) : null;
}

async function sendReminder(to: string, subject: string, body: string): Promise<boolean> {
  const res = await sendEmail({
    to,
    template: "onboarding_expiry_reminder",
    subject,
    html: `<p>${body}</p>`,
  }).catch(() => ({ ok: false }));
  return res.ok === true;
}

export interface MonitoringSummary {
  scannedCapabilities: number;
  remindersSent: number;
  gateRemindersSent: number;
  lapsed: number;
  casesRestricted: number;
  casesSuspended: number;
  rescreensFlagged: number;
}

export async function runOnboardingMonitoring(now: Date = new Date()): Promise<MonitoringSummary> {
  const summary: MonitoringSummary = {
    scannedCapabilities: 0,
    remindersSent: 0,
    gateRemindersSent: 0,
    lapsed: 0,
    casesRestricted: 0,
    casesSuspended: 0,
    rescreensFlagged: 0,
  };

  const cases = await pgQuery<CaseRow>(
    `SELECT id, type, state, applicant_email FROM onboarding_cases`,
  );
  const caseById = new Map(cases.map((c) => [c.id, c]));

  // ---- Capabilities: reminders, lapse, per-capability restriction ----
  const caps = await pgQuery<CapabilityRow>(
    `SELECT id, case_id, capability, jurisdiction, status, expires_at, data
       FROM capabilities WHERE expires_at IS NOT NULL`,
  );
  summary.scannedCapabilities = caps.length;

  const lapsedByCase = new Map<string, CapabilityRow[]>();
  for (const cap of caps) {
    if (!cap.expires_at) continue;
    const kase = caseById.get(cap.case_id);
    const days = daysUntil(cap.expires_at, now);
    const data = cap.data ?? {};

    if (days < 0) {
      if (cap.status !== "LAPSED") {
        await pgExec(`UPDATE capabilities SET status = 'LAPSED' WHERE id = $1::uuid AND case_id = $2::uuid`, [cap.id, cap.case_id]);
        await mergeCapabilityData(cap.id, cap.case_id, {
          lapsed_at: now.toISOString(),
          restricted_at: (data.restricted_at as string) ?? now.toISOString(),
        });
        summary.lapsed++;
        if (kase) await recordEvent(cap.case_id, kase.state, kase.state, `capability_lapsed:${cap.capability}:${cap.jurisdiction}`);
      }
      const list = lapsedByCase.get(cap.case_id) ?? [];
      list.push(cap);
      lapsedByCase.set(cap.case_id, list);
      continue;
    }

    // Reminder stages — each stage sent at most once, ever.
    const stage = dueStage(days);
    if (stage !== null && kase) {
      const sent = new Set<number>(Array.isArray(data.reminder_stages_sent) ? (data.reminder_stages_sent as number[]) : []);
      if (!sent.has(stage)) {
        const ok = await sendReminder(
          kase.applicant_email,
          `Renewal reminder: your ${cap.capability} (${cap.jurisdiction}) expires in ${days} day${days === 1 ? "" : "s"}`,
          `Your ${cap.capability} credential for ${cap.jurisdiction} expires on ${cap.expires_at.slice(0, 10)}. Please renew it before then — an expired credential restricts that capability until it is renewed.`,
        );
        if (ok) {
          summary.remindersSent++;
          // Mark this stage and every looser stage as sent (they are in
          // the past if the first scan happens inside a tighter window).
          for (const s of REMINDER_STAGES) if (s >= stage) sent.add(s);
          await mergeCapabilityData(cap.id, cap.case_id, { reminder_stages_sent: [...sent] });
        }
      }
    }
  }

  // ---- Case-level restriction from lapses (per-capability semantics) --
  for (const [caseId, lapsedCaps] of lapsedByCase) {
    const kase = caseById.get(caseId);
    if (!kase || kase.state !== "ACTIVE") continue;
    let restrict = false;
    if (kase.type === "veterinarian") {
      // Vet: only when EVERY telemedicine capability has lapsed.
      const all = caps.filter((c) => c.case_id === caseId && c.capability === "telemedicine");
      restrict = all.length > 0 && all.every((c) => c.status === "LAPSED" || lapsedCaps.some((l) => l.id === c.id));
    } else {
      // Pharmacy (and any other type): an affected state / controlled
      // capability lapse restricts the case.
      restrict = lapsedCaps.length > 0;
    }
    if (restrict) {
      try {
        await transitionCase(caseId, "RESTRICTED", {
          actor: "system:onboarding-monitor",
          reason: `capability_expired:${lapsedCaps.map((c) => `${c.capability}:${c.jurisdiction}`).join(",")}`,
        });
        summary.casesRestricted++;
        kase.state = "RESTRICTED";
      } catch (e) {
        console.error("[onboarding-monitor] restrict failed", caseId, e instanceof Error ? e.message : String(e));
      }
    }
  }

  // ---- Grace period: RESTRICTED + grace elapsed with no renewal → SUSPENDED
  for (const cap of caps) {
    if (cap.status !== "LAPSED") continue;
    const restrictedAt = (cap.data?.restricted_at as string) ?? (cap.data?.lapsed_at as string) ?? null;
    if (!restrictedAt) continue;
    if (now.getTime() - new Date(restrictedAt).getTime() < MONITORING_GRACE_DAYS * DAY_MS) continue;
    const kase = caseById.get(cap.case_id);
    if (!kase || kase.state !== "RESTRICTED") continue;
    // A renewal (expires_at moved back into the future) cures the lapse;
    // such a row would not be LAPSED here — double-check anyway.
    if (cap.expires_at && daysUntil(cap.expires_at, now) >= 0) continue;
    try {
      await transitionCase(cap.case_id, "SUSPENDED", {
        actor: "system:onboarding-monitor",
        reason: `grace_period_elapsed:${cap.capability}:${cap.jurisdiction}`,
      });
      summary.casesSuspended++;
      kase.state = "SUSPENDED";
      await mergeCapabilityData(cap.id, cap.case_id, { suspension_processed_at: now.toISOString() });
    } catch (e) {
      console.error("[onboarding-monitor] suspend failed", cap.case_id, e instanceof Error ? e.message : String(e));
    }
  }

  // ---- Gates: expiry reminders (licenses, insurance) -------------------
  const gates = await pgQuery<GateRow>(
    `SELECT id, case_id, gate_key, status, expires_at, data FROM onboarding_gates WHERE expires_at IS NOT NULL`,
  );
  for (const gate of gates) {
    if (!gate.expires_at || gate.status !== "passed") continue;
    const kase = caseById.get(gate.case_id);
    if (!kase) continue;
    const days = daysUntil(gate.expires_at, now);
    if (days < 0) continue; // gate-level expiry consequences run through capabilities / G13 review
    const stage = dueStage(days);
    if (stage === null) continue;
    const data = gate.data ?? {};
    const sent = new Set<number>(Array.isArray(data.reminder_stages_sent) ? (data.reminder_stages_sent as number[]) : []);
    if (sent.has(stage)) continue;
    const ok = await sendReminder(
      kase.applicant_email,
      `Renewal reminder: gate ${gate.gate_key} evidence expires in ${days} day${days === 1 ? "" : "s"}`,
      `Evidence recorded for step ${gate.gate_key} on your ${kase.type} onboarding expires on ${gate.expires_at.slice(0, 10)}. Please provide the renewal before then to avoid a restriction.`,
    );
    if (ok) {
      summary.gateRemindersSent++;
      for (const s of REMINDER_STAGES) if (s >= stage) sent.add(s);
      await mergeGateData(gate.id, gate.case_id, { reminder_stages_sent: [...sent] });
    }
  }

  // ---- Sanctions rescreening hooks (G5): schedule + flag only ---------
  const g5 = await pgQuery<GateRow>(
    `SELECT id, case_id, gate_key, status, expires_at, data FROM onboarding_gates
      WHERE gate_key = 'G5' AND data ? 'rescreen_due_at'`,
  );
  for (const gate of g5) {
    const dueAt = gate.data?.rescreen_due_at as string | undefined;
    if (!dueAt || new Date(dueAt).getTime() > now.getTime()) continue;
    if (gate.data?.rescreen_flagged_for === dueAt) continue; // already flagged for this cycle
    await mergeGateData(gate.id, gate.case_id, {
      rescreen_status: "due",
      rescreen_flagged_at: now.toISOString(),
      rescreen_flagged_for: dueAt,
    });
    const kase = caseById.get(gate.case_id);
    if (kase) await recordEvent(gate.case_id, kase.state, kase.state, "sanctions_rescreen_due");
    summary.rescreensFlagged++;
  }

  return summary;
}
