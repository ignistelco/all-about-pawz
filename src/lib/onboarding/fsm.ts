// ---------------------------------------------------------------------------
// onboarding/fsm.ts — the question-flow FSM engine (owner spec 2026-10-18).
//
// advance(case, event) is the ONLY way a case's question-flow state
// moves: it looks the transition up in the fsm_transitions TABLE (flows
// as data — fsm-defs.ts is the authored source the seed was generated
// from), evaluates the row's guard against jurisdiction_rules + case
// facts, appends the transition to the append-only onboarding_events log
// (reason = 'fsm:<event>'), and moves the case's current_fsm_state.
// After every successful transition the engine chases `auto` transitions
// (decision states whose guard is already decidable) until the case
// rests — the next step is always fully determined by state + event.
//
// ACTOR RULE (identical in spirit to the lifecycle engine's backend-only
// transitions): the applicant NEVER fires events. Applicants submit
// data (answers, documents); backend code translates data into events.
// Pass/failure events (id_passed, license_verified, screening_clear,
// coi_verified, tin_matched, bank_verified, …) are vendor-webhook or
// admin emissions. advance() refuses every event for an applicant actor
// and refuses pass events for any actor that is not a backend actor
// (system / vendor / admin / monitoring).
//
// NEEDS_INFO and MANUAL_REVIEW store the raising state on the case
// (fsm_return_state) at the moment they are entered; their exits target
// the pseudo-state RETURN, which resolves to that stored state.
//
// SQL access goes through an injectable executor (the documented house
// seam): production uses the Supavisor transaction pooler via
// src/lib/pg.ts inside one transaction; proofs inject a
// Management-API executor running the identical SQL.
// ---------------------------------------------------------------------------

import { getPgWithRetry, pgQueryStrict } from "../pg";
import { tenantId } from "../partner-applications";
import type { GuardKey } from "./fsm-defs";
import type { ApplicantType } from "./types";

export type SqlExecutor = <T = Record<string, unknown>>(
  sql: string,
  params?: unknown[],
) => Promise<T[]>;

/** One-off reads outside advance() (which runs in withDb's transaction). */
const defaultExecutor: SqlExecutor = async <T = Record<string, unknown>>(sql: string, params?: unknown[]) =>
  pgQueryStrict(sql, params as never) as unknown as Promise<T[]>;

async function withDb<T>(
  executor: SqlExecutor | undefined,
  fn: (q: SqlExecutor) => Promise<T>,
): Promise<T> {
  if (executor) return fn(executor);
  const client = await getPgWithRetry();
  try {
    await client.query("BEGIN");
    const q: SqlExecutor = async <T = Record<string, unknown>>(sql: string, params?: unknown[]) =>
      (await client.query(sql, params as never)).rows as unknown as T[];
    const out = await fn(q);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------------------
// Facts — everything a guard may read, loaded once per advance.
// ---------------------------------------------------------------------------

export interface JurisdictionRule {
  age_of_majority: number;
  telemedicine_eligible: boolean | null;
  required_documents: unknown;
  eligibility: Record<string, unknown>;
}

export interface FsmFacts {
  answers: Record<string, unknown>;
  /** Licensed/operating states on the case (vet: the V1 answer). */
  states: string[];
  /** Primary jurisdiction the guards evaluate against. */
  jurisdiction: string | null;
  dob: string | null;
  /** Failure count for the event being fired, INCLUDING this firing. */
  attempts: number;
  entityForm: "sole_prop" | "registered_business" | null;
  mobile: boolean | null;
  controlled: boolean;
  category: string | null;
  screeningClear: boolean;
  /** null when the case has no child instances. */
  childrenAllReady: boolean | null;
  returnState: string | null;
  rules: Map<string, JurisdictionRule>;
}

function asStateList(v: unknown): string[] {
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,\s]+/) : [];
  return raw.map((s) => String(s).trim().toUpperCase()).filter((s) => /^[A-Z]{2}$/.test(s));
}

