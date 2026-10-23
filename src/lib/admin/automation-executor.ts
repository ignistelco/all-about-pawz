// ---------------------------------------------------------------------------
// lib/admin/automation-executor.ts — the §1.21 Automation Center executors.
//
// These are the seven CRM automation handlers (sys_run_*) extracted
// VERBATIM from /api/admin/system/actions/route.ts on 2026-10-23 for BL-9
// (the scheduler), so the manual Run buttons in the Automation Center and
// the scheduler (/api/cron/crm-automations) execute the identical code —
// there is one executor, not two copies. The only changes from the route
// originals are mechanical: the tenant/payload/action/actor/ip arrive via
// the context object instead of the request scope, and each handler
// returns a { status, body } result the caller wraps in NextResponse.
//
// Every handler delivers for real via Resend through
// lib/quick-actions/reminderDelivery, deduped against the email outbox,
// and stamps its source rows so a re-run never double-sends.
// ---------------------------------------------------------------------------

import { pgExec, pgQuery } from "@/lib/pg";
import { auditAction, logCustomerNote } from "@/lib/quick-actions/audit";
import { getEmailProviderSettings } from "@/lib/email/provider-settings";
import { petBirthdayHtml, rebookingReminderHtml, unsignedDocReminderHtml, vaccineReminderHtml, winbackOfferHtml, type VaccineDueItem } from "@/lib/email/templates/reminders";
import { appointmentReminderHtml } from "@/lib/email/templates/appointments";
import { deliverInvoiceReminder, deliverReminderEmail, emptyTally, selectOverdueInvoices, tallyMessage } from "@/lib/quick-actions/reminderDelivery";

export interface SystemAutomationContext {
  tenant: string;
  payload: Record<string, unknown>;
  /** The full registry action name, e.g. "sys_run_rebooking" (audit trail). */
  action: string;
  actorId: string | null;
  ip: string | null;
}

export interface SystemAutomationResult {
  status: number;
  body: Record<string, unknown>;
}

function respond(body: Record<string, unknown>, init?: { status?: number }): SystemAutomationResult {
  return { status: init?.status ?? 200, body };
}

/**
 * Execute one §1.21 automation by its prefix-stripped action name
 * (run_rebooking, run_appt_reminders, …). Unknown names return a 400
 * result; the manual route only delegates the seven known labels.
 */
