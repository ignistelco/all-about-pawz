// ---------------------------------------------------------------------------
// The seven commitment lenses (M2, DOCX §7.3 / §3.3) — the ONLY way a
// commitment row is rendered to an audience.
//
// One row, seven words, seven field sets. The lens rows live in the
// database (platform_lens_labels + platform_lens_fields, seeded by M1 +
// migration 20261186); this module reads them and projects a commitment
// through them. It never invents a state word or a field: a hidden field
// is ABSENT from the projected payload (not nulled — absence is the
// proof), a masked field carries a summary only, and a shown field
// carries the full value or null when no such fact is recorded live.
//
// Field-presence rule (documented, because it is the acceptance test):
//   shown  → key always present (null = no such fact recorded live;
//            margin/cost, provider pay and card last-4 have no live
//            per-commitment source column, so they project null);
//   masked → key present only when there is something to summarise
//            (a handling alert on file, notes on file; the audit summary
//            is always present because a count of zero is a summary);
//   hidden → key absent, always.
// State words come from the lens label rows, never from the archived
// per-page maps (APPOINTMENT_STATUS_DISPLAY, mapAppointmentStatus, the
// admin STATUS_MAP stay archived with their M4 markers — this module
// does not import them).
//
// There is NO 'confirmed' state in this module, on purpose (DOCX §3.2:
// confirmed is a flag, not a state). A vet confirm stamps
// confirmed_by_vet_at while the status stays booked: the projection
// carries confirmedByVetAt as a separate FACT alongside the scheduled
// word, never as a state word. Legacy 'confirmed' values normalise to
// the scheduled word, as do 'assigned' and the derived 'waiting_checkin';
// 'hold'/'deposit_paid' normalise to held (deposit_paid is a money fact,
// DOCX §3.2); 'rescheduled' is an event, so it renders the scheduled
// word (the state it landed on is whatever the reschedule wrote next).
// ---------------------------------------------------------------------------

export const LENS_AUDIENCES = [
  "owner",
  "provider",
  "operator",
  "manager",
  "platform",
  "partner",
  "agent",
] as const;
export type LensAudience = (typeof LENS_AUDIENCES)[number];

export const LENS_FIELD_PATHS = [
  "when_where",
  "pet_breed_coat",
  "handling_alert",
  "price_balance",
  "margin_cost",
  "provider_pay",
  "card_last4",
  "internal_notes",
  "audit_trail",
  "customer_other_visits",
] as const;
export type LensFieldPath = (typeof LENS_FIELD_PATHS)[number];

export type LensVisibility = "shown" | "masked" | "hidden";

// Canonical machine states the lens labels are keyed by. 'precheck' is
// the DOCX's 'requested' (M4 maps REQUESTED -> precheck); 'held' is the
// DOCX's held (deposit) state.
export const LENS_STATES = [
  "draft",
  "precheck",
  "held",
  "scheduled",
  "checked_in",
  "in_service",
  "ready",
  "completed",
  "cancelled",
  "no_show",
  "expired",
] as const;