function ageOn(dobIso: string, on: Date): number {
  const dob = new Date(`${dobIso}T00:00:00Z`);
  let age = on.getUTCFullYear() - dob.getUTCFullYear();
  const m = on.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && on.getUTCDate() < dob.getUTCDate())) age -= 1;
  return age;
}

async function loadFacts(
  q: SqlExecutor,
  kase: { id: string; type: string; fsm_return_state: string | null; fsm_jurisdiction: string | null },
  event: string,
  childKey?: string,
): Promise<FsmFacts> {
  const gates = await q<{ data: Record<string, unknown> }>(
    `SELECT data FROM public.onboarding_gates WHERE case_id = $1::uuid ORDER BY gate_key`,
    [kase.id],
  );
  // Answers live on the owning gate's data.answers map (the intake
  // layer's storeAnswer shape); other gate data fields ride alongside.
  const answers: Record<string, unknown> = {};
  for (const g of gates) {
    const d = (g.data ?? {}) as Record<string, unknown>;
    for (const [k, v] of Object.entries(d)) if (k !== "answers") answers[k] = v;
    const inner = d.answers;
    if (inner && typeof inner === "object") {
      for (const [k, v] of Object.entries(inner as Record<string, unknown>)) answers[k] = v;
    }
  }

  const rulesRows = await q<{
    jurisdiction: string; age_of_majority: number; telemedicine_eligible: boolean | null;
    required_documents: unknown; eligibility: Record<string, unknown>;
  }>(
    `SELECT jurisdiction, age_of_majority, telemedicine_eligible, required_documents, eligibility
       FROM public.jurisdiction_rules WHERE type = $1`,
    [kase.type],
  );
  const rules = new Map<string, JurisdictionRule>();
  for (const r of rulesRows) {
    rules.set(r.jurisdiction.toUpperCase(), {
      age_of_majority: r.age_of_majority,
      telemedicine_eligible: r.telemedicine_eligible,
      required_documents: r.required_documents,
      eligibility: r.eligibility ?? {},
    });
  }

  const states = asStateList(answers.V1);
  const jurisdiction =
    kase.fsm_jurisdiction?.toUpperCase() ??
    (typeof answers.V5 === "string" ? answers.V5.toUpperCase() : null) ??
    (typeof answers.BS2 === "string" ? answers.BS2.toUpperCase() : null) ??
    states[0] ??
    null;

  const failRows = await q<{ n: number }>(
    `SELECT count(*)::int AS n FROM public.onboarding_events
      WHERE case_id = $1::uuid AND reason = $2
        AND ($3::text IS NULL OR evidence_ref = $3)`,
    [kase.id, `fsm:${event}`, childKey ?? null],
  );
  const attempts = (failRows[0]?.n ?? 0) + (event.endsWith("_failed") || event === "screening_hit" ? 1 : 0);

  const clearRows = await q<{ n: number }>(
    `SELECT
       (SELECT count(*) FROM public.onboarding_events WHERE case_id = $1::uuid AND reason = 'fsm:screening_clear')
       + (SELECT count(*) FROM public.onboarding_gates WHERE case_id = $1::uuid AND gate_key = 'G5' AND status = 'passed')
       AS n`,
    [kase.id],
  );

  let entityForm: FsmFacts["entityForm"] = null;
  if (answers.S1 === "sole_prop" || answers.S1 === "registered_business") entityForm = answers.S1;
  else if (kase.type === "business_seller") entityForm = "registered_business";
  else if (kase.type === "individual_seller") entityForm = "sole_prop";
  else if (typeof answers.GR1 === "boolean") entityForm = answers.GR1 ? "registered_business" : "sole_prop";

  const children = await q<{ current_state: string }>(
    `SELECT current_state FROM public.fsm_child_instances WHERE case_id = $1::uuid`,
    [kase.id],
  );

  return {
    answers,
    states,
    jurisdiction,
    dob: typeof answers.U3 === "string" ? answers.U3 : null,
    attempts,
    entityForm,
    mobile: typeof answers.GR15 === "boolean" ? answers.GR15 : null,
    controlled: typeof answers.P7 === "string" && answers.P7.trim() !== "",
    category: typeof answers.M1 === "string" ? answers.M1 : null,
    screeningClear: (clearRows[0]?.n ?? 0) > 0,
    childrenAllReady:
      children.length === 0 ? null : children.every((c) => c.current_state === "LOCATION_READY"),
    returnState: kase.fsm_return_state,
    rules,
  };
}