export async function executeSystemAutomation(
  shortAction: string,
  ctx: SystemAutomationContext,
): Promise<SystemAutomationResult> {
  switch (shortAction) {
      case "run_appt_reminders": {
        // sys_run_appt_reminders → run_appt_reminders
        // REAL delivery via Resend (appointment_reminder template — the
        // same branded email the single-appointment Send Reminder sends).
        // Selection: appointments in the next 24h that haven't had a
        // reminder yet (reminder_sent_at IS NULL), with the same
        // customer/pet/service context joins as apptEmailContext.
        // reminder_sent_at is stamped ONLY when an email actually goes
        // out, so a failed or email-less appointment stays eligible for
        // the next run instead of being silently marked reminded.
        // (Previously: note-only, and it stamped reminder_sent_at even
        // though nothing was ever sent.)
        const tenant = ctx.tenant;
        const dryRun = ctx.payload.dry_run === true;
        const provider = await getEmailProviderSettings(tenant);
        if (!provider.resendApiKey) {
          return respond({ ok: false, error: "Email not configured", detail: "Set a Resend API key at Admin → Settings → Email" }, { status: 503 });
        }
        const tally = emptyTally();
        const appts = await pgQuery<{
          id: string; customer_id: string | null; appointment_number: string; starts_at: string;
          first_name: string | null; email: string | null;
          booking_service: string | null; booking_size: string | null;
          dog_name: string | null; pet_names: string | null;
        }>(
          `SELECT a.id, a.customer_id, a.appointment_number, a.starts_at,
                  c.first_name, c.email,
                  b.service AS booking_service, b.size AS booking_size, b."dogName" AS dog_name,
                  (SELECT string_agg(p.name, ', ') FROM public.crm_appointment_pets ap
                      JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
                     WHERE ap.appointment_id = a.id) AS pet_names
             FROM public.crm_appointments a
             LEFT JOIN public.crm_customers c ON c.id = a.customer_id AND c.tenant_id = a.tenant_id
             LEFT JOIN public.bookings b ON b.id::text = a.source_appointment_id
            WHERE a.tenant_id = $1
              AND a.status IN ('confirmed', 'pending', 'scheduled')
              AND a.starts_at BETWEEN now() AND now() + INTERVAL '24 hours'
              AND a.reminder_sent_at IS NULL
            ORDER BY a.starts_at
            LIMIT 100`,
          [tenant],
        );
        for (const a of appts) {
          if (!a.customer_id || !a.email) {
            tally.skipped_no_email++;
            continue;
          }
          const startsAt = a.starts_at ? new Date(a.starts_at) : null;
          const dateLabel = startsAt
            ? startsAt.toLocaleDateString("en-US", { timeZone: "America/Chicago", weekday: "long", month: "long", day: "numeric" })
            : "your appointment";
          const timeLabel = startsAt
            ? startsAt.toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" })
            : null;
          const dogName = a.dog_name || a.pet_names || null;
          const outcome = await deliverReminderEmail(tally, {
            tenantId: tenant,
            customerId: a.customer_id,
            to: a.email,
            template: "appointment_reminder",
            subject: `${timeLabel ? `${timeLabel} — ` : ""}${dogName ? `${dogName}'s groom` : "Your groom"} is almost here`,
            html: appointmentReminderHtml({
              firstName: a.first_name || "there",
              dogName: dogName || undefined,
              service: a.booking_service || "Grooming appointment",
              size: a.booking_size || undefined,
              date: dateLabel,
              time: timeLabel || undefined,
              bookingRef: a.appointment_number || undefined,
            }),
            dryRun,
          });
          if (outcome === "sent" && !dryRun) {
            await pgExec(
              `UPDATE public.crm_appointments SET reminder_sent_at = now(), updated_at = now() WHERE id = $1::uuid AND tenant_id = $2`,
              [a.id, tenant],
            );
            await logCustomerNote({
              customerId: a.customer_id,
              body: `Appointment reminder emailed for ${a.appointment_number} (${dateLabel}${timeLabel ? ` at ${timeLabel}` : ""}).`,
              noteType: "appointment_reminder",
            });
          }
        }
        await auditAction({ action: ctx.action, domain: "crm", tableName: "crm_appointments", recordId: null, afterData: { candidates: appts.length, dryRun, ...tally }, actorUserId: ctx.actorId, ipAddress: ctx.ip });
        return respond({
          ok: true, ...tally, count: tally.sent, appointments: appts.length, dryRun,
          message: appts.length === 0
            ? "No appointments in the next 24 hours need a reminder — nothing sent"
            : dryRun
              ? `Dry run — no emails sent. Would email ${tally.sent} appointment reminder(s); ${tally.skipped_no_email} skipped (no email on file)`
              : tallyMessage(tally, tally.sent === 1 ? "appointment reminder" : "appointment reminders"),
        });
      }

      case "run_birthday_msgs":
      case "run_birthday": {
        // sys_run_birthday — REAL delivery via Resend (pet_birthday template).
        // Selection: pets with a birthday TODAY through the next 7 days
        // (real crm_pets.date_of_birth), grouped into one email per owner,
        // deduped against the email outbox for 7 days. (Previously: note-only.)
        const tenant = ctx.tenant;
        const dryRun = ctx.payload.dry_run === true;
        const provider = await getEmailProviderSettings(tenant);
        if (!provider.resendApiKey) {
          return respond({ ok: false, error: "Email not configured", detail: "Set a Resend API key at Admin → Settings → Email" }, { status: 503 });
        }
        const tally = emptyTally();
        const rows = await pgQuery<{ pet_id: string; pet_name: string; dob: string; customer_id: string; first_name: string | null; email: string | null }>(
          `SELECT p.id::text AS pet_id, p.name AS pet_name, p.date_of_birth::text AS dob,
                  p.primary_customer_id::text AS customer_id, c.first_name, c.email
             FROM public.crm_pets p
             LEFT JOIN public.crm_customers c ON c.id = p.primary_customer_id
            WHERE p.tenant_id = $1
              AND p.date_of_birth IS NOT NULL
              AND p.deceased_at IS NULL
              AND p.primary_customer_id IS NOT NULL
              AND EXISTS (
                SELECT 1 FROM generate_series(CURRENT_DATE, CURRENT_DATE + INTERVAL '7 days', INTERVAL '1 day') AS d
                 WHERE EXTRACT(MONTH FROM d) = EXTRACT(MONTH FROM p.date_of_birth)
                   AND EXTRACT(DAY FROM d) = EXTRACT(DAY FROM p.date_of_birth)
              )
            ORDER BY p.date_of_birth
            LIMIT 200`,
          [tenant],
        );
        const birthdayLabel = (dob: string) => {
          const parts = dob.split("-").map(Number);
          const m = parts[1]; const d = parts[2];
          const now = new Date();
          const startTodayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
          let when = Date.UTC(now.getUTCFullYear(), m - 1, d);
          if (when < startTodayUtc) when = Date.UTC(now.getUTCFullYear() + 1, m - 1, d);
          return new Date(when).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
        };
        const groups = new Map<string, { first_name: string | null; email: string | null; pets: { petName: string; dateLabel: string }[] }>();
        for (const r of rows) {
          const g = groups.get(r.customer_id) ?? { first_name: r.first_name, email: r.email, pets: [] };
          g.pets.push({ petName: r.pet_name, dateLabel: birthdayLabel(r.dob) });
          groups.set(r.customer_id, g);
        }
        for (const [customerId, g] of groups) {
          if (!g.email) {
            tally.skipped_no_email++;
            continue;
          }
          const outcome = await deliverReminderEmail(tally, {
            tenantId: tenant,
            customerId,
            to: g.email,
            template: "pet_birthday",
            subject: `Happy birthday, ${g.pets.map((pt) => pt.petName).join(" & ")}!`,
            html: petBirthdayHtml({ customerName: g.first_name || undefined, pets: g.pets }),
            dedupeDays: 7,
            dryRun,
          });
          if (outcome === "sent" && !dryRun) {
            await logCustomerNote({
              customerId,
              body: `Birthday email sent for ${g.pets.map((pt) => `${pt.petName} (${pt.dateLabel})`).join(", ")}.`,
              noteType: "birthday_message",
            });
          }
        }
        await auditAction({ action: ctx.action, domain: "crm", tableName: "crm_pets", recordId: null, afterData: { pets: rows.length, customers: groups.size, dryRun, ...tally }, actorUserId: ctx.actorId, ipAddress: ctx.ip });
        return respond({
          ok: true, ...tally, count: tally.sent, pets: rows.length, dryRun,
          message: rows.length === 0
            ? "No pet birthdays in the next 7 days — nothing sent"
            : dryRun
              ? `Dry run — no emails sent. Would email ${tally.sent} birthday message(s) covering ${rows.length} pet(s); ${tally.skipped_no_email} skipped (no email on file); ${tally.skipped_recent} skipped (already sent this week)`
              : tallyMessage(tally, tally.sent === 1 ? "birthday message" : "birthday messages"),
        });
      }

      case "run_vaccine_reminders":
      case "run_vaccine": {
        // sys_run_vaccine — REAL delivery via Resend (vaccine_reminder
        // template). Selection: vaccinations expiring within 30 days (or up
        // to 7 days past), grouped into one email per pet owner, deduped
        // against the email outbox for 30 days. (Previously: note-only.)
        const tenant = ctx.tenant;
        const dryRun = ctx.payload.dry_run === true;
        const provider = await getEmailProviderSettings(tenant);
        if (!provider.resendApiKey) {
          return respond({ ok: false, error: "Email not configured", detail: "Set a Resend API key at Admin → Settings → Email" }, { status: 503 });
        }
        const tally = emptyTally();
        const rows = await pgQuery<{
          vaccination_id: string; expires_label: string; overdue: boolean;
          pet_id: string; pet_name: string; vaccine_name: string;
          customer_id: string | null; first_name: string | null; email: string | null;
        }>(
          `SELECT v.id::text AS vaccination_id,
                  to_char(v.expires_on, 'FMMonth FMDD, YYYY') AS expires_label,
                  (v.expires_on < CURRENT_DATE) AS overdue,
                  p.id::text AS pet_id, p.name AS pet_name,
                  COALESCE(t.name, 'Vaccination') AS vaccine_name,
                  p.primary_customer_id::text AS customer_id, c.first_name, c.email
             FROM public.crm_pet_vaccinations v
             JOIN public.crm_pets p ON p.id = v.pet_id
             LEFT JOIN public.crm_vaccine_types t ON t.id = v.vaccine_type_id
             LEFT JOIN public.crm_customers c ON c.id = p.primary_customer_id
            WHERE v.tenant_id = $1
              AND v.expires_on IS NOT NULL
              AND v.expires_on <= CURRENT_DATE + INTERVAL '30 days'
              AND v.expires_on >= CURRENT_DATE - INTERVAL '7 days'
              AND p.deceased_at IS NULL
            ORDER BY v.expires_on ASC
            LIMIT 200`,
          [tenant],
        );
        const groups = new Map<string, { first_name: string | null; email: string | null; items: VaccineDueItem[] }>();
        const orphanPets = new Set<string>();
        for (const r of rows) {
          if (!r.customer_id) {
            orphanPets.add(r.pet_id);
            continue;
          }
          const g = groups.get(r.customer_id) ?? { first_name: r.first_name, email: r.email, items: [] };
          g.items.push({ petName: r.pet_name, vaccineName: r.vaccine_name, expiresLabel: r.expires_label, overdue: r.overdue });
          groups.set(r.customer_id, g);
        }
        tally.skipped_no_email += orphanPets.size;
        for (const [customerId, g] of groups) {
          if (!g.email) {
            tally.skipped_no_email++;
            continue;
          }
          const outcome = await deliverReminderEmail(tally, {
            tenantId: tenant,
            customerId,
            to: g.email,
            template: "vaccine_reminder",
            subject: "Vaccine reminder from All About Pawz",
            html: vaccineReminderHtml({ customerName: g.first_name || undefined, items: g.items }),
            dedupeDays: 30,
            dryRun,
          });
          if (outcome === "sent" && !dryRun) {
            await logCustomerNote({
              customerId,
              body: `Vaccine reminder emailed: ${g.items.map((i) => `${i.petName} — ${i.vaccineName} (${i.overdue ? "expired" : "expires"} ${i.expiresLabel})`).join("; ")}.`,
              noteType: "vaccine_reminder",
            });
          }
        }
        await auditAction({ action: ctx.action, domain: "crm", tableName: "crm_pet_vaccinations", recordId: null, afterData: { vaccinations: rows.length, customers: groups.size, dryRun, ...tally }, actorUserId: ctx.actorId, ipAddress: ctx.ip });
        return respond({
          ok: true, ...tally, count: tally.sent, vaccinations: rows.length, dryRun,
          message: rows.length === 0
            ? "No vaccinations due in the next 30 days — nothing sent"
            : dryRun
              ? `Dry run — no emails sent. Would email ${tally.sent} vaccine reminder(s) covering ${rows.length} vaccination(s); ${tally.skipped_no_email} skipped (no email on file); ${tally.skipped_recent} skipped (already reminded this month)`
              : tallyMessage(tally, tally.sent === 1 ? "vaccine reminder" : "vaccine reminders"),
        });
      }

      case "run_payment_reminders": {
        // sys_run_payment_reminders → run_payment_reminders
        // REAL delivery via Resend (invoice_reminder template), reusing
        // the exact selection + sender as accts_send_reminders in the
        // finance route: overdue invoices from public.acct_ar_invoices —
        // the single invoice record every invoice surface reads since
        // the 2026-10-13 consolidation (the selection lives in
        // reminderDelivery.selectOverdueInvoices). The 7-day outbox
        // dedupe is shared with the finance batch, so running both
        // never double-sends. (Previously: note-only.)
        const tenant = ctx.tenant;
        const dryRun = ctx.payload.dry_run === true;
        const provider = await getEmailProviderSettings(tenant);
        if (!provider.resendApiKey) {
          return respond({ ok: false, error: "Email not configured", detail: "Set a Resend API key at Admin → Settings → Email" }, { status: 503 });
        }
        const tally = emptyTally();
        const invoices = await selectOverdueInvoices(tenant, null);
        for (const inv of invoices) {
          const outcome = await deliverInvoiceReminder(tenant, inv, tally, { dryRun });
          if (outcome === "sent" && !dryRun && inv.customerId) {
            await logCustomerNote({
              customerId: inv.customerId,
              body: `Payment reminder emailed for invoice ${inv.number} (balance $${Number(inv.balanceDue || 0).toFixed(2)}).`,
              noteType: "payment_reminder",
            });
          }
        }
        await auditAction({ action: ctx.action, domain: "acct", tableName: "invoices", recordId: null, afterData: { candidates: invoices.length, dryRun, ...tally }, actorUserId: ctx.actorId, ipAddress: ctx.ip });
        return respond({
          ok: true, ...tally, count: tally.sent, dryRun,
          message: invoices.length === 0
            ? "No overdue invoices — nothing sent"
            : dryRun
              ? `Dry run — no emails sent. Would email ${tally.sent} payment reminder(s); ${tally.skipped_no_email} skipped (no email on file); ${tally.skipped_recent} skipped (already reminded this week)`
              : tallyMessage(tally, tally.sent === 1 ? "payment reminder" : "payment reminders"),
        });
      }

      case "run_rebooking": {
        // sys_run_rebooking — REAL delivery via Resend (rebooking_reminder
        // template). Selection: active customers whose last COMPLETED
        // appointment was 42+ days ago and who have no upcoming appointment,
        // deduped against the email outbox for 30 days. (Previously: note-only,
        // keyed off crm_customers.last_visit_at which almost nobody has set.)
        const tenant = ctx.tenant;
        const dryRun = ctx.payload.dry_run === true;
        const provider = await getEmailProviderSettings(tenant);
        if (!provider.resendApiKey) {
          return respond({ ok: false, error: "Email not configured", detail: "Set a Resend API key at Admin → Settings → Email" }, { status: 503 });
        }
        const tally = emptyTally();
        const rows = await pgQuery<{ id: string; first_name: string | null; email: string | null; last_visit_label: string }>(
          `SELECT c.id::text AS id, c.first_name, c.email,
                  to_char(lc.last_completed AT TIME ZONE 'America/Chicago', 'FMMonth FMDD, YYYY') AS last_visit_label
             FROM public.crm_customers c
             JOIN LATERAL (
               SELECT max(a.starts_at) AS last_completed
                 FROM public.crm_appointments a
                WHERE a.customer_id = c.id AND a.tenant_id = c.tenant_id AND a.status = 'completed'
             ) lc ON lc.last_completed IS NOT NULL
            WHERE c.tenant_id = $1
              AND c.is_active = true
              AND lc.last_completed < now() - INTERVAL '42 days'
              AND NOT EXISTS (
                SELECT 1 FROM public.crm_appointments a
                 WHERE a.customer_id = c.id AND a.tenant_id = c.tenant_id
                   AND a.starts_at >= now()
                   AND a.status NOT IN ('cancelled', 'no_show', 'completed')
              )
            ORDER BY lc.last_completed ASC
            LIMIT 100`,
          [tenant],
        );
        for (const c of rows) {
          if (!c.email) {
            tally.skipped_no_email++;
            continue;
          }
          const outcome = await deliverReminderEmail(tally, {
            tenantId: tenant,
            customerId: c.id,
            to: c.email,
            template: "rebooking_reminder",
            subject: "We miss you at All About Pawz — time for a visit?",
            html: rebookingReminderHtml({ customerName: c.first_name || undefined, lastVisitLabel: c.last_visit_label }),
            dedupeDays: 30,
            dryRun,
          });
          if (outcome === "sent" && !dryRun) {
            await logCustomerNote({
              customerId: c.id,
              body: `Rebooking reminder emailed — last completed visit ${c.last_visit_label}.`,
              noteType: "rebooking_reminder",
            });
          }
        }
        await auditAction({ action: ctx.action, domain: "crm", tableName: "crm_customers", recordId: null, afterData: { candidates: rows.length, dryRun, ...tally }, actorUserId: ctx.actorId, ipAddress: ctx.ip });
        return respond({
          ok: true, ...tally, count: tally.sent, dryRun,
          message: rows.length === 0
            ? "No customers due for rebooking — nothing sent"
            : dryRun
              ? `Dry run — no emails sent. Would email ${tally.sent} rebooking reminder(s); ${tally.skipped_no_email} skipped (no email on file); ${tally.skipped_recent} skipped (already reminded this month)`
              : tallyMessage(tally, tally.sent === 1 ? "rebooking reminder" : "rebooking reminders"),
        });
      }

      case "run_unsigned_docs": {
        // sys_run_unsigned_docs → run_unsigned_docs
        // REAL delivery via Resend (unsigned_doc_reminder template).
        // Source: crm_unsigned_documents — a VIEW over crm_documents
        // (status pending/submitted, or signature required and still
        // unsigned). We remind on status='pending' — awaiting the
        // customer; 'submitted' docs are awaiting staff review, not the
        // customer. The view has no reminder_sent_at column (the old
        // handler's UPDATE targeted that nonexistent column and
        // silently failed), so the 7-day cadence is enforced by the
        // email-outbox dedupe instead. One email per customer listing
        // all their pending documents. (Previously: note-only.)
        const tenant = ctx.tenant;
        const dryRun = ctx.payload.dry_run === true;
        const provider = await getEmailProviderSettings(tenant);
        if (!provider.resendApiKey) {
          return respond({ ok: false, error: "Email not configured", detail: "Set a Resend API key at Admin → Settings → Email" }, { status: 503 });
        }
        const tally = emptyTally();
        const rows = await pgQuery<{ id: string; customer_id: string | null; name: string; document_type: string | null; first_name: string | null; email: string | null }>(
          `SELECT d.id, d.customer_id, d.name, d.document_type, c.first_name, c.email
             FROM public.crm_unsigned_documents d
             LEFT JOIN public.crm_customers c ON c.id = d.customer_id
            WHERE d.tenant_id = $1
              AND d.status = 'pending'
            ORDER BY d.name
            LIMIT 100`,
          [tenant],
        );
        const groups = new Map<string, { first_name: string | null; email: string | null; items: { name: string; documentType?: string }[] }>();
        let orphanDocs = 0;
        for (const r of rows) {
          if (!r.customer_id) {
            orphanDocs++;
            continue;
          }
          const g = groups.get(r.customer_id) ?? { first_name: r.first_name, email: r.email, items: [] };
          g.items.push({ name: r.name, documentType: r.document_type || undefined });
          groups.set(r.customer_id, g);
        }
        tally.skipped_no_email += orphanDocs;
        for (const [customerId, g] of groups) {
          if (!g.email) {
            tally.skipped_no_email++;
            continue;
          }
          const outcome = await deliverReminderEmail(tally, {
            tenantId: tenant,
            customerId,
            to: g.email,
            template: "unsigned_doc_reminder",
            subject: "A document is waiting for your signature",
            html: unsignedDocReminderHtml({ customerName: g.first_name || undefined, items: g.items }),
            dedupeDays: 7,
            dryRun,
          });
          if (outcome === "sent" && !dryRun) {
            await logCustomerNote({
              customerId,
              body: `Document reminder emailed — waiting on: ${g.items.map((i) => i.name).join(", ")}.`,
              noteType: "document_reminder",
            });
          }
        }
        await auditAction({ action: ctx.action, domain: "crm", tableName: "crm_unsigned_documents", recordId: null, afterData: { documents: rows.length, customers: groups.size, dryRun, ...tally }, actorUserId: ctx.actorId, ipAddress: ctx.ip });
        return respond({
          ok: true, ...tally, count: tally.sent, documents: rows.length, dryRun,
          message: rows.length === 0
            ? "No unsigned documents pending — nothing sent"
            : dryRun
              ? `Dry run — no emails sent. Would email ${tally.sent} document reminder(s) covering ${rows.length} document(s); ${tally.skipped_no_email} skipped (no email on file); ${tally.skipped_recent} skipped (already reminded this week)`
              : tallyMessage(tally, tally.sent === 1 ? "document reminder" : "document reminders"),
        });
      }

      case "run_winback": {
        // sys_run_winback → run_winback
        // REAL delivery via Resend (winback_offer template). Selection is
        // derived from real visit history — customers whose last
        // COMPLETED appointment was 90+ days ago and who have nothing
        // upcoming — NOT crm_customers.last_visit_at, which is set for
        // almost nobody (1 of 23 customers under the master tenant,
        // verified live 2026-10-13; the old last_visit_at selection
        // matched 0). The old handler was note-only, and its note copy
        // promised "15% off your next grooming" — no live coupon backs
        // that discount, so the email makes no discount promise.
        // Deduped against the email outbox for 30 days.
        // (Previously: note-only.)
        const tenant = ctx.tenant;
        const dryRun = ctx.payload.dry_run === true;
        const provider = await getEmailProviderSettings(tenant);
        if (!provider.resendApiKey) {
          return respond({ ok: false, error: "Email not configured", detail: "Set a Resend API key at Admin → Settings → Email" }, { status: 503 });
        }
        const tally = emptyTally();
        const rows = await pgQuery<{ id: string; first_name: string | null; email: string | null; last_visit_label: string }>(
          `SELECT c.id::text AS id, c.first_name, c.email,
                  to_char(lc.last_completed AT TIME ZONE 'America/Chicago', 'FMMonth FMDD, YYYY') AS last_visit_label
             FROM public.crm_customers c
             JOIN LATERAL (
               SELECT max(a.starts_at) AS last_completed
                 FROM public.crm_appointments a
                WHERE a.customer_id = c.id AND a.tenant_id = c.tenant_id AND a.status = 'completed'
             ) lc ON lc.last_completed IS NOT NULL
            WHERE c.tenant_id = $1
              AND c.is_active = true
              AND lc.last_completed < now() - INTERVAL '90 days'
              AND NOT EXISTS (
                SELECT 1 FROM public.crm_appointments a
                 WHERE a.customer_id = c.id AND a.tenant_id = c.tenant_id
                   AND a.starts_at >= now()
                   AND a.status NOT IN ('cancelled', 'no_show', 'completed')
              )
            ORDER BY lc.last_completed ASC
            LIMIT 50`,
          [tenant],
        );
        for (const c of rows) {
          if (!c.email) {
            tally.skipped_no_email++;
            continue;
          }
          const outcome = await deliverReminderEmail(tally, {
            tenantId: tenant,
            customerId: c.id,
            to: c.email,
            template: "winback_offer",
            subject: "We miss you at All About Pawz — it's been a while",
            html: winbackOfferHtml({ customerName: c.first_name || undefined, lastVisitLabel: c.last_visit_label }),
            dedupeDays: 30,
            dryRun,
          });
          if (outcome === "sent" && !dryRun) {
            await logCustomerNote({
              customerId: c.id,
              body: `Win-back email sent — last completed visit ${c.last_visit_label}.`,
              noteType: "winback_offer",
            });
          }
        }
        await auditAction({ action: ctx.action, domain: "crm", tableName: "crm_customers", recordId: null, afterData: { candidates: rows.length, dryRun, ...tally }, actorUserId: ctx.actorId, ipAddress: ctx.ip });
        return respond({
          ok: true, ...tally, count: tally.sent, dryRun,
          message: rows.length === 0
            ? "No customers lapsed 90+ days — nothing sent"
            : dryRun
              ? `Dry run — no emails sent. Would email ${tally.sent} win-back offer(s); ${tally.skipped_no_email} skipped (no email on file); ${tally.skipped_recent} skipped (already sent this month)`
              : tallyMessage(tally, tally.sent === 1 ? "win-back offer" : "win-back offers"),
        });
      }
    default:
      return respond({ ok: false, error: `Unknown automation: ${shortAction}` }, { status: 400 });
  }
}
