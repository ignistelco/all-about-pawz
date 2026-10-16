// ---------------------------------------------------------------------------
// The §1.2 Event Registry (portals.md Layer 1) as data — all 60 events,
// transcribed from the owner's document: producer module, subscriber
// modules, ordering scope, delivery guarantee, retention. Before I-1,
// none of these names appeared anywhere in the codebase.
//
// `produced: true` marks the events whose producers are INSTALLED: the
// first six by migration 20261078 (I-1), plus ten lifecycle events by
// migration 20261081 (appointment confirmed / status updates, order
// acknowledged / shipped / delivered / cancelled, listing created,
// seller onboarding completed / rejected, seller suspended), plus
// m3.payout.completed emitted by the seller payout executor — 17 of 60.
// The other 43 are registered — named, routed, channel-mapped — with
// producers landing in later slices; a registered-but-unproduced event
// is a checklist entry, not a claim.
// ---------------------------------------------------------------------------

export type DeliveryGuarantee = "exactly-once" | "at-least-once";

export interface RegistryEvent {
  type: string;
  producedBy: string;
  subscribers: string[];
  ordering: string;
  delivery: DeliveryGuarantee;
  retention: string;
  produced: boolean;
}

const E = (
  type: string,
  producedBy: string,
  subscribers: string[],
  ordering: string,
  delivery: DeliveryGuarantee,
  retention = "7y",
  produced = false,
): RegistryEvent => ({ type, producedBy, subscribers, ordering, delivery, retention, produced });