function majorityOf(facts: FsmFacts): number {
  // The jurisdiction's own rule when one speaks; the verified default
  // (18) otherwise — the same fallback majorityFor() exposes to the
  // intake layer, so the machine and the lifecycle never disagree.
  const j = facts.jurisdiction ?? facts.states[0];
  if (!j) return 18;
  return facts.rules.get(j)?.age_of_majority ?? 18;
}

export function evaluateGuard(guard: GuardKey | null, facts: FsmFacts): boolean {
  if (!guard) return true;
  switch (guard) {
    case "states_licensed_min_1":
      return facts.states.length >= 1;
    case "any_state_telemedicine_eligible":
      return facts.states.some((s) => facts.rules.get(s)?.telemedicine_eligible === true);
    case "no_state_telemedicine_eligible":
      return facts.states.length >= 1 &&
        facts.states.every((s) => facts.rules.get(s)?.telemedicine_eligible !== true);
    case "dob_meets_majority":
      return facts.dob !== null && ageOn(facts.dob, new Date()) >= majorityOf(facts);
    case "dob_below_majority":
      return facts.dob !== null && ageOn(facts.dob, new Date()) < majorityOf(facts);
    case "attempts_lt_2":
      return facts.attempts < 2;
    case "attempts_gte_2":
      return facts.attempts >= 2;
    case "locality_requires_license": {
      const j = facts.jurisdiction;
      return j !== null && facts.rules.get(j)?.eligibility?.local_license_required === true;
    }
    case "locality_not_requires_license": {
      // The seeded rule for every jurisdiction is local_license_required
      // = false; "no jurisdiction on file" therefore resolves to the
      // same default (not required) rather than stalling the case.
      const j = facts.jurisdiction;
      return j === null || facts.rules.get(j)?.eligibility?.local_license_required !== true;
    }
    case "is_mobile":
      return facts.mobile === true;
    case "not_mobile":
      return facts.mobile === false;
    case "entity_registered":
      return facts.entityForm === "registered_business";
    case "entity_sole_prop":
      return facts.entityForm === "sole_prop";
    case "controlled_true":
      return facts.controlled === true;
    case "controlled_false":
      return facts.controlled === false;
    case "category_food":
      return facts.category === "pet_food" || facts.category === "treats";
    case "category_toys":
      return facts.category === "toys" || facts.category === "accessories";
    case "category_healthcare":
      return facts.category === "supplements" || facts.category === "healthcare";
    case "category_other":
      return facts.category === "grooming" || facts.category === "other";
    case "permit_required": {
      const j = facts.jurisdiction;
      const docs = j ? facts.rules.get(j)?.required_documents : null;
      return Array.isArray(docs) && docs.includes("seller_permit");
    }
    case "permit_not_required": {
      // Seeded required_documents is empty for seller types in every
      // jurisdiction: the default is "not required" (an admin adds
      // 'seller_permit' to a jurisdiction's row to require it).
      const j = facts.jurisdiction;
      if (!j) return true;
      const docs = facts.rules.get(j)?.required_documents;
      return !(Array.isArray(docs) && docs.includes("seller_permit"));
    }
    case "screening_clear_recorded":
      return facts.screeningClear;
    case "all_locations_ready":
      return facts.childrenAllReady === true;
    case "return_state_set":
      return facts.returnState !== null;
    default:
      return false; // unknown guard key: fail closed
  }
}

// ---------------------------------------------------------------------------
// advance()
// ---------------------------------------------------------------------------

export interface AdvanceOpts {
  /** Backend actor identity: 'system:<where>', 'vendor:<name>',
   *  'admin:<id>', 'monitoring'. 'applicant' is always refused. */
  actor: string;
  executor?: SqlExecutor;
  /** Jurisdiction carried by a select_state/states_submitted event. */
  jurisdiction?: string;
  evidenceRef?: string;
}

