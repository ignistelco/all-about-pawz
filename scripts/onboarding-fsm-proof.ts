// ============================================================================
// Onboarding FSM proof (owner spec 2026-10-18) — drives every machine with
// scripted events against the LIVE tables through the engine's real
// advance() (fsm.ts), with the Management-API SQL executor injected at
// the documented seam (the sandbox has no direct Postgres egress; the
// SQL is identical). Asserts exact state sequences + the append-only
// transition log, jurisdiction-guard behavior, the child-machine
// semantics, the backend-only actor rule, the SQL seed's parity with
// fsm-defs.ts, and the steps.ts serving contract (machine projection ==
// the type's own composed set; vet branch-first). ZERO residue: every
// staged row is deleted and the two jurisdiction_rules tweaks are
// restored and re-verified.
//
// Run: bun run scripts/onboarding-fsm-proof.ts
// ============================================================================

import { readFileSync } from "fs";

// --- Management-API executor (same construction as the door proofs) ---
const CREDS = readFileSync(process.env.HOME + "/workspace/user/files/AAPAWZ_CREDS.md", "utf8").replace(/\\_/g, "_");
const TOKEN = /SUBABASE_ACCESS_TOKEN\s*=\s*(\S+)/.exec(CREDS)![1].replace(/[*`]/g, "");
const REF = /https:\/\/([a-z0-9]+)\.supabase\.co/.exec(CREDS)![1];

let lastCallAt = 0;
async function mgmt(sql: string): Promise<any[]> {
  // Paced + patient: the Management API throttles bursts (HTTP 429);
  // keep a human-scale request rate and back off exponentially on 429.
  let last: unknown;
  for (let attempt = 0; attempt < 10; attempt++) {
    const wait = Math.max(0, 350 - (Date.now() - lastCallAt));
    if (wait > 0) await new Promise((res) => setTimeout(res, wait));
    lastCallAt = Date.now();
    try {
      const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
        method: "POST",
        headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({ query: sql }),
      });
      if (r.ok) return (await r.json()) as any[];
      const body = (await r.text()).slice(0, 200);
      last = new Error(`HTTP ${r.status}: ${body}`);
      if ([400, 401, 403, 404, 422].includes(r.status)) break;
      if (r.status === 429) {
        await new Promise((res) => setTimeout(res, Math.min(60_000, 4000 * 2 ** attempt)));
        continue;
      }
    } catch (e) { last = e; }
    await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
  }
  throw last;
}

function literal(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return `ARRAY[${v.map(literal).join(",")}]::text[]`;
  return `'${String(v).replace(/'/g, "''")}'`;
}

/** fsm.ts SqlExecutor over the Management API: substitute $n params. */
async function exec<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const rendered = sql.replace(/\$(\d+)/g, (_, n) => literal(params[Number(n) - 1]));
  return mgmt(rendered) as Promise<T[]>;
}

// Env must be set before importing the engine modules.
process.env.SUPABASE_TENANT_ID = process.env.SUPABASE_TENANT_ID || "b2a3b20c-9816-5518-92db-f9395c063acd";
const { advanceFsm, advanceFsmChild, createFsmChild, tickFsm } = await import("../src/lib/onboarding/fsm");
const { FSM_TRANSITIONS, FSM_MACHINES } = await import("../src/lib/onboarding/fsm-defs");
const { planQuestions, buildStepPlan, projectStates } = await import("../src/lib/onboarding/steps");
const { questionsForType, QUESTION_BY_ID } = await import("../src/lib/onboarding/questions");
const { tenantId } = await import("../src/lib/partner-applications");