export const EVENT_REGISTRY: RegistryEvent[] = [
  // M1 — CRM
  E("m1.customer.created", "M1", ["M3", "M7", "M9", "M10"], "per-tenant", "at-least-once"),
  E("m1.customer.updated", "M1", ["M3", "M7", "M9"], "per-tenant", "at-least-once"),
  E("m1.customer.merged", "M1", ["M3", "M7", "M9"], "per-tenant", "exactly-once"),
  E("m1.pet.created", "M1", ["M11", "M7"], "per-tenant", "at-least-once", "7y", true),
  E("m1.pet.updated", "M1", ["M11", "M7"], "per-tenant", "at-least-once"),
  E("m1.appointment.created", "M1", ["M7", "M8", "M9"], "per-tenant", "exactly-once", "7y", true),
  E("m1.appointment.confirmed", "M1", ["M7", "M8", "M9"], "per-tenant", "at-least-once", "7y", true),
  E("m1.appointment.completed", "M1", ["M3", "M7", "M8", "M9"], "per-tenant", "exactly-once", "7y", true),
  E("m1.appointment.cancelled", "M1", ["M3", "M7", "M8", "M9"], "per-tenant", "exactly-once", "7y", true),
  E("m1.note.added", "M1", ["M8", "M13"], "per-tenant", "at-least-once"),
  // M2 — Orders
  E("m2.order.placed", "M2", ["M1", "M3", "M7", "M9", "M10", "M13"], "per-order", "exactly-once", "7y", true),
  E("m2.order.acknowledged", "M2", ["M7", "M9", "M10"], "per-order", "at-least-once", "7y", true),
  E("m2.order.shipped", "M2", ["M3", "M7", "M9", "M10"], "per-order", "exactly-once", "7y", true),
  E("m2.order.delivered", "M2", ["M3", "M7", "M9", "M10"], "per-order", "at-least-once", "7y", true),
  E("m2.order.cancelled", "M2", ["M1", "M3", "M7", "M9", "M10"], "per-order", "exactly-once", "7y", true),
  E("m2.listing.created", "M2", ["M7", "M10", "M13"], "per-tenant", "at-least-once", "7y", true),
  E("m2.listing.suppressed", "M2", ["M10", "M13"], "per-tenant", "exactly-once"),
  E("m2.inventory.adjusted", "M2", ["M7", "M10"], "per-sku", "at-least-once"),
  E("m2.inventory.low_stock", "M2", ["M7", "M10"], "per-sku", "at-least-once", "90d"),
  // M3 — Payments
  E("m3.payment.captured", "M3", ["M1", "M2", "M7", "M9", "M10"], "per-transaction", "exactly-once", "7y", true),
  E("m3.refund.issued", "M3", ["M1", "M2", "M7", "M9", "M10"], "per-transaction", "exactly-once"),
  E("m3.payout.completed", "M3", ["M7", "M10"], "per-payout", "exactly-once", "7y", true),
  E("m3.chargeback.opened", "M3", ["M2", "M7", "M10", "M13"], "per-dispute", "exactly-once"),
  E("m3.chargeback.resolved", "M3", ["M2", "M7", "M10", "M13"], "per-dispute", "exactly-once"),
  // M4 — Org / Identity
  E("m4.user.created", "M4", ["M1", "M6", "M8"], "per-tenant", "exactly-once"),
  E("m4.user.role_changed", "M4", ["M6", "M8", "M13"], "per-tenant", "exactly-once"),
  E("m4.location.created", "M4", ["M2", "M7"], "per-tenant", "at-least-once"),
  E("m4.location.switched", "M4", ["all portals"], "per-session", "at-least-once", "90d"),
  // M5 — Policies / CMS
  E("m5.policy.published", "M5", ["all four portals", "M13"], "global", "exactly-once", "forever"),
  E("m5.policy.accepted", "M5", ["M13"], "per-actor", "exactly-once"),
  E("m5.waiver.signed", "M5", ["M1", "M11"], "per-subject", "exactly-once"),
  // M6 — Staff
  E("m6.shift.assigned", "M6", ["M8", "M3"], "per-shift", "at-least-once"),
  E("m6.clock.in", "M6", ["M3", "M7", "M8"], "per-employee", "exactly-once"),
  E("m6.clock.out", "M6", ["M3", "M7", "M8"], "per-employee", "exactly-once"),
  // M7 — Metrics
  E("m7.report.generated", "M7", ["M9", "M10"], "per-report", "at-least-once", "90d"),
  // M8 — Employee ops
  E("m8.status.updated", "M8", ["M1", "M7", "M9"], "per-appointment", "at-least-once", "7y", true),
  E("m8.incident.reported", "M8", ["M1", "M13"], "per-incident", "exactly-once"),
  // M9 — Customer portal
  E("m9.review.posted", "M9", ["M2", "M7", "M13"], "per-review", "exactly-once"),
  E("m9.message.sent", "M9", ["M1"], "per-thread", "at-least-once"),
  E("m9.order.returned", "M9", ["M2", "M3", "M7", "M10"], "per-order", "exactly-once"),
  // M10 — Seller
  E("m10.onboarding.completed", "M10", ["M1", "M13"], "per-seller", "exactly-once", "7y", true),
  E("m10.onboarding.rejected", "M10", ["M1", "M13"], "per-seller", "exactly-once", "7y", true),
  E("m10.violation.opened", "M10", ["M13"], "per-seller", "exactly-once"),
  E("m10.appeal.filed", "M10", ["M13"], "per-seller", "exactly-once"),
  E("m10.seller.suspended", "M10", ["M1", "M2", "M3", "M7", "M13"], "per-seller", "exactly-once", "7y", true),
  // M11 — Telemedicine
  E("m11.consultation.started", "M11", ["M1", "M3", "M7"], "per-consult", "exactly-once"),
  E("m11.consultation.ended", "M11", ["M1", "M3", "M7", "M9"], "per-consult", "exactly-once"),
  E("m11.prescription.written", "M11", ["M3", "M14"], "per-rx", "exactly-once"),
  E("m11.prescription.filled", "M11", ["M3", "M9", "M14"], "per-rx", "exactly-once"),
  E("m11.referral.created", "M11", ["M1", "M7"], "per-referral", "at-least-once"),
  E("m11.triage.session_started", "M11", ["M12"], "per-session", "at-least-once", "90d"),
  // M12 — Learning
  E("m12.learner.enrolled", "M12", ["M9", "M7"], "per-learner", "exactly-once"),
  E("m12.lesson.completed", "M12", ["M7", "M9"], "per-learner", "at-least-once"),
  E("m12.assignment.submitted", "M12", ["M7", "M9"], "per-learner", "exactly-once"),
  E("m12.credential.issued", "M12", ["M7", "M9"], "per-learner", "exactly-once", "forever"),
  // M13 — Enforcement
  E("m13.violation.confirmed", "M13", ["M10", "M11"], "per-violation", "exactly-once"),
  E("m13.policy.evaluated", "M13", ["all modules"], "per-evaluation", "at-least-once"),
  // M14 — Rx routing
  E("m14.rx.routed", "M14", ["M11", "M3"], "per-rx", "exactly-once"),
  E("m14.rx.dispensed", "M14", ["M11", "M3", "M9"], "per-rx", "exactly-once"),
  E("m14.rx.delivered", "M14", ["M9"], "per-rx", "at-least-once"),
];

export const registryByType = new Map(EVENT_REGISTRY.map((e) => [e.type, e]));

export const PRODUCED_EVENT_TYPES = EVENT_REGISTRY.filter((e) => e.produced).map((e) => e.type);