export interface AdvanceResult {
  ok: boolean;
  from?: string;
  to?: string;
  /** Every state visited, in order, including auto-chase hops. */
  path: string[];
  error?: "actor_forbidden" | "no_transition" | "guard_failed" | "case_not_found";
  guard?: string | null;
}

const BACKEND_ACTOR = /^(system|vendor|admin|monitoring)(:|$)/;

function actorMayFire(actor: string, _event: string): boolean {
  // Every event — data events and the vendor/admin pass events alike —
  // may only be fired by a backend actor. The applicant fires NOTHING:
  // they submit data, and backend code translates data into events.
  return BACKEND_ACTOR.test(actor);
}

interface TransitionRow {
  type: string; from_state: string; event: string; guard: string | null; to_state: string;
}

const ACTIVE_ALIASES = new Set(["ACTIVE_TELEMEDICINE", "ACTIVE_REFERRAL_ONLY"]);

async function findTransitions(
  q: SqlExecutor,
  type: string,
  fromState: string,
  event: string,
): Promise<TransitionRow[]> {
  const froms = ACTIVE_ALIASES.has(fromState) ? [fromState, "ACTIVE"] : [fromState];
  const rows = await q<TransitionRow>(
    `SELECT type, from_state, event, guard, to_state FROM public.fsm_transitions
      WHERE event = $1 AND from_state = ANY($2) AND type = ANY($3)
      ORDER BY (type = $4) DESC, (from_state = $5) DESC, (guard IS NULL) ASC, id`,
    [event, froms, [type, "*"], type, fromState],
  );
  return rows;
}

async function applyHop(
  q: SqlExecutor,
  caseId: string,
  from: string,
  row: TransitionRow,
  actor: string,
  facts: FsmFacts,
  opts: AdvanceOpts,
): Promise<string> {
  const to = row.to_state === "RETURN" ? (facts.returnState ?? from) : row.to_state;
  let returnState: string | null = facts.returnState;
  if (to === "NEEDS_INFO" || to === "MANUAL_REVIEW") returnState = from;
  else if (from === "NEEDS_INFO" || from === "MANUAL_REVIEW") returnState = null;
  await q(
    `INSERT INTO public.onboarding_events (case_id, from_state, to_state, actor, reason, evidence_ref)
     VALUES ($1::uuid, $2, $3, $4, $5, $6)`,
    [caseId, from, to, actor, `fsm:${row.event}`, opts.evidenceRef ?? null],
  );
  await q(
    `UPDATE public.onboarding_cases
        SET current_fsm_state = $2, fsm_return_state = $3,
            fsm_jurisdiction = COALESCE($4, fsm_jurisdiction), updated_at = now()
      WHERE id = $1::uuid`,
    [caseId, to, returnState, opts.jurisdiction?.toUpperCase() ?? null],
  );
  facts.returnState = returnState;
  return to;
}

async function chaseAutos(
  q: SqlExecutor,
  caseId: string,
  type: string,
  start: string,
  actor: string,
  facts: FsmFacts,
  opts: AdvanceOpts,
  path: string[],
): Promise<string> {
  let current = start;
  for (let i = 0; i < 12; i++) {
    const rows = await findTransitions(q, type, current, "auto");
    const row = rows.find((r) => evaluateGuard(r.guard as GuardKey | null, facts));
    if (!row) break;
    current = await applyHop(q, caseId, current, row, actor, facts, opts);
    path.push(current);
  }
  return current;
}