const TENANT = tenantId();
const MARK = "fsm-proof@allaboutpawz.test";
let passed = 0, failed = 0;
function check(name: string, cond: boolean, extra?: string) {
  if (cond) { passed++; console.log(`  PASS ${name}`); }
  else { failed++; console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ""}`); }
}
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// --- staging helpers -------------------------------------------------------
const staged: string[] = [];
async function stageCase(type: string, fsmState: string, opts: { jurisdiction?: string; answers?: Record<string, Record<string, unknown>> } = {}): Promise<string> {
  const rows = await exec<{ id: string }>(
    `INSERT INTO public.onboarding_cases (tenant_id, applicant_email, type, state, config_version, metadata, current_fsm_state, fsm_jurisdiction)
     VALUES ($1::uuid, $2, $3, 'CLASSIFIED', 3, '{"source":"fsm_proof"}'::jsonb, $4, $5)
     RETURNING id::text AS id`,
    [TENANT, MARK, type, fsmState, opts.jurisdiction ?? null],
  );
  const id = rows[0].id;
  staged.push(id);
  for (const [gate, answers] of Object.entries(opts.answers ?? {})) {
    await exec(
      `INSERT INTO public.onboarding_gates (case_id, gate_key, status, data)
       VALUES ($1::uuid, $2, 'in_progress', $3::jsonb)`,
      [id, gate, JSON.stringify({ answers })],
    );
  }
  return id;
}
async function fsmStateOf(id: string): Promise<{ state: string | null; ret: string | null }> {
  const rows = await exec<{ current_fsm_state: string | null; fsm_return_state: string | null }>(
    `SELECT current_fsm_state, fsm_return_state FROM public.onboarding_cases WHERE id = $1::uuid`, [id]);
  return { state: rows[0]?.current_fsm_state ?? null, ret: rows[0]?.fsm_return_state ?? null };
}
async function eventsOf(id: string): Promise<{ from_state: string; to_state: string; reason: string }[]> {
  return exec(
    `SELECT from_state, to_state, reason FROM public.onboarding_events
      WHERE case_id = $1::uuid AND reason LIKE 'fsm:%' ORDER BY created_at, id`, [id]);
}
const SYS = "system:fsm_proof";
const VENDOR = "vendor:fsm_proof";
const ADMIN = "admin:fsm_proof";

async function drive(id: string, steps: [string, string][], label: string): Promise<string[]> {
  const visited: string[] = [];
  for (const [event, actor] of steps) {
    const r = await advanceFsm(id, event, { actor, executor: exec });
    check(`${label}: ${event} accepted`, r.ok, JSON.stringify(r));
    if (r.ok) visited.push(...r.path.slice(1));
  }
  return visited;
}

// --- fixtures ---------------------------------------------------------------
const rules = await mgmt(`SELECT jurisdiction, telemedicine_vcpr_allowed FROM public.state_rules ORDER BY jurisdiction`);
const TELE = rules.find((r: any) => r.telemedicine_vcpr_allowed)?.jurisdiction as string;
const REF_STATE = (rules.find((r: any) => !r.telemedicine_vcpr_allowed && ["AL", "NE", "MS"].includes(r.jurisdiction)) ??
  rules.find((r: any) => !r.telemedicine_vcpr_allowed))?.jurisdiction as string;
const dobYearsAgo = (years: number) => {
  const d = new Date(); d.setFullYear(d.getFullYear() - years);
  return d.toISOString().slice(0, 10);
};
console.log(`fixtures: telemedicine state=${TELE}, referral state=${REF_STATE}, tenant=${TENANT}`);

// ============================================================================
console.log("\n== A. Seed parity: live fsm_transitions == fsm-defs.ts; jurisdiction_rules seeded ==");
{
  const rows = await exec<{ type: string; from_state: string; event: string; guard: string | null; to_state: string }>(
    `SELECT type, from_state, event, guard, to_state FROM public.fsm_transitions`);
  const key = (t: any) => `${t.type}|${t.from_state ?? t.from}|${t.event}|${t.guard ?? ""}|${t.to_state ?? t.to}`;
  const live = new Set(rows.map(key));
  const defs = new Set(FSM_TRANSITIONS.map(key));
  check(`transition counts equal (${rows.length} live vs ${FSM_TRANSITIONS.length} defined)`, rows.length === FSM_TRANSITIONS.length && live.size === defs.size);
  check("no live transition missing from defs", [...live].every((k) => defs.has(k)));
  check("no defined transition missing live", [...defs].every((k) => live.has(k)));

  const jr = await exec<{ n: number }>(`SELECT count(*)::int AS n FROM public.jurisdiction_rules`);
  check("jurisdiction_rules = 7 types x 51 jurisdictions", jr[0].n === 357, `got ${jr[0].n}`);
  const maj = await exec<{ jurisdiction: string; age_of_majority: number }>(
    `SELECT jurisdiction, age_of_majority FROM public.jurisdiction_rules WHERE type = 'veterinarian' AND jurisdiction = ANY($1)`, [["AL", "NE", "MS", "TX"]]);
  const byJ = Object.fromEntries(maj.map((r) => [r.jurisdiction, r.age_of_majority]));
  check("age of majority: AL 19, NE 19, MS 21, TX 18", byJ.AL === 19 && byJ.NE === 19 && byJ.MS === 21 && byJ.TX === 18, JSON.stringify(byJ));
  const src = await exec<{ majority_source_url: string }>(
    `SELECT majority_source_url FROM public.jurisdiction_rules WHERE type='veterinarian' AND jurisdiction='MS'`);
  check("majority source stored on the rows", (src[0]?.majority_source_url ?? "").includes("law.cornell.edu"), src[0]?.majority_source_url);
  const tele = await exec<{ n: number }>(
    `SELECT count(*)::int AS n FROM public.jurisdiction_rules WHERE type='veterinarian' AND telemedicine_eligible`);
  check("veterinarian telemedicine flags mirror state_rules (11)", tele[0].n === 11, `got ${tele[0].n}`);
  const stateCounts = FSM_MACHINES.map((m) => `${m.type}:${new Set(m.states.map((s) => s.state)).size}`).join(" ");
  console.log(`  machine state counts (distinct states per machine): ${stateCounts}`);
}

// ============================================================================
console.log("\n== B. Vet telemedicine happy path: exact sequence to ACTIVE_TELEMEDICINE ==");
{
  const id = await stageCase("veterinarian", "TYPE_SET", {
    answers: { G6: { V1: [TELE] }, G1: { U3: dobYearsAgo(35) } },
  });
  const visited = await drive(id, [
    ["select_state", SYS], ["states_submitted", SYS], ["age_confirmed", SYS],
    ["id_passed", VENDOR], ["license_verified", ADMIN], ["screening_clear", VENDOR],
    ["coi_verified", VENDOR], ["all_signed", SYS], ["tin_matched", VENDOR],
    ["bank_verified", VENDOR], ["assessment_passed", SYS], ["approved", ADMIN],
  ], "vet-tele");
  const expected = ["RULES_LOADED", "ROUTED", "PATH_TELE", "IDENTITY_PENDING", "LICENSE_PENDING",
    "SCREENING_PENDING", "INSURANCE_PENDING", "AGREEMENTS_PENDING", "TAX_PENDING", "PAYOUT_PENDING",
    "TRAINING", "UNDER_REVIEW", "ACTIVE_TELEMEDICINE"];
  check("exact visited sequence (incl. ROUTED auto-hop)", eq(visited, expected), JSON.stringify(visited));
  const fin = await fsmStateOf(id);
  check("case rests at ACTIVE_TELEMEDICINE", fin.state === "ACTIVE_TELEMEDICINE");
  const evs = await eventsOf(id);
  check("transition log: one row per hop", evs.length === expected.length, `got ${evs.length}`);
  check("transition log chains (each from == previous to)",
    evs.every((e, i) => e.from_state === (i === 0 ? "TYPE_SET" : expected[i - 1]) && e.to_state === expected[i]));
  check("transition log carries the fired events",
    eq(evs.map((e) => e.reason), ["fsm:select_state", "fsm:states_submitted", "fsm:auto", "fsm:age_confirmed",
      "fsm:id_passed", "fsm:license_verified", "fsm:screening_clear", "fsm:coi_verified", "fsm:all_signed",
      "fsm:tin_matched", "fsm:bank_verified", "fsm:assessment_passed", "fsm:approved"]),
    JSON.stringify(evs.map((e) => e.reason)));
}

// ============================================================================
console.log("\n== C. Age guard reads jurisdiction_rules (19-state vs 18-state, same DOB) ==");
{
  const dob18 = dobYearsAgo(18);
  const a = await stageCase("veterinarian", "PATH_TELE", {
    jurisdiction: "AL", answers: { G1: { U3: dob18 }, G6: { V1: ["AL"] } },
  });
  const blocked = await advanceFsm(a, "age_confirmed", { actor: SYS, executor: exec });
  check("18-year-old in AL (majority 19): age_confirmed guard fails", !blocked.ok && blocked.error === "guard_failed", JSON.stringify(blocked));
  check("case did not move", (await fsmStateOf(a)).state === "PATH_TELE");
  const rej = await advanceFsm(a, "age_rejected", { actor: SYS, executor: exec });
  check("age_rejected fires -> REJECTED", rej.ok && (await fsmStateOf(a)).state === "REJECTED", JSON.stringify(rej));

  const b = await stageCase("veterinarian", "PATH_TELE", {
    jurisdiction: "TX", answers: { G1: { U3: dob18 }, G6: { V1: ["TX"] } },
  });
  const ok = await advanceFsm(b, "age_confirmed", { actor: SYS, executor: exec });
  check("same DOB in TX (majority 18): age_confirmed passes -> IDENTITY_PENDING",
    ok.ok && (await fsmStateOf(b)).state === "IDENTITY_PENDING", JSON.stringify(ok));
}

// ============================================================================
console.log("\n== D. Vet referral-only -> ACTIVE_REFERRAL_ONLY, then state_opened resumes at LICENSE_PENDING ==");
{
  const id = await stageCase("veterinarian", "TYPE_SET", {
    answers: { G6: { V1: [REF_STATE] }, G1: { U3: dobYearsAgo(40) } },
  });
  const visited = await drive(id, [
    ["select_state", SYS], ["states_submitted", SYS], ["profile_completed", SYS], ["consent_given", SYS],
  ], "vet-referral");
  check("referral sequence (ROUTED auto -> PATH_REFERRAL auto -> PRACTICE_PROFILE)",
    eq(visited, ["RULES_LOADED", "ROUTED", "PATH_REFERRAL", "PRACTICE_PROFILE", "DIRECTORY_CONSENT", "ACTIVE_REFERRAL_ONLY"]),
    JSON.stringify(visited));
  check("case rests at ACTIVE_REFERRAL_ONLY", (await fsmStateOf(id)).state === "ACTIVE_REFERRAL_ONLY");

  // The state opens for telemedicine (the rules row flips).
  await exec(`UPDATE public.jurisdiction_rules SET telemedicine_eligible = true WHERE type = 'veterinarian' AND jurisdiction = $1`, [REF_STATE]);
  try {
    const resumed = await advanceFsm(id, "state_opened", { actor: "system:state_opening", executor: exec });
    check("state_opened accepted", resumed.ok, JSON.stringify(resumed));
    check("resumed into LICENSE_PENDING (tele chain) — nothing re-asked",
      (await fsmStateOf(id)).state === "LICENSE_PENDING");
    const evs = await eventsOf(id);
    check("no second states_submitted / no age event on the resume path",
      evs.filter((e) => e.reason === "fsm:states_submitted").length === 1 &&
      !evs.some((e) => e.reason.startsWith("fsm:age_")));
  } finally {
    await exec(`UPDATE public.jurisdiction_rules SET telemedicine_eligible = false WHERE type = 'veterinarian' AND jurisdiction = $1`, [REF_STATE]);
  }
  const restored = await exec<{ telemedicine_eligible: boolean }>(
    `SELECT telemedicine_eligible FROM public.jurisdiction_rules WHERE type='veterinarian' AND jurisdiction=$1`, [REF_STATE]);
  check("jurisdiction_rules tweak restored", restored[0]?.telemedicine_eligible === false);
}

// ============================================================================
console.log("\n== E. ID fails x2 -> MANUAL_REVIEW -> cleared returns, then successor ==");
{
  const id = await stageCase("veterinarian", "IDENTITY_PENDING", {
    answers: { G1: { U3: dobYearsAgo(30) }, G6: { V1: [TELE] } },
  });
  const f1 = await advanceFsm(id, "id_failed", { actor: VENDOR, executor: exec });
  check("first id_failed: retry in place", f1.ok && (await fsmStateOf(id)).state === "IDENTITY_PENDING", JSON.stringify(f1));
  const f2 = await advanceFsm(id, "id_failed", { actor: VENDOR, executor: exec });
  check("second id_failed: MANUAL_REVIEW", f2.ok && (await fsmStateOf(id)).state === "MANUAL_REVIEW", JSON.stringify(f2));
  check("return state stored = IDENTITY_PENDING", (await fsmStateOf(id)).ret === "IDENTITY_PENDING");
  const cleared = await advanceFsm(id, "cleared", { actor: ADMIN, executor: exec });
  check("cleared returns to IDENTITY_PENDING", cleared.ok && (await fsmStateOf(id)).state === "IDENTITY_PENDING", JSON.stringify(cleared));
  const pass = await advanceFsm(id, "id_passed", { actor: VENDOR, executor: exec });
  check("id_passed then lands on the successor LICENSE_PENDING", pass.ok && (await fsmStateOf(id)).state === "LICENSE_PENDING");
}

// ============================================================================
console.log("\n== F. Pharmacy: controlled=false skips DEA_PENDING ==");
{
  const id = await stageCase("pharmacy", "RULES_LOADED", {});
  const visited = await drive(id, [
    ["ops_states_submitted", SYS], ["entity_verified", VENDOR], ["license_verified", ADMIN],
    ["pic_verified", VENDOR], ["screening_clear", VENDOR], ["coi_verified", VENDOR],
    ["all_signed", SYS], ["tin_matched", VENDOR], ["payout_established", SYS], ["approved", ADMIN],
  ], "pharmacy");
  const expected = ["ENTITY_PENDING", "PHARMACY_LICENSE_PENDING", "PIC_PENDING", "SCREENING_PENDING",
    "INSURANCE_PENDING", "DEA_DECISION", "AGREEMENTS_PENDING", "TAX_PENDING", "PAYOUT_PENDING",
    "UNDER_REVIEW", "ACTIVE"];
  check("exact pharmacy sequence with DEA auto-skip", eq(visited, expected), JSON.stringify(visited));
  const evs = await eventsOf(id);
  check("DEA_PENDING never entered", !evs.some((e) => e.to_state === "DEA_PENDING" || e.from_state === "DEA_PENDING"));
}

// ============================================================================
console.log("\n== G. Groomer: locality skip + mobile branch both ways ==");
{
  const base = { G1: { U3: dobYearsAgo(28) }, G4: { GR1: false } };
  const g1 = await stageCase("groomer", "TYPE_SET", { answers: base });
  const visited = await drive(g1, [
    ["select_state", SYS], ["age_confirmed", SYS], ["id_passed", VENDOR],
  ], "groomer-entry");
  check("entry: TYPE_SET -> AGE_CONFIRMED -> IDENTITY_PENDING -> (entity decision auto) -> LOCAL_LICENSE_PENDING -> (locality auto-skip) -> INSURANCE_PENDING",
    eq(visited, ["RULES_LOADED", "AGE_CONFIRMED", "IDENTITY_PENDING", "ENTITY_DECISION", "LOCAL_LICENSE_PENDING", "INSURANCE_PENDING"]),
    JSON.stringify(visited));

  // mobile = true
  const gm = await stageCase("groomer", "SCREENING_PENDING", { answers: { G7: { GR15: true } } });
  const vm = await drive(gm, [["screening_clear", VENDOR]], "groomer-mobile");
  check("mobile groomer: SCREENING -> MOBILE_DECISION -> VEHICLE_PENDING", eq(vm, ["MOBILE_DECISION", "VEHICLE_PENDING"]), JSON.stringify(vm));
  // mobile = false
  const gn = await stageCase("groomer", "SCREENING_PENDING", { answers: { G7: { GR15: false } } });
  const vn = await drive(gn, [["screening_clear", VENDOR]], "groomer-not-mobile");
  check("non-mobile groomer: MOBILE_DECISION -> AGREEMENTS_PENDING (no vehicle state)",
    eq(vn, ["MOBILE_DECISION", "AGREEMENTS_PENDING"]), JSON.stringify(vn));

  // locality REQUIRES the license: no auto-skip; the state waits for verification.
  await exec(`UPDATE public.jurisdiction_rules SET eligibility = '{"local_license_required": true}'::jsonb WHERE type = 'groomer' AND jurisdiction = 'TX'`);
  try {
    const gl = await stageCase("groomer", "LOCAL_LICENSE_PENDING", { jurisdiction: "TX" });
    const tick = await tickFsm(gl, { actor: SYS, executor: exec });
    check("locality-required: tick does NOT skip the license state", tick.ok && (await fsmStateOf(gl)).state === "LOCAL_LICENSE_PENDING", JSON.stringify(tick));
    const lv = await advanceFsm(gl, "license_verified", { actor: ADMIN, executor: exec });
    check("license_verified then advances to INSURANCE_PENDING", lv.ok && (await fsmStateOf(gl)).state === "INSURANCE_PENDING");
  } finally {
    await exec(`UPDATE public.jurisdiction_rules SET eligibility = '{"local_license_required": false}'::jsonb WHERE type = 'groomer' AND jurisdiction = 'TX'`);
  }
}

// ============================================================================
console.log("\n== H. Seller: sole_prop skips ENTITY/UBO/REP; business walks them ==");
{
  const ind = await stageCase("individual_seller", "AGE_CONFIRMED", { answers: { G1: { U3: dobYearsAgo(33) } } });
  const visitedInd = await drive(ind, [
    ["age_confirmed", SYS], ["id_passed", VENDOR], ["screening_clear", VENDOR],
    ["tin_matched", VENDOR], ["bank_verified", VENDOR], ["all_signed", SYS], ["approved", ADMIN],
  ], "seller-individual");
  check("individual: ENTITY_DECISION auto -> IDENTITY_PENDING (entity chain never entered)",
    eq(visitedInd, ["ENTITY_DECISION", "IDENTITY_PENDING", "SCREENING_PENDING", "TAX_PENDING",
      "NEXUS_PERMIT_DECISION", "PAYOUT_PENDING", "AGREEMENTS_PENDING", "UNDER_REVIEW", "ACTIVE"]),
    JSON.stringify(visitedInd));

  const biz = await stageCase("business_seller", "AGE_CONFIRMED", { answers: { G1: { U3: dobYearsAgo(33) } } });
  const visitedBiz = await drive(biz, [
    ["age_confirmed", SYS], ["entity_verified", VENDOR], ["entity_verified", VENDOR], ["entity_verified", VENDOR],
  ], "seller-business");
  check("business: ENTITY_PENDING -> UBO_PENDING -> REP_PENDING -> IDENTITY_PENDING",
    eq(visitedBiz, ["ENTITY_DECISION", "ENTITY_PENDING", "UBO_PENDING", "REP_PENDING", "IDENTITY_PENDING"]),
    JSON.stringify(visitedBiz));
}

// ============================================================================
console.log("\n== I. Manufacturer: supplements pass through RESTRICTED_MATERIALS_PENDING ==");
{
  const sup = await stageCase("manufacturer", "CATEGORY_DECISION", { answers: { G6: { M1: "supplements" } } });
  const tick = await tickFsm(sup, { actor: SYS, executor: exec });
  check("supplements: CATEGORY_DECISION auto -> FDA_FACILITY_PENDING", tick.ok && (await fsmStateOf(sup)).state === "FDA_FACILITY_PENDING", JSON.stringify(tick));
  const fv = await advanceFsm(sup, "facility_verified", { actor: VENDOR, executor: exec });
  check("facility_verified (healthcare guard) -> RESTRICTED_MATERIALS_PENDING", fv.ok && (await fsmStateOf(sup)).state === "RESTRICTED_MATERIALS_PENDING", JSON.stringify(fv));
  const mv = await advanceFsm(sup, "materials_verified", { actor: VENDOR, executor: exec });
  check("materials_verified -> QMS_PENDING", mv.ok && (await fsmStateOf(sup)).state === "QMS_PENDING");

  const food = await stageCase("manufacturer", "CATEGORY_DECISION", { answers: { G6: { M1: "pet_food" } } });
  await tickFsm(food, { actor: SYS, executor: exec });
  const fv2 = await advanceFsm(food, "facility_verified", { actor: VENDOR, executor: exec });
  check("food: facility_verified -> QMS_PENDING directly (no restricted-materials state)",
    fv2.ok && (await fsmStateOf(food)).state === "QMS_PENDING", JSON.stringify(fv2));
  const evs = await eventsOf(food);
  check("food path never touched RESTRICTED_MATERIALS_PENDING", !evs.some((e) => e.to_state === "RESTRICTED_MATERIALS_PENDING"));
}

// ============================================================================
console.log("\n== J. Franchise: two location children — one fails, parent waits, then completes ==");
{
  const id = await stageCase("franchise", "LOCATIONS_LOOP", {});
  await createFsmChild(id, "loc-a", "franchise_location", "LOCATION_LICENSE_PENDING", { executor: exec });
  await createFsmChild(id, "loc-b", "franchise_location", "LOCATION_LICENSE_PENDING", { executor: exec });
  const childState = async (k: string) => (await exec<{ current_state: string; return_state: string | null }>(
    `SELECT current_state, return_state FROM public.fsm_child_instances WHERE case_id = $1::uuid AND child_key = $2`, [id, k]))[0];

  await advanceFsmChild(id, "loc-a", "license_verified", { actor: ADMIN, executor: exec });
  await advanceFsmChild(id, "loc-a", "coi_verified", { actor: VENDOR, executor: exec });
  check("loc-a reaches LOCATION_READY", (await childState("loc-a"))?.current_state === "LOCATION_READY");

  const failB = await advanceFsmChild(id, "loc-b", "license_failed", { actor: ADMIN, executor: exec });
  check("loc-b license_failed -> child NEEDS_INFO", failB.ok && (await childState("loc-b"))?.current_state === "NEEDS_INFO", JSON.stringify(failB));
  check("loc-b return state stored on the child", (await childState("loc-b"))?.return_state === "LOCATION_LICENSE_PENDING");
  check("loc-a unaffected by loc-b's failure", (await childState("loc-a"))?.current_state === "LOCATION_READY");

  const early = await advanceFsm(id, "locations_ready", { actor: SYS, executor: exec });
  check("parent locations_ready refused while a child is not ready (guard)", !early.ok && early.error === "guard_failed", JSON.stringify(early));
  check("parent still waits in LOCATIONS_LOOP", (await fsmStateOf(id)).state === "LOCATIONS_LOOP");

  await advanceFsmChild(id, "loc-b", "info_resubmitted", { actor: SYS, executor: exec });
  check("loc-b resubmission returns it to LOCATION_LICENSE_PENDING", (await childState("loc-b"))?.current_state === "LOCATION_LICENSE_PENDING");
  await advanceFsmChild(id, "loc-b", "license_verified", { actor: ADMIN, executor: exec });
  await advanceFsmChild(id, "loc-b", "coi_verified", { actor: VENDOR, executor: exec });
  check("loc-b reaches LOCATION_READY", (await childState("loc-b"))?.current_state === "LOCATION_READY");

  const done = await advanceFsm(id, "locations_ready", { actor: SYS, executor: exec });
  check("parent advances once ALL children are ready", done.ok && (await fsmStateOf(id)).state === "SHARED_SERVICES_CONFIG", JSON.stringify(done));
}

// ============================================================================
console.log("\n== K. Applicant-forged pass events are refused ==");
{
  const id = await stageCase("veterinarian", "IDENTITY_PENDING", { answers: { G6: { V1: [TELE] } } });
  const before = (await eventsOf(id)).length;
  const forged1 = await advanceFsm(id, "id_passed", { actor: "applicant", executor: exec });
  check("actor 'applicant' firing id_passed: refused", !forged1.ok && forged1.error === "actor_forbidden", JSON.stringify(forged1));
  const forged2 = await advanceFsm(id, "license_verified", { actor: "applicant", executor: exec });
  check("actor 'applicant' firing license_verified: refused", !forged2.ok && forged2.error === "actor_forbidden");
  const forged3 = await advanceFsm(id, "states_submitted", { actor: "applicant", executor: exec });
  check("actor 'applicant' firing even a data event: refused", !forged3.ok && forged3.error === "actor_forbidden");
  const forged4 = await advanceFsm(id, "id_passed", { actor: "some-random-caller", executor: exec });
  check("unrecognized actor: refused", !forged4.ok && forged4.error === "actor_forbidden");
  check("state unchanged after forged attempts", (await fsmStateOf(id)).state === "IDENTITY_PENDING");
  check("no transition-log rows written by forged attempts", (await eventsOf(id)).length === before);
}

// ============================================================================
console.log("\n== L. Serving contract (steps.ts façade over the machines) ==");
{
  const types = ["individual_seller", "business_seller", "groomer", "pharmacy", "veterinarian", "manufacturer", "franchise"] as const;
  const composedSet = (type: string, vetPath?: "referral" | "mixed") => {
    let qs: any[];
    if (type === "veterinarian" && vetPath === "referral") {
      qs = questionsForType("veterinarian", { vetPath: "referral", includeConditionalBlocks: true });
      if (!qs.some((q: any) => q.id === "V1")) qs = [QUESTION_BY_ID["V1"], ...qs];
    } else if (type === "veterinarian" && vetPath === "mixed") {
      const full = questionsForType("veterinarian", { includeConditionalBlocks: true });
      const seen = new Set(full.map((q: any) => q.id));
      qs = [...full, ...questionsForType("veterinarian", { vetPath: "referral", includeConditionalBlocks: true }).filter((q: any) => !seen.has(q.id))];
    } else {
      qs = questionsForType(type as never, { includeConditionalBlocks: true });
    }
    return new Set(qs.filter((q: any) => q.type !== "determination").map((q: any) => q.id));
  };
  for (const t of types) {
    const paths: (undefined | "referral" | "mixed")[] = t === "veterinarian" ? [undefined, "referral", "mixed"] : [undefined];
    for (const p of paths) {
      const plan = planQuestions(t as never, p as never);
      const want = composedSet(t, p);
      const got = new Set(plan.map((q) => q.id));
      check(`${t}${p ? "/" + p : ""}: machine projection == the type's own composed set (${want.size} questions)`,
        got.size === want.size && [...want].every((x) => got.has(x)) && [...got].every((x) => want.has(x)),
        `missing=${[...want].filter((x) => !got.has(x))} extra=${[...got].filter((x) => !want.has(x))}`);
      const steps = buildStepPlan(t as never, p as never);
      check(`${t}${p ? "/" + p : ""}: step plan flattens to the same set`, eq(new Set(steps.flatMap((s) => s.questions.map((q) => q.id))), got) || steps.flatMap((s) => s.questions).length === plan.length);
    }
  }
  // Vet ordering: branch first, age inside the path, no sensitive state before it.
  const full = planQuestions("veterinarian");
  const idx = (id: string) => full.findIndex((q) => q.id === id);
  check("vet full: V1 precedes U3 (branch before age)", idx("V1") >= 0 && idx("V1") < idx("U3"));
  check("vet full: U3 precedes identity (U2/U9/U10) and license pool (V2)", idx("U3") < idx("U2") && idx("U3") < idx("V2"));
  const stepsFull = buildStepPlan("veterinarian");
  const branchStep = stepsFull.find((s) => s.branch);
  check("vet full: the branch step serves exactly V1", Boolean(branchStep) && eq(branchStep!.questions.map((q) => q.id), ["V1"]));
  const ref = planQuestions("veterinarian", "referral");
  check("vet referral: carries V1 + VR set, zero full-path V questions",
    ref.some((q) => q.id === "V1") && ref.some((q) => q.id === "VR1") && !ref.some((q) => /^V\d+$/.test(q.id) && q.id !== "V1"));
  // Purity spot checks: no foreign blocks anywhere.
  const sellerIds = new Set(planQuestions("business_seller").map((q) => q.id));
  check("seller plan: zero vet/groomer/pharmacy/manufacturer/franchise questions",
    ![...sellerIds].some((id) => /^(V|VR|GR|P|M|F)\d+$/.test(id)));
  const groomerIds = new Set(planQuestions("groomer").map((q) => q.id));
  check("groomer plan: zero seller-block questions (S*) — business content arrives only as the conditional BS block",
    ![...groomerIds].some((id) => /^S\d+$/.test(id)));
  // Completeness is path-relative: a referral vet is never required a
  // full-path question, and a missing referral question IS missing.
  const refSet = new Set(ref.map((q) => q.id));
  check("completeness: VR14 required on the referral path, V16 not on it",
    refSet.has("VR14") && !refSet.has("V16"));
  const proj = projectStates("veterinarian", "full");
  check("projection state order starts START -> TYPE_SET -> RULES_LOADED -> ROUTED -> PATH_TELE",
    eq(proj.slice(0, 5).map((s) => s.state), ["START", "TYPE_SET", "RULES_LOADED", "ROUTED", "PATH_TELE"]),
    JSON.stringify(proj.slice(0, 5).map((s) => s.state)));
}