// --- Fallbacks: byte-mirrors of migration 20261186. Used ONLY when the
// lens tables cannot be read (DB down, empty seed) so surfaces keep
// serving the same words and field sets; the DB rows win whenever they
// load. If a seed changes, this table must change with it.
export const FALLBACK_LABELS: Record<string, Record<string, string>> = {
  owner: {
    draft: "Draft", precheck: "Requested", held: "Booked", scheduled: "Booked",
    checked_in: "We've got {pet}", in_service: "In progress",
    ready: "Ready for pickup", completed: "Completed", cancelled: "Cancelled",
    no_show: "Missed", expired: "Expired",
  },
  provider: {
    draft: "—", precheck: "—", held: "—", scheduled: "{time} {pet}",
    checked_in: "Here — start", in_service: "Bath / Dry / Trim / Nails",
    ready: "Done — note + photo", completed: "Done", cancelled: "Cancelled",
    no_show: "—", expired: "—",
  },
  operator: {
    draft: "Draft", precheck: "Requested", held: "Booked", scheduled: "Booked",
    checked_in: "Checked in {time}", in_service: "In service",
    ready: "Ready — call owner", completed: "Completed", cancelled: "Cancelled",
    no_show: "No-show", expired: "Expired",
  },
  manager: {
    draft: "Draft", precheck: "Requested", held: "Booked", scheduled: "Booked",
    checked_in: "Checked in", in_service: "In service", ready: "Ready",
    completed: "Completed", cancelled: "Cancelled",
    no_show: "No-show ({count} this month)", expired: "Expired",
  },
  platform: {
    draft: "draft", precheck: "precheck", held: "held", scheduled: "scheduled",
    checked_in: "checked_in", in_service: "in_service", ready: "ready",
    completed: "completed", cancelled: "cancelled", no_show: "no_show",
    expired: "expired",
  },
  partner: {
    draft: "—", precheck: "—", held: "—", scheduled: "—", checked_in: "—",
    in_service: "—", ready: "—", completed: "—", cancelled: "—",
    no_show: "—", expired: "—",
  },
  // Agent fallback = owner's words; the principal's lens wins when known.
  agent: {
    draft: "Draft", precheck: "Requested", held: "Booked", scheduled: "Booked",
    checked_in: "We've got {pet}", in_service: "In progress",
    ready: "Ready for pickup", completed: "Completed", cancelled: "Cancelled",
    no_show: "Missed", expired: "Expired",
  },
};

// DOCX §3.3 matrix, with the ONE §7.3-forced deviation documented in the
// migration: provider price_balance is hidden (the acceptance requires
// the groomer ready payload to carry no price field), although the
// matrix cell shows ●. The provider's money view is provider_pay (own).
export const FALLBACK_FIELDS: Record<string, Record<string, LensVisibility>> = {
  owner: {
    when_where: "shown", pet_breed_coat: "shown", handling_alert: "masked",
    price_balance: "shown", margin_cost: "hidden", provider_pay: "hidden",
    card_last4: "hidden", internal_notes: "hidden", audit_trail: "hidden",
    customer_other_visits: "hidden",
  },
  provider: {
    when_where: "shown", pet_breed_coat: "shown", handling_alert: "shown",
    price_balance: "hidden", margin_cost: "hidden", provider_pay: "shown",
    card_last4: "hidden", internal_notes: "masked", audit_trail: "hidden",
    customer_other_visits: "hidden",
  },
  operator: {
    when_where: "shown", pet_breed_coat: "shown", handling_alert: "shown",
    price_balance: "shown", margin_cost: "hidden", provider_pay: "hidden",
    card_last4: "shown", internal_notes: "shown", audit_trail: "masked",
    customer_other_visits: "shown",
  },
  manager: {
    when_where: "shown", pet_breed_coat: "masked", handling_alert: "shown",
    price_balance: "shown", margin_cost: "masked", provider_pay: "shown",
    card_last4: "hidden", internal_notes: "shown", audit_trail: "shown",
    customer_other_visits: "shown",
  },
  platform: {
    when_where: "shown", pet_breed_coat: "shown", handling_alert: "shown",
    price_balance: "shown", margin_cost: "shown", provider_pay: "shown",
    card_last4: "shown", internal_notes: "shown", audit_trail: "shown",
    customer_other_visits: "shown",
  },
  partner: {
    when_where: "hidden", pet_breed_coat: "hidden", handling_alert: "hidden",
    price_balance: "hidden", margin_cost: "hidden", provider_pay: "hidden",
    card_last4: "hidden", internal_notes: "hidden", audit_trail: "hidden",
    customer_other_visits: "hidden",
  },
  agent: {
    when_where: "shown", pet_breed_coat: "shown", handling_alert: "masked",
    price_balance: "shown", margin_cost: "hidden", provider_pay: "hidden",
    card_last4: "masked", internal_notes: "hidden", audit_trail: "hidden",
    customer_other_visits: "hidden",
  },
};

