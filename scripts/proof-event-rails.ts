// ---------------------------------------------------------------------------
// PROOF — event rails I-1, Tier 2: the drain's TypeScript, end to end.
//
// Tier 1 (scripts/proof-event-rails-sql.py) proves the producers, the
// envelope, and every drain SQL statement shape against the REAL
// database inside a rolled-back transaction. Direct pg connections
// from this machine are intercepted by the egress path (the pooler
// answers the SSLRequest with a proxy byte, not 'S'/'N'), so this tier
// drives the REAL drainOutbox / emitEvent / consumers code against an
// in-memory PgExecutor that implements the exact statements the lib
// issues — matched on their text, so any drift between the lib's SQL
// and this executor fails loudly instead of passing silently.
//
//   bun scripts/proof-event-rails.ts      (or compile + node)
// ---------------------------------------------------------------------------

import { drainOutbox, MAX_DELIVERY_ATTEMPTS, BACKOFF_MS } from "../src/lib/events/drain";
import { auditMetricsConsumer, type EventConsumer } from "../src/lib/events/consumers";
import { emitEvent, aggregateIdFor, type PgExecutor } from "../src/lib/events/envelope";
import type { EventEnvelope } from "../src/lib/events/envelope";

const MASTER = "b2a3b20c-9816-5518-92db-f9395c063acd";
let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
}

// --- In-memory executor -----------------------------------------------------
interface OutboxRow {
  id: string; tenant_id: string; event_type: string;
  payload: Record<string, unknown>; attempts: number;
  status: string; available_at: number; processed_at: number | null;
  last_error: string | null; created_at: number;
}
interface ConsRow {
  tenant_id: string; event_id: string; consumer: string; status: string;
  attempts: number; last_error: string | null; detail: unknown; consumed_at: number | null;
}

class FakeDb implements PgExecutor {
  outbox: OutboxRow[] = [];
  consumptions: ConsRow[] = [];
  private seq = 0;

  async query(text: string, params: any[] = []): Promise<{ rows: any[] }> {
    const sql = text.replace(/\s+/g, " ");
    if (sql.includes("INSERT INTO public.commerce_outbox_events")) {
      const [id, tenant_id, , , event_type, payloadJson] = params;
      this.outbox.push({
        id, tenant_id, event_type, payload: JSON.parse(payloadJson as string),
        attempts: 0, status: "pending", available_at: Date.now(),
        processed_at: null, last_error: null, created_at: this.seq++,
      });
      return { rows: [] };
    }
    if (sql.includes("publishing lease expired")) {
      const hit = this.outbox.filter((r) => r.status === "publishing" && r.available_at < Date.now());
      for (const r of hit) { r.status = "failed"; r.available_at = Date.now(); }
      return { rows: hit.map((r) => ({ id: r.id })) };
    }
    if (sql.includes("FOR UPDATE SKIP LOCKED")) {
      const [limit, leaseIso] = params as [number, string];
      const due = this.outbox
        .filter((r) => (r.status === "pending" || r.status === "failed") && r.available_at <= Date.now())
        .sort((a, b) => a.created_at - b.created_at)
        .slice(0, limit);
      for (const r of due) { r.status = "publishing"; r.available_at = Date.parse(leaseIso as string); }
      return { rows: due.map((r) => ({ id: r.id, tenant_id: r.tenant_id, event_type: r.event_type, payload: r.payload, attempts: r.attempts })) };
    }
    if (sql.includes("INSERT INTO public.commerce_event_consumptions")) {
      const [tenant_id, event_id, consumer, status, last_error, detail] = params;
      const existing = this.consumptions.find((c) => c.event_id === event_id && c.consumer === consumer);
      if (existing) {
        existing.attempts += 1; existing.status = status; existing.last_error = last_error;
        existing.detail = JSON.parse(detail as string);
        if (status === "consumed") existing.consumed_at = Date.now();
      } else {
        this.consumptions.push({
          tenant_id, event_id, consumer, status, attempts: 1, last_error,
          detail: JSON.parse(detail as string), consumed_at: status === "consumed" ? Date.now() : null,
        });
      }
      return { rows: [] };
    }
    if (sql.includes("status = 'dead_letter'")) {
      const [id, attempts, error] = params;
      const r = this.outbox.find((x) => x.id === id)!;
      r.status = "dead_letter"; r.attempts = attempts; r.last_error = error;
      return { rows: [] };
    }
    if (sql.includes("status = 'failed', attempts = $2")) {
      const [id, attempts, error, availableIso] = params;
      const r = this.outbox.find((x) => x.id === id)!;
      r.status = "failed"; r.attempts = attempts; r.last_error = error;
      r.available_at = Date.parse(availableIso as string);
      return { rows: [] };
    }
    if (sql.includes("status = 'published'")) {
      const [id] = params;
      const r = this.outbox.find((x) => x.id === id)!;
      r.status = "published"; r.processed_at = Date.now(); r.last_error = null;
      return { rows: [] };
    }
    throw new Error(`FakeDb: unrecognized statement — ${sql.slice(0, 120)}`);
  }
}