export async function advanceFsm(
  caseId: string,
  event: string,
  opts: AdvanceOpts,
): Promise<AdvanceResult> {
  if (!actorMayFire(opts.actor, event)) {
    return { ok: false, error: "actor_forbidden", path: [] };
  }
  return withDb(opts.executor, async (q) => {
    const rows = await q<{
      id: string; type: string; current_fsm_state: string | null;
      fsm_return_state: string | null; fsm_jurisdiction: string | null;
    }>(
      `SELECT id::text AS id, type, current_fsm_state, fsm_return_state, fsm_jurisdiction
         FROM public.onboarding_cases
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      [caseId, tenantId()],
    );
    const kase = rows[0];
    if (!kase) return { ok: false, error: "case_not_found" as const, path: [] };
    const from = kase.current_fsm_state ?? "START";
    const facts = await loadFacts(q, kase, event);
    if (opts.jurisdiction) facts.jurisdiction = opts.jurisdiction.toUpperCase();

    const candidates = await findTransitions(q, kase.type, from, event);
    if (candidates.length === 0) {
      return { ok: false, error: "no_transition" as const, from, path: [from] };
    }
    const row = candidates.find((r) => evaluateGuard(r.guard as GuardKey | null, facts));
    if (!row) {
      return { ok: false, error: "guard_failed" as const, from, guard: candidates[0].guard, path: [from] };
    }
    const path = [from];
    let current = await applyHop(q, caseId, from, row, opts.actor, facts, opts);
    path.push(current);
    current = await chaseAutos(q, caseId, kase.type, current, opts.actor, facts, opts, path);
    return { ok: true, from, to: current, path };
  });
}

/** Auto-chase only: re-evaluate decision states after new data lands
 *  (called by the intake layer after any answer is stored). */
export async function tickFsm(caseId: string, opts: AdvanceOpts): Promise<AdvanceResult> {
  if (!BACKEND_ACTOR.test(opts.actor)) return { ok: false, error: "actor_forbidden", path: [] };
  return withDb(opts.executor, async (q) => {
    const rows = await q<{
      id: string; type: string; current_fsm_state: string | null;
      fsm_return_state: string | null; fsm_jurisdiction: string | null;
    }>(
      `SELECT id::text AS id, type, current_fsm_state, fsm_return_state, fsm_jurisdiction
         FROM public.onboarding_cases
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      [caseId, tenantId()],
    );
    const kase = rows[0];
    if (!kase) return { ok: false, error: "case_not_found" as const, path: [] };
    const from = kase.current_fsm_state ?? "START";
    const facts = await loadFacts(q, kase, "auto");
    const path = [from];
    const current = await chaseAutos(q, caseId, kase.type, from, opts.actor, facts, opts, path);
    return { ok: true, from, to: current, path };
  });
}

/** Raise NEEDS_INFO / MANUAL_REVIEW from whatever state the case is in,
 *  storing the return state (the table-driven exits resolve RETURN). */