export interface LensRows {
  labels: Record<string, Record<string, string>>;
  fields: Record<string, Record<string, LensVisibility>>;
}

export function lensCode(audience: string): string {
  return `commitment.${audience}`;
}

export function isLensAudience(v: any): v is LensAudience {
  return (LENS_AUDIENCES as readonly string[]).includes(String(v || ""));
}

// Raw status value -> canonical lens state. Legacy/non-state values
// normalise here and nowhere else; unknown values fall to scheduled
// (the M4 machine's default), never to an invented word.
export function normalizeLensState(raw: any): string {
  const s = String(raw || "").toUpperCase().replace(/[\s-]+/g, "_");
  switch (s) {
    case "DRAFT": return "draft";
    case "PRECHECK": case "REQUESTED": case "PENDING": case "PENDING_PAYMENT":
    case "PAYMENT_PENDING": return "precheck";
    case "HELD": case "HOLD": case "DEPOSIT_PAID": return "held";
    case "SCHEDULED": case "CONFIRMED": case "ASSIGNED": case "WAITING_CHECKIN":
    case "RESCHEDULED": case "BOOKED": return "scheduled";
    case "CHECKED_IN": case "CHECKEDIN": return "checked_in";
    case "IN_SERVICE": case "IN_PROGRESS": return "in_service";
    case "READY": case "READY_FOR_PICKUP": return "ready";
    case "COMPLETED": case "COMPLETED_CHECKOUT": case "CHECKOUT": return "completed";
    case "CANCELLED": case "CANCELED": case "CANCEL": return "cancelled";
    case "NO_SHOW": case "MISSING": return "no_show";
    case "EXPIRED": case "ABANDONED": return "expired";
    default: return "scheduled";
  }
}

function salonTime(value: any): string | null {
  const t = Date.parse(String(value || ""));
  if (!Number.isFinite(t)) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Chicago", hour: "numeric", minute: "2-digit",
      hour12: true,
    }).formatToParts(new Date(t));
    const h = parts.find((p) => p.type === "hour")?.value || "";
    const m = parts.find((p) => p.type === "minute")?.value || "";
    return h && m ? `${h}:${m}` : null;
  } catch {
    return null;
  }
}

export interface LensLabelContext {
  startsAt?: any;
  checkedInAt?: any;
  petName?: string | null;
  noShowCountThisMonth?: number | null;
}

// Substitute {time} / {pet} / {count} in a label template. A template
// whose values are missing falls back to the plain word for that
// audience+state (never a half-substituted label).
export function renderLensLabel(
  audience: string,
  state: string,
  ctx: LensLabelContext = {},
  rows?: LensRows | null,
): string {
  const aud = isLensAudience(audience) ? audience : "owner";
  const template = rows?.labels?.[aud]?.[state] ?? FALLBACK_LABELS[aud]?.[state];
  if (!template) return state;
  let out = template;
  if (out.includes("{time}")) {
    // The operator's checked-in word uses the check-in time ("Checked
    // in 10:04"); every other {time} word uses the start time (the
    // provider's scheduled word is "10:00 Luna", not the check-in time).
    const time = salonTime(state === "checked_in" ? ctx.checkedInAt || ctx.startsAt : ctx.startsAt);
    if (!time) return FALLBACK_LABELS[aud]?.[state]?.replace(/\{[^}]+\}/g, "").trim() || state;
    out = out.replace("{time}", time);
  }
  if (out.includes("{pet}")) {
    const pet = String(ctx.petName || "").trim();
    if (!pet) {
      if (aud === "owner" || aud === "agent") return "We've got your pet";
      if (aud === "provider") return "Booked";
      return out.replace("{pet}", "").replace(/\s+/g, " ").trim();
    }
    out = out.replace("{pet}", pet);
  }
  if (out.includes("{count}")) {
    out = out.replace("{count}", String(ctx.noShowCountThisMonth ?? 0));
  }
  return out;
}