// --- Proof ------------------------------------------------------------------
async function main() {
  // Cross-tier consistency: the TS derivation must equal what the real
  // SQL producer derived in Tier 1 for the same subject.
  check("aggregateIdFor matches the SQL producer (Tier 1 value)",
    aggregateIdFor("order", "proof-slug-order-1") === "11c3d00f-ac5d-be16-f2bf-c4bf98459ba5",
    aggregateIdFor("order", "proof-slug-order-1"));

  const db = new FakeDb();
  const seed: Array<[string, string, string, string]> = [
    // [type, producedBy, subjectType, subjectId]
    ["m1.pet.created", "M1", "pet", "dog-1"],
    ["m2.order.placed", "M2", "order", "order-uuid-1"],
    ["m2.order.placed", "M2", "order", "proof-slug-order-1"],
    ["m3.payment.captured", "M3", "payment", "pay-1"],
    ["m3.payment.captured", "M3", "payment", "pay-2"],
    ["m1.appointment.created", "M1", "appointment", "appt-1"],
    ["m1.appointment.created", "M1", "appointment", "appt-2"],
    ["m1.appointment.completed", "M1", "appointment", "appt-1"],
    ["m1.appointment.cancelled", "M1", "appointment", "appt-2"],
  ];
  for (const [type, producedBy, subjectType, subjectId] of seed) {
    await emitEvent(db, { type, producedBy, tenantId: MASTER, subjectType, subjectId, data: { proof: true } });
  }
  check("emitEvent seeded 9 outbox rows", db.outbox.length === 9);

  const broadcasts: { channel: string; type: string }[] = [];
  const alerts: { type: string; error: string }[] = [];
  const failing: EventConsumer = {
    name: "proof.failing",
    subscribesTo: ["m2.order.placed"],
    async handle() { throw new Error("proof consumer failure"); },
  };
  const deps = {
    broadcast: async (channel: string, envelope: EventEnvelope) => { broadcasts.push({ channel, type: envelope.type }); },
    consumers: [auditMetricsConsumer, failing],
    alert: (envelope: EventEnvelope, error: string) => { alerts.push({ type: envelope.type, error }); },
  };

  const s1 = await drainOutbox(db, deps);
  check("drain #1: 9 claimed, 7 published, 2 retried, 0 dead-lettered",
    s1.claimed === 9 && s1.published === 7 && s1.retried === 2 && s1.deadLettered === 0, JSON.stringify(s1));
  check("broadcasts: 35 channel deliveries incl. admin + platform",
    broadcasts.length === 35 && broadcasts.some((b) => b.channel.endsWith(":admin")) &&
    broadcasts.some((b) => b.channel === "aapawz:platform:events"), `${broadcasts.length}`);
  const auditRows = db.consumptions.filter((c) => c.consumer === "m7.audit-metrics" && c.status === "consumed");
  const failRows = db.consumptions.filter((c) => c.consumer === "proof.failing" && c.status === "failed");
  check("audit consumer recorded all 9 consumptions", auditRows.length === 9);
  check("failing consumer recorded 2 failures", failRows.length === 2);
  const failedOrder = db.outbox.find((r) => r.event_type === "m2.order.placed" && r.status === "failed")!;
  const backoff1 = failedOrder.available_at - Date.now();
  check("first failure: attempts=1, backoff ≈ 1s (§9.4 step 1)",
    failedOrder.attempts === 1 && backoff1 > 0 && backoff1 <= BACKOFF_MS[0], `${Math.round(backoff1)}ms`);

  // Idempotent redelivery of an already-published event.
  const payRow = db.outbox.find((r) => r.event_type === "m3.payment.captured")!;
  payRow.status = "pending"; payRow.available_at = Date.now() - 1000;
  const s2 = await drainOutbox(db, deps);
  check("drain #2: redelivery publishes again", s2.published === 1, JSON.stringify(s2));
  const payCons = db.consumptions.filter((c) => c.event_id === payRow.id && c.consumer === "m7.audit-metrics");
  check("consumption idempotent: still ONE row, attempts=2",
    payCons.length === 1 && payCons[0].attempts === 2, JSON.stringify(payCons.map((c) => c.attempts)));

  // Retry loop → dead-letter, observing the backoff ladder.
  let secondBackoff = 0;
  for (let i = 0; i < 8; i++) {
    for (const r of db.outbox) if (r.status === "failed") r.available_at = Date.now() - 1000;
    await drainOutbox(db, deps);
    const f = db.outbox.find((r) => r.event_type === "m2.order.placed" && r.status === "failed");
    if (f && i === 0) secondBackoff = f.available_at - Date.now();
    if (db.outbox.filter((r) => r.status === "dead_letter").length === 2) break;
  }
  check("second failure backoff ≈ 10s (§9.4 step 2)", secondBackoff > 5_000 && secondBackoff <= BACKOFF_MS[1], `${Math.round(secondBackoff)}ms`);
  const dl = db.outbox.filter((r) => r.status === "dead_letter");
  check("both order events dead-lettered", dl.length === 2);
  check(`dead-letter attempts = ${MAX_DELIVERY_ATTEMPTS} (initial + 5 retries)`,
    dl.every((r) => r.attempts === MAX_DELIVERY_ATTEMPTS), dl.map((r) => r.attempts).join(","));
  check("dead-letter last_error names the failing consumer",
    dl.every((r) => String(r.last_error).includes("proof.failing")));
  check("alert hook fired exactly twice (once per dead-letter)",
    alerts.length === 2 && alerts.every((a) => a.type === "m2.order.placed"), JSON.stringify(alerts));

  console.log(failures === 0 ? "\nPROOF COMPLETE: ALL CHECKS PASSED" : `\nPROOF FAILED: ${failures} check(s) failed`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
