import type { AppointmentItem, AppointmentStatus } from "@/lib/types";

// Shared mapping from the enriched admin appointments API
// (GET /api/admin/crm/appointments?enrich=1) to AppointmentItem.
// Used by AppointmentsView and the admin Calendar page so every surface
// renders the SAME real appointment set from the SAME transformation —
// the calendar page previously rendered the zustand store's seeded demo
// dataset (RICH_APPOINTMENTS_DATA) and never fetched real data at all.

export interface AppointmentExtras {
  /** Raw crm_appointments.status value (the DB vocabulary). */
  rawStatus?: string;
  endsAt?: string;
  serviceTypeConfirmed?: boolean;
  paymentMethodConfirmed?: boolean;
  pickupNotificationSentAt?: string | null;
  processedPaymentSentAt?: string | null;
  thankYouSentAt?: string | null;
}

export type MappedAppointment = AppointmentItem & AppointmentExtras;

// DB status -> UI status.
// ---------------------------------------------------------------------------
// @deprecated (M4, archived — NOT deleted, standing no-deletion rule).
// APPOINTMENT_STATUS_DISPLAY, superseded by COMMITMENT_STATUS_DISPLAY
// below + commitmentLabel in lib/booking/commitment.ts (the one machine,
// DOCX §7.5). Kept exported so existing importers still compile; the live
// mapper (mapEnrichedAppointment) no longer uses it. Record of what it
// erased: 'hold' rendered as Scheduled, READY had no entry at all (the
// ready moment fell through to Scheduled), and 'deposit_paid' rendered
// as Scheduled — a money fact wearing a state label.
// ---------------------------------------------------------------------------
export const APPOINTMENT_STATUS_DISPLAY: Record<string, AppointmentStatus> = {
  precheck: "Scheduled",
  deposit_paid: "Scheduled",
  scheduled: "Scheduled",
  assigned: "Scheduled",
  waiting_checkin: "Scheduled",
  confirmed: "Confirmed",
  checked_in: "Checked In",
  in_service: "In Progress",
  hold: "Scheduled",
  completed: "Completed",
  cancelled: "Canceled",
  rescheduled: "Scheduled",
  no_show: "No Show",
};

// M4 canonical display map: every commitment status, including the three
// new CHECK values (ready, held, draft) and expired. Ready is its own UI
// state now — never collapsed into Completed (the M1 bug) or Scheduled.
export const COMMITMENT_STATUS_DISPLAY: Record<string, AppointmentStatus> = {
  draft: "Scheduled",
  precheck: "Scheduled",
  held: "Scheduled",
  scheduled: "Scheduled",
  assigned: "Scheduled",
  waiting_checkin: "Scheduled",
  confirmed: "Confirmed",
  checked_in: "Checked In",
  in_service: "In Progress",
  ready: "Ready for pickup",
  completed: "Completed",
  cancelled: "Canceled",
  rescheduled: "Scheduled",
  no_show: "No Show",
  expired: "Canceled",
  hold: "Scheduled",
  deposit_paid: "Scheduled",
};

export function mapEnrichedAppointment(a: any): MappedAppointment {
  const total = a.total != null ? Number(a.total) : undefined;
  const amountPaid = Number(a.amount_paid || 0);
  const outstanding =
    a.outstanding_amount != null
      ? Number(a.outstanding_amount)
      : total != null
        ? Math.max(0, total - amountPaid)
        : undefined;
  const startsAt = a.starts_at || undefined;
  const startDate = startsAt ? new Date(startsAt) : null;
  return {
    id: a.id,
    date: startDate ? startDate.toLocaleDateString() : "",
    time: startDate
      ? startDate.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
      : "",
    startsAt,
    endsAt: a.ends_at || undefined,
    rawStatus: a.status ? String(a.status) : undefined,
    appointmentNumber: a.appointment_number || undefined,
    customerName: a.customer_name || "",
    customerId: a.customer_id || undefined,
    customerEmail: a.customer_email || undefined,
    customerPhone: a.customer_phone || undefined,
    petName: a.pet_names || "",
    petId: a.pet_id || undefined,
    breed: a.pet_breed || "",
    petEmoji: "",
    serviceName: a.service_names || "",
    staffName: a.groomer_name || "",
    assignedGroomerId: a.assigned_groomer_id || null,
    location: a.location_name || "",
    status: COMMITMENT_STATUS_DISPLAY[String(a.status || "scheduled")] || "Scheduled",
    price: total,
    amountPaid,
    depositAmount: a.deposit_amount != null ? Number(a.deposit_amount) : undefined,
    taxTotal: a.tax_total != null ? Number(a.tax_total) : undefined,
    outstandingAmount: outstanding,
    paymentStatus:
      total != null && total > 0 && amountPaid >= total
        ? "Paid in Full"
        : amountPaid > 0
          ? "Deposit Paid"
          : "Unpaid",
    bookingOutcome: a.booking_outcome || null,
    lostReasonId: a.lost_reason_id || null,
    notes: a.customer_notes || a.internal_notes || "",
    cancellationReason: a.cancellation_reason || undefined,
    serviceTypeConfirmed: !!a.service_type_confirmed,
    paymentMethodConfirmed: !!a.payment_method_confirmed,
    pickupNotificationSentAt: a.pickup_notification_sent_at || null,
    processedPaymentSentAt: a.processed_payment_sent_at || null,
    thankYouSentAt: a.thank_you_sent_at || null,
  } as MappedAppointment;
}

export async function fetchEnrichedAppointments(): Promise<MappedAppointment[]> {
  const res = await fetch("/api/admin/crm/appointments?enrich=1&limit=200");
  if (!res.ok) return [];
  const data = await res.json().catch(() => null);
  const raw = data?.data || data?.appointments || [];
  if (!Array.isArray(raw)) return [];
  return raw.map(mapEnrichedAppointment);
}