export async function raiseFsmHold(
  caseId: string,
  hold: "NEEDS_INFO" | "MANUAL_REVIEW",
  opts: AdvanceOpts,
): Promise<AdvanceResult> {
  if (!BACKEND_ACTOR.test(opts.actor)) return { ok: false, error: "actor_forbidden", path: [] };
  return withDb(opts.executor, async (q) => {
    const rows = await q<{ current_fsm_state: string | null }>(
      `SELECT current_fsm_state FROM public.onboarding_cases
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      [caseId, tenantId()],
    );
    if (!rows[0]) return { ok: false, error: "case_not_found" as const, path: [] };
    const from = rows[0].current_fsm_state ?? "START";
    await q(
      `INSERT INTO public.onboarding_events (case_id, from_state, to_state, actor, reason, evidence_ref)
       VALUES ($1::uuid, $2, $3, $4, $5, $6)`,
      [caseId, from, hold, opts.actor, hold === "NEEDS_INFO" ? "fsm:needs_info_raised" : "fsm:manual_review_raised", opts.evidenceRef ?? null],
    );
    await q(
      `UPDATE public.onboarding_cases
          SET current_fsm_state = $2, fsm_return_state = $3, updated_at = now()
        WHERE id = $1::uuid`,
      [caseId, hold, from],
    );
    return { ok: true, from, to: hold, path: [from, hold] };
  });
}

// ---------------------------------------------------------------------------
// Child machines (franchise locations)
// ---------------------------------------------------------------------------

export async function createFsmChild(
  caseId: string,
  childKey: string,
  machine: string,
  initialState: string,
  opts: { executor?: SqlExecutor } = {},
): Promise<void> {
  await withDb(opts.executor, async (q) => {
    await q(
      `INSERT INTO public.fsm_child_instances (case_id, child_key, machine, current_state)
       VALUES ($1::uuid, $2, $3, $4)
       ON CONFLICT (case_id, child_key) DO NOTHING`,
      [caseId, childKey, machine, initialState],
    );
  });
}

export async function advanceFsmChild(
  caseId: string,
  childKey: string,
  event: string,
  opts: AdvanceOpts,
): Promise<AdvanceResult> {
  if (!actorMayFire(opts.actor, event)) return { ok: false, error: "actor_forbidden", path: [] };
  return withDb(opts.executor, async (q) => {
    const rows = await q<{
      machine: string; current_state: string; return_state: string | null;
    }>(
      `SELECT machine, current_state, return_state FROM public.fsm_child_instances
        WHERE case_id = $1::uuid AND child_key = $2`,
      [caseId, childKey],
    );
    const child = rows[0];
    if (!child) return { ok: false, error: "case_not_found" as const, path: [] };
    const from = child.current_state;
    // Facts scoped to the child: attempts count this child's failures
    // (its events ride onboarding_events with evidence_ref = child_key).
    const caseRows = await q<{ type: string }>(
      `SELECT type FROM public.onboarding_cases WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      [caseId, tenantId()],
    );
    const facts = await loadFacts(
      q,
      { id: caseId, type: caseRows[0]?.type ?? "franchise", fsm_return_state: child.return_state, fsm_jurisdiction: null },
      event,
      childKey,
    );
    const candidates = await q<TransitionRow>(
      `SELECT type, from_state, event, guard, to_state FROM public.fsm_transitions
        WHERE event = $1 AND from_state = $2 AND type = $3 ORDER BY (guard IS NULL) ASC, id`,
      [event, from, child.machine],
    );
    if (candidates.length === 0) {
      return { ok: false, error: "no_transition" as const, from, path: [from] };
    }
    const row = candidates.find((r) => evaluateGuard(r.guard as GuardKey | null, facts));
    if (!row) {
      return { ok: false, error: "guard_failed" as const, from, guard: candidates[0].guard, path: [from] };
    }
    const to = row.to_state === "RETURN" ? (child.return_state ?? from) : row.to_state;
    let returnState: string | null = child.return_state;
    if (to === "NEEDS_INFO" || to === "MANUAL_REVIEW") returnState = from;
    else if (from === "NEEDS_INFO" || from === "MANUAL_REVIEW") returnState = null;
    await q(
      `INSERT INTO public.onboarding_events (case_id, from_state, to_state, actor, reason, evidence_ref)
       VALUES ($1::uuid, $2, $3, $4, $5, $6)`,
      [caseId, from, to, opts.actor, `fsm:${event}`, childKey],
    );
    await q(
      `UPDATE public.fsm_child_instances
          SET current_state = $3, return_state = $4, updated_at = now()
        WHERE case_id = $1::uuid AND child_key = $2`,
      [caseId, childKey, to, returnState],
    );
    return { ok: true, from, to, path: [from, to] };
  });
}

// ---------------------------------------------------------------------------
// Small readers the intake layer uses
// ---------------------------------------------------------------------------

/** Age of majority for (type, jurisdiction) from jurisdiction_rules;
 *  18 when no row speaks (the verified default). */
export async function majorityFor(
  type: ApplicantType,
  jurisdiction: string | null,
  executor?: SqlExecutor,
): Promise<number> {
  if (!jurisdiction) return 18;
  const run = async (q: SqlExecutor) => {
    const rows = await q<{ age_of_majority: number }>(
      `SELECT age_of_majority FROM public.jurisdiction_rules WHERE type = $1 AND jurisdiction = $2`,
      [type, jurisdiction.toUpperCase()],
    );
    return rows[0]?.age_of_majority ?? 18;
  };
  return executor ? run(executor) : run(defaultExecutor);
}

/** Initialize a fresh case's machine: START ─[select_type]→ TYPE_SET. */
export async function initializeFsm(caseId: string, opts: AdvanceOpts): Promise<AdvanceResult> {
  return advanceFsm(caseId, "select_type", opts);
}