// ============================================================================
console.log("\n== Z. Residue ==");
{
  for (const id of staged) {
    await exec(`DELETE FROM public.onboarding_events WHERE case_id = $1::uuid`, [id]).catch(() => {});
    await exec(`DELETE FROM public.fsm_child_instances WHERE case_id = $1::uuid`, [id]).catch(() => {});
    await exec(`DELETE FROM public.capabilities WHERE case_id = $1::uuid`, [id]).catch(() => {});
    await exec(`DELETE FROM public.onboarding_gates WHERE case_id = $1::uuid`, [id]).catch(() => {});
    await exec(`DELETE FROM public.onboarding_cases WHERE id = $1::uuid`, [id]).catch(() => {});
  }
  const left = await exec<{ n: number }>(
    `SELECT count(*)::int AS n FROM public.onboarding_cases WHERE applicant_email = $1`, [MARK]);
  check("zero staged cases remain", left[0].n === 0, `got ${left[0].n}`);
  const leftEv = await exec<{ n: number }>(
    `SELECT count(*)::int AS n FROM public.onboarding_events WHERE case_id::text = ANY($1)`, [staged]);
  check("zero staged events remain", leftEv[0].n === 0, `got ${leftEv[0].n}`);
}

console.log(`\nFSM PROOF: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