// Load the lens rows from the database. Best-effort: on any failure the
// caller falls back to FALLBACK_LABELS/FALLBACK_FIELDS (same words, same
// field sets) so surfaces keep serving; a failed load never invents
// different words. Cached per process — lens rows change by migration.
let _lensRowsCache: Promise<LensRows | null> | null = null;
export function loadCommitmentLensRows(): Promise<LensRows | null> {
  if (!_lensRowsCache) {
    _lensRowsCache = (async () => {
      try {
        const { pgQuery } = await import("@/lib/pg");
        const [labels, fields] = await Promise.all([
          pgQuery<{ lens_code: string; state: string; label: string }>(
            `SELECT lens_code, state, label FROM public.platform_lens_labels
              WHERE lens_code LIKE 'commitment.%'`,
          ),
          pgQuery<{ lens_code: string; field_path: string; visibility: string }>(
            `SELECT lens_code, field_path, visibility FROM public.platform_lens_fields
              WHERE lens_code LIKE 'commitment.%'`,
          ),
        ]);
        if (!labels.length && !fields.length) return null;
        const out: LensRows = { labels: {}, fields: {} };
        for (const r of labels) {
          const aud = String(r.lens_code).replace(/^commitment\./, "");
          (out.labels[aud] ||= {})[String(r.state)] = String(r.label);
        }
        for (const r of fields) {
          const aud = String(r.lens_code).replace(/^commitment\./, "");
          (out.fields[aud] ||= {})[String(r.field_path)] = String(r.visibility) as LensVisibility;
        }
        return out;
      } catch {
        return null;
      }
    })().catch(() => null);
  }
  return _lensRowsCache;
}

export function lensFieldVisibility(
  audience: string,
  field: string,
  rows?: LensRows | null,
): LensVisibility {
  const aud = isLensAudience(audience) ? audience : "owner";
  return rows?.fields?.[aud]?.[field]
    ?? FALLBACK_FIELDS[aud]?.[field]
    ?? "hidden";
}

// Visible field paths for one audience, in matrix order — the list a
// surface renders from, so a surface never hardcodes a field set.
export function visibleLensFields(
  audience: string,
  rows?: LensRows | null,
): LensFieldPath[] {
  return LENS_FIELD_PATHS.filter(
    (f) => lensFieldVisibility(audience, f, rows) !== "hidden",
  );
}

export interface CommitmentLensInput {
  id?: string | null;
  rawState?: any;
  startsAt?: any;
  endsAt?: any;
  checkedInAt?: any;
  locationName?: string | null;
  date?: string | null;
  time?: string | null;
  petNames?: string | null;
  petBreed?: string | null;
  petCoat?: string | null;
  handlingAlert?: string | null;
  priceTotal?: number | null;
  pricePaid?: number | null;
  priceBalance?: number | null;
  marginCost?: number | null;
  providerPay?: number | null;
  cardLast4?: string | null;
  internalNotes?: string | null;
  auditTrail?: Array<{ from: string | null; to: string | null; at: string | null; by: string | null }> | null;
  otherVisits?: Array<{ id: string; startsAt: string | null; state: string }> | null;
  noShowCountThisMonth?: number | null;
  confirmedByVetAt?: string | null;
}

export interface CommitmentLensProjection {
  lens: string;
  audience: LensAudience;
  commitmentId: string | null;
  rawState: string;
  state: string;
  stateLabel: string;
  fields: Record<string, unknown>;
  // Vet-confirm fact, NOT a state: present for every audience that can
  // see the commitment at all (partner cannot), exactly as stored.
  confirmedByVetAt?: string | null;
}

// Project one commitment row through one audience's lens. Pure: given
// the same row + lens rows it always returns the same payload, which is
// what makes the four-audience acceptance checkable.
export function projectCommitment(
  input: CommitmentLensInput,
  audience: string,
  rows?: LensRows | null,
): CommitmentLensProjection {
  const aud: LensAudience = isLensAudience(audience) ? audience : "owner";
  const rawState = String(input.rawState || "");
  const state = normalizeLensState(rawState);
  const petName = String(input.petNames || "").split(",")[0]?.trim() || null;
  const stateLabel = renderLensLabel(aud, state, {
    startsAt: input.startsAt,
    checkedInAt: input.checkedInAt,
    petName,
    noShowCountThisMonth: input.noShowCountThisMonth,
  }, rows);
  const vis = (f: LensFieldPath): LensVisibility =>
    lensFieldVisibility(aud, f, rows);
  const fields: Record<string, unknown> = {};

  if (vis("when_where") !== "hidden") {
    fields.when_where = {
      startsAt: input.startsAt ?? null,
      endsAt: input.endsAt ?? null,
      locationName: input.locationName ?? null,
      date: input.date ?? null,
      time: input.time ?? null,
    };
  }
  if (vis("pet_breed_coat") !== "hidden") {
    fields.pet_breed_coat = vis("pet_breed_coat") === "masked"
      ? { names: input.petNames ?? null, breed: input.petBreed ?? null }
      : {
          names: input.petNames ?? null,
          breed: input.petBreed ?? null,
          coat: input.petCoat ?? null,
        };
  }
  if (vis("handling_alert") !== "hidden") {
    if (vis("handling_alert") === "masked") {
      // DOCX §3.3's own summary words — the alert content never leaves.
      if (input.handlingAlert) fields.handling_alert = "We'll take care of it";
    } else {
      fields.handling_alert = input.handlingAlert ?? null;
    }
  }
  if (vis("price_balance") !== "hidden") {
    fields.price_balance = {
      total: input.priceTotal ?? null,
      amountPaid: input.pricePaid ?? null,
      balanceDue: input.priceBalance ?? null,
    };
  }
  if (vis("margin_cost") !== "hidden") {
    // No live per-commitment cost source: shown audiences get the key
    // with null (no cost fact recorded), masked audiences get nothing
    // to summarise. The key's presence IS the visibility proof.
    if (vis("margin_cost") === "shown") fields.margin_cost = input.marginCost ?? null;
  }
  if (vis("provider_pay") !== "hidden") {
    // Same: no live per-commitment pay fact; the key proves the lens.
    fields.provider_pay = input.providerPay ?? null;
  }
  if (vis("card_last4") !== "hidden") {
    if (vis("card_last4") === "shown") fields.card_last4 = input.cardLast4 ?? null;
  }
  if (vis("internal_notes") !== "hidden") {
    if (vis("internal_notes") === "masked") {
      if (input.internalNotes) fields.internal_notes = "Notes on file for this visit";
    } else {
      fields.internal_notes = input.internalNotes ?? null;
    }
  }
  if (vis("audit_trail") !== "hidden") {
    if (vis("audit_trail") === "masked") {
      const trail = input.auditTrail || [];
      fields.audit_trail = {
        transitions: trail.length,
        latest: trail.length
          ? { to: trail[trail.length - 1].to, at: trail[trail.length - 1].at }
          : null,
      };
    } else {
      fields.audit_trail = input.auditTrail ?? [];
    }
  }
  if (vis("customer_other_visits") !== "hidden") {
    fields.customer_other_visits = input.otherVisits ?? [];
  }

  const out: CommitmentLensProjection = {
    lens: lensCode(aud),
    audience: aud,
    commitmentId: input.id ?? null,
    rawState,
    state,
    stateLabel,
    fields,
  };
  // Vet confirm is a fact, not a state: it rides alongside the scheduled
  // word for every audience that sees the commitment at all.
  if (aud !== "partner" && input.confirmedByVetAt) {
    out.confirmedByVetAt = input.confirmedByVetAt;
  }
  return out;
}
