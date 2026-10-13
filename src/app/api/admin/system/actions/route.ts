// ---------------------------------------------------------------------------
// /api/admin/system/actions/route.ts
//
// System / organization / staff / automation / scheduled-job quick actions.
// Each handler:
//   1. Strips the FIRST module prefix (accts_* / cms_* / emp_* / org_* /
//      staff_* / sys_*) so the case keys match what the registry sends.
//   2. Performs a real transactional write against live Supabase tables —
//      no console.log stubs.
//   3. Appends a row to crm_audit_log / acct_audit_log / commerce_audit_log
//      / erp_audit_log via the shared auditAction() helper.
//   4. Returns a structured JSON payload for TanStack cache invalidation.
//
// CRITICAL FIX vs previous version: every case key was the LAST underscore-
// segment of the registry code (e.g. `case 'member'` for `staff_add_member`).
// The prefix-stripping regex `^[a-z]+_` only strips the FIRST run, so
// `staff_add_member` becomes `add_member` — meaning every "short" stub
// case was DEAD CODE. This rewrite uses the correct prefix-stripped names.
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireAdminApi } from "@/lib/admin/gate";
import { pgExec, pgQuery } from "@/lib/pg";
import { auditAction, getActorIdFromRequest, logCustomerNote } from "@/lib/quick-actions/audit";
import { getEmailProviderSettings } from "@/lib/email/provider-settings";
import { petBirthdayHtml, rebookingReminderHtml, unsignedDocReminderHtml, vaccineReminderHtml, winbackOfferHtml, type VaccineDueItem } from "@/lib/email/templates/reminders";
import { appointmentReminderHtml } from "@/lib/email/templates/appointments";
import { deliverInvoiceReminder, deliverReminderEmail, emptyTally, selectOverdueInvoices, tallyMessage } from "@/lib/quick-actions/reminderDelivery";
import { BACKUP_UPSELL_MESSAGE, BackupNotEntitledError, runTenantBackup } from "@/lib/backups/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const gate = await requireAdminApi();
  if (gate) return gate;

  let action = "";
  let payload: Record<string, unknown> = {};
  let actorId: string | null = null;
  let ip: string | null = null;

  try {
    const body = await req.json();
    action = String(body.action || "");
    payload = body.payload ?? body;
    delete (payload as Record<string, unknown>).action;
    actorId = await getActorIdFromRequest(req);
    ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  } catch (e) {
    return NextResponse.json({ error: `Invalid request body: ${e instanceof Error ? e.message : "unknown"}` }, { status: 400 });
  }

  const shortAction = action.replace(/^[a-z]+_/, "");

  try {
    switch (shortAction) {
      // ───────────────────────────────────────────────────────────────────
      // LOCATION / OPERATIONS handlers
      // ───────────────────────────────────────────────────────────────────

      case "add_location": {
        // org_add_location → add_location
        const name = String(payload.name || "");
        const code = String(payload.code || name.toUpperCase().slice(0, 4));
        const timezone = String(payload.timezone || "America/Chicago");
        const addressLine1 = payload.address_line1 ? String(payload.address_line1) : null;
        const city = payload.city ? String(payload.city) : null;
        const state = payload.state ? String(payload.state) : null;
        const postalCode = payload.postal_code ? String(payload.postal_code) : null;
        const phone = payload.phone ? String(payload.phone) : null;
        const email = payload.email ? String(payload.email) : null;
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.crm_locations
             (id, tenant_id, name, code, address_line1, city, state, postal_code, country,
              phone, email, timezone, is_active, created_at, updated_at)
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, 'US', $8, $9, $10, true, now(), now())
           RETURNING id`,
          [resolveTenantId(req), name, code, addressLine1, city, state, postalCode, phone, email, timezone],
        );
        const locId = rows[0]?.id ?? null;
        if (!locId) {
          return NextResponse.json({ ok: false, error: `Location "${name}" could not be created — the location was not saved` }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "crm_locations", recordId: locId, afterData: { name, code, timezone }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, locationId: locId, name, code });
      }

      case "toggle_online_booking":
      case "toggle_booking": {
        // org_toggle_booking / org_toggle_online_booking → toggle_booking
        // (toggle_online_booking is the legacy alias — same handler)
        const locationId = String(payload.location_id || "");
        // Payload forms send select values as strings — Boolean("false")
        // is true, so compare explicitly or "disable" would enable.
        const enabled = payload.enabled === undefined ? true : payload.enabled === true || payload.enabled === "true";
        const updated = await pgExec(
          `UPDATE public.crm_operating_hours
              SET accepts_online_booking = $1, updated_at = now()
            WHERE location_id = $2::uuid AND tenant_id = $3`,
          [enabled, locationId, resolveTenantId(req)],
        );
        await auditAction({ action, domain: "crm", tableName: "crm_operating_hours", recordId: locationId, afterData: { enabled, updated }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, locationId, enabled, updated });
      }

      case "edit_hours": {
        // org_edit_hours → edit_hours
        // Update operating hours for a specific location + day_of_week (0=Sun..6=Sat)
        const locationId = String(payload.location_id || "");
        const dayOfWeek = Number(payload.day_of_week);
        const opensAt = payload.opens_at ? String(payload.opens_at) : null;
        const closesAt = payload.closes_at ? String(payload.closes_at) : null;
        const isClosed = payload.is_closed !== undefined ? Boolean(payload.is_closed) : null;
        const acceptsBooking = payload.accepts_online_booking !== undefined ? Boolean(payload.accepts_online_booking) : null;
        const updated = await pgExec(
          `UPDATE public.crm_operating_hours
              SET opens_at = COALESCE($1, opens_at),
                  closes_at = COALESCE($2, closes_at),
                  is_closed = COALESCE($3, is_closed),
                  accepts_online_booking = COALESCE($4, accepts_online_booking),
                  updated_at = now()
            WHERE location_id = $5::uuid AND day_of_week = $6 AND tenant_id = $7`,
          [opensAt, closesAt, isClosed, acceptsBooking, locationId, dayOfWeek, resolveTenantId(req)],
        );
        await auditAction({ action, domain: "crm", tableName: "crm_operating_hours", recordId: locationId, afterData: { locationId, dayOfWeek, opensAt, closesAt, isClosed }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, locationId, dayOfWeek, updated });
      }

      case "switch_location": {
        // org_switch_location → switch_location
        // crm_locations has no is_default column — the UI tracks the user's
        // active location in client state. We log the switch request and
        // surface the location id; no DB write needed.
        const locationId = String(payload.location_id || "");
        await auditAction({ action, domain: "crm", tableName: "crm_locations", recordId: locationId, afterData: { switchedTo: locationId }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, locationId, message: "Active location switched (client-side state)" });
      }

      case "add_blackout": {
        // org_add_blackout → add_blackout
        const locationId = payload.location_id ? String(payload.location_id) : null;
        const name = String(payload.name || payload.reason || "Holiday blackout");
        const blackoutDate = String(payload.blackout_date || payload.start_date || "");
        const endDate = payload.end_date ? String(payload.end_date) : blackoutDate;
        const blackoutType = String(payload.blackout_type || "holiday");
        const isClosedAllDay = payload.is_closed_all_day !== undefined ? Boolean(payload.is_closed_all_day) : true;
        const blocksBooking = payload.blocks_online_booking !== undefined ? Boolean(payload.blocks_online_booking) : true;
        const notes = payload.notes ? String(payload.notes) : null;
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.crm_holiday_blackouts
             (id, tenant_id, location_id, name, blackout_date, end_date, blackout_type,
              is_closed_all_day, blocks_online_booking, notes, created_at, updated_at)
           VALUES (gen_random_uuid(), $1, $2::uuid, $3, $4, $5, $6, $7, $8, $9, now(), now())
           RETURNING id`,
          [resolveTenantId(req), locationId, name, blackoutDate, endDate, blackoutType, isClosedAllDay, blocksBooking, notes],
        );
        const blackoutId = rows[0]?.id ?? null;
        if (!blackoutId) {
          return NextResponse.json({ ok: false, error: "Blackout could not be created — the blackout was not saved" }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "crm_holiday_blackouts", recordId: blackoutId, afterData: { name, blackoutDate, endDate, blackoutType }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, blackoutId, name, blackoutDate });
      }

      // ───────────────────────────────────────────────────────────────────
      // USER / STAFF handlers
      // ───────────────────────────────────────────────────────────────────

      case "add_user":
      case "add_employee":
      case "add_member": {
        // org_add_user / accts_add_employee / staff_add_member all collapse
        // to adding a row in crm_staff. The Supabase auth.user creation is
        // performed separately by the Supabase admin API (we can't do it
        // here without a separate auth-admin endpoint). We log the request
        // so the operator knows the staff profile exists.
        const firstName = String(payload.first_name || "");
        const lastName = String(payload.last_name || "");
        const email = String(payload.email || "");
        const role = String(payload.role || "staff");
        const isGroomer = Boolean(payload.is_groomer ?? false);
        const phone = payload.phone ? String(payload.phone) : null;
        const displayName = String(payload.display_name || `${firstName} ${lastName}`.trim());
        const hireDate = payload.hire_date ? String(payload.hire_date) : null;
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.crm_staff
             (id, tenant_id, display_name, first_name, last_name, email, phone, role,
              is_groomer, is_active, hire_date, created_at, updated_at)
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, true, $9, now(), now())
           RETURNING id`,
          [resolveTenantId(req), displayName, firstName, lastName, email, phone, role, isGroomer, hireDate],
        );
        const staffId = rows[0]?.id ?? null;
        if (!staffId) {
          return NextResponse.json({ ok: false, error: "Staff profile could not be created — the profile was not saved" }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "crm_staff", recordId: staffId, afterData: { firstName, lastName, email, role, isGroomer }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, staffId, email, role, message: "Staff profile created — use Supabase admin to invite the user and link auth.users.id" });
      }

      case "assign_shifts": {
        // staff_assign_shifts → assign_shifts
        const staffId = String(payload.staff_id || "");
        const locationId = payload.location_id ? String(payload.location_id) : null;
        const shiftDate = String(payload.shift_date || "");
        const startsAt = String(payload.starts_at || payload.start_time || "");
        const endsAt = String(payload.ends_at || payload.end_time || "");
        const breakMinutes = payload.break_minutes !== undefined ? Number(payload.break_minutes) : 0;
        const role = payload.role ? String(payload.role) : null;
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.crm_staff_shifts
             (id, tenant_id, staff_id, location_id, shift_date, starts_at, ends_at,
              break_minutes, role, status, created_at, updated_at)
           VALUES (gen_random_uuid(), $1, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, 'scheduled', now(), now())
           RETURNING id`,
          [resolveTenantId(req), staffId, locationId, shiftDate, startsAt, endsAt, breakMinutes, role],
        );
        const shiftId = rows[0]?.id ?? null;
        if (!shiftId) {
          return NextResponse.json({ ok: false, error: "Shift could not be assigned — the shift was not saved" }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "crm_staff_shifts", recordId: shiftId, afterData: { staffId, shiftDate, startsAt, endsAt }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, shiftId, staffId, shiftDate });
      }

      case "build_schedule": {
        // staff_build_schedule → build_schedule
        // Auto-generate shifts for every active groomer for a date range,
        // based on the location's operating hours (default 9am-5pm if no
        // operating-hours rows exist). Idempotent: skips days that already
        // have a shift for the same groomer.
        const locationId = payload.location_id ? String(payload.location_id) : null;
        const startDate = String(payload.start_date || "");
        const endDate = String(payload.end_date || "");
        const staffRows = await pgQuery<{ id: string; display_name: string }>(
          `SELECT id, display_name FROM public.crm_staff
            WHERE tenant_id = $1 AND is_active = true AND is_groomer = true
            LIMIT 50`,
          [resolveTenantId(req)],
        );
        let created = 0;
        for (const s of staffRows) {
          // Default 9 AM – 5 PM Central; override from payload.default_starts_at if provided
          const ds = String(payload.default_starts_at || "09:00");
          const de = String(payload.default_ends_at || "17:00");
          // Combine date d with time-of-day by adding the interval to midnight
          const inserted = await pgExec(
            `INSERT INTO public.crm_staff_shifts
               (id, tenant_id, staff_id, location_id, shift_date, starts_at, ends_at,
                break_minutes, role, status, created_at, updated_at)
             SELECT gen_random_uuid(), $1, $2, $3::uuid, d::date,
                    (d::date + ($4 || ':00')::time)::timestamp,
                    (d::date + ($5 || ':00')::time)::timestamp,
                    30, 'groomer', 'scheduled', now(), now()
               FROM generate_series($6::date, $7::date, '1 day'::interval) d
              WHERE NOT EXISTS (
                      SELECT 1 FROM public.crm_staff_shifts
                       WHERE tenant_id = $1 AND staff_id = $2 AND shift_date = d
                     )`,
            [resolveTenantId(req), s.id, locationId, ds, de, startDate, endDate],
          );
          created += inserted;
        }
        await auditAction({ action, domain: "crm", tableName: "crm_staff_shifts", recordId: null, afterData: { locationId, startDate, endDate, staffCount: staffRows.length, shiftsCreated: created }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, staffCount: staffRows.length, shiftsCreated: created, dateRange: { from: startDate, to: endDate } });
      }

      case "clock_in": {
        // emp_clock_in → clock_in
        const staffId = String(payload.staff_id || "");
        const notes = payload.notes ? String(payload.notes) : null;
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.crm_staff_time_clock_entries
             (id, tenant_id, staff_id, clock_in, source, notes, created_at)
           VALUES (gen_random_uuid(), $1, $2::uuid, now(), 'manual', $3, now())
           RETURNING id`,
          [resolveTenantId(req), staffId, notes],
        );
        const entryId = rows[0]?.id ?? null;
        if (!entryId) {
          return NextResponse.json({ ok: false, error: "Clock-in could not be recorded — the time entry was not saved" }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "crm_staff_time_clock_entries", recordId: entryId, afterData: { staffId }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, entryId, staffId, clockIn: new Date().toISOString() });
      }

      case "clock_out": {
        // emp_clock_out → clock_out
        const entryId = String(payload.entry_id || "");
        const updated = await pgExec(
          `UPDATE public.crm_staff_time_clock_entries SET clock_out = now()
            WHERE id = $1::uuid AND tenant_id = $2 AND clock_out IS NULL`,
          [entryId, resolveTenantId(req)],
        );
        await auditAction({ action, domain: "crm", tableName: "crm_staff_time_clock_entries", recordId: entryId, afterData: { updated }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, entryId, updated, clockOut: new Date().toISOString() });
      }

      case "add_incident":
      case "add_incident_report": {
        // emp_add_incident / add_incident_report (legacy alias)
        const staffId = String(payload.staff_id || "");
        const severity = String(payload.severity || "low");
        const description = String(payload.description || "");
        const actionTaken = payload.action_taken ? String(payload.action_taken) : null;
        const petId = payload.pet_id ? String(payload.pet_id) : null;
        const appointmentId = payload.appointment_id ? String(payload.appointment_id) : null;
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.crm_staff_incident_reports
             (id, tenant_id, staff_id, appointment_id, pet_id, severity, description,
              action_taken, created_by, created_at)
           VALUES (gen_random_uuid(), $1, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7,
                   $8::uuid, now())
           RETURNING id`,
          [resolveTenantId(req), staffId, appointmentId, petId, severity, description, actionTaken, actorId],
        );
        const incidentId = rows[0]?.id ?? null;
        if (!incidentId) {
          return NextResponse.json({ ok: false, error: "Incident report could not be recorded — the report was not saved" }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "crm_staff_incident_reports", recordId: incidentId, afterData: { staffId, severity, description }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, incidentId, staffId, severity });
      }

      // ───────────────────────────────────────────────────────────────────
      // SERVICES / SURCHARGES / PRICING handlers (CMS-flavored)
      // ───────────────────────────────────────────────────────────────────

      case "add_service": {
        // cms_add_service → add_service
        const name = String(payload.name || "");
        const description = payload.description ? String(payload.description) : null;
        const defaultPrice = Number(payload.default_price ?? payload.base_price ?? 0);
        const defaultDuration = Number(payload.default_duration_minutes ?? payload.duration_minutes ?? 30);
        const category = payload.category ? String(payload.category) : "grooming";
        const code = String(payload.code || name.toUpperCase().replace(/\s+/g, "_").slice(0, 20));
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.crm_services
             (id, tenant_id, name, code, description, category, default_duration_minutes,
              default_price, deposit_required, default_deposit_amount, is_active, created_at)
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, false, 0, true, now())
           RETURNING id`,
          [resolveTenantId(req), name, code, description, category, defaultDuration, defaultPrice],
        );
        const serviceId = rows[0]?.id ?? null;
        if (!serviceId) {
          return NextResponse.json({ ok: false, error: `Service "${name}" could not be created — the service was not saved` }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "crm_services", recordId: serviceId, afterData: { name, code, defaultPrice, defaultDuration }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, serviceId, name, code, defaultPrice, defaultDuration });
      }

      case "edit_pricing": {
        // cms_edit_pricing → edit_pricing
        const serviceId = String(payload.service_id || "");
        const defaultPrice = payload.default_price !== undefined ? Number(payload.default_price) : null;
        const defaultDuration = payload.default_duration_minutes !== undefined ? Number(payload.default_duration_minutes) : null;
        const updated = await pgExec(
          `UPDATE public.crm_services
              SET default_price = COALESCE($1, default_price),
                  default_duration_minutes = COALESCE($2, default_duration_minutes),
                  updated_at = now()
            WHERE id = $3::uuid AND tenant_id = $4`,
          [defaultPrice, defaultDuration, serviceId, resolveTenantId(req)],
        );
        await auditAction({ action, domain: "crm", tableName: "crm_services", recordId: serviceId, afterData: { defaultPrice, defaultDuration }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, serviceId, updated });
      }

      case "add_surcharge": {
        // cms_add_surcharge → add_surcharge
        const code = String(payload.code || `SC-${Date.now().toString(36).toUpperCase()}`);
        const name = String(payload.name || payload.surcharge_type || "Surcharge");
        const description = payload.description ? String(payload.description) : null;
        // CHECK constraint: calc_method IN ('flat_amount','percent_of_service','per_minute')
        // CHECK constraint: surcharge_type IN ('weekend','holiday','severe_matting','senior_pet',
        //   'aggressive_pet','late_pickup','no_show','express','de_shedding','flea_treatment',
        //   'special_handling','travel','other')
        const VALID_CALC = new Set(["flat_amount", "percent_of_service", "per_minute"]);
        const VALID_TYPE = new Set(["weekend","holiday","severe_matting","senior_pet","aggressive_pet","late_pickup","no_show","express","de_shedding","flea_treatment","special_handling","travel","other"]);
        let calcMethod = String(payload.calc_method || "flat_amount");
        if (!VALID_CALC.has(calcMethod)) calcMethod = "flat_amount";
        let surchargeType = String(payload.surcharge_type || "other");
        if (!VALID_TYPE.has(surchargeType)) surchargeType = "other";
        const amount = Number(payload.amount || 0);
        const percent = Number(payload.percent || 0);
        const autoApply = Boolean(payload.auto_apply ?? false);
        const taxable = Boolean(payload.taxable ?? false);
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.crm_surcharges
             (id, tenant_id, code, name, description, surcharge_type, calc_method, amount,
              percent, auto_apply, requires_approval, taxable, commissionable, is_active, created_at)
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, false, $10, false, true, now())
           RETURNING id`,
          [resolveTenantId(req), code, name, description, surchargeType, calcMethod, amount, percent, autoApply, taxable],
        );
        const surchargeId = rows[0]?.id ?? null;
        if (!surchargeId) {
          return NextResponse.json({ ok: false, error: `Surcharge ${code} could not be created — the surcharge was not saved` }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "crm_surcharges", recordId: surchargeId, afterData: { code, name, amount, percent, calcMethod }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, surchargeId, code, name });
      }

      // ───────────────────────────────────────────────────────────────────
      // MAGIC LINK handler
      // ───────────────────────────────────────────────────────────────────

      case "send_magic_link":
      case "magic_link": {
        // sys_send_magic_link / portal_send_magic_link → send_magic_link
        // ALSO accept "magic_link" (frontend registry ID `cust-magic-link`
        // prefix-strips `cust_` → `magic_link`).
        // Generates a one-time token, stores its SHA-256 hash in
        // portal_magic_links (we never store the raw token), and queues
        // an email via crm_messages. The actual email delivery is handled
        // by the Resend integration reading from crm_messages.
        const email = String(payload.email || "");
        const customerId = payload.customer_id ? String(payload.customer_id) : null;
        const purpose = String(payload.purpose || "magic_link");
        const ttlHours = Number(payload.ttl_hours || 24);
        const crypto = await import("crypto");
        const rawToken = crypto.randomBytes(32).toString("hex");
        const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
        const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.portal_magic_links
             (id, tenant_id, customer_id, purpose, token_hash, expires_at, requested_by, created_at)
           VALUES (gen_random_uuid(), $1, $2::uuid, $3, $4, $5, $6::uuid, now())
           RETURNING id`,
          [resolveTenantId(req), customerId, purpose, tokenHash, expiresAt, actorId],
        );
        const linkId = rows[0]?.id ?? null;
        if (!linkId) {
          return NextResponse.json({ ok: false, error: "Magic link could not be created — no link was generated and no email was queued" }, { status: 500 });
        }
        // Queue the email — the Resend cron picks up status='queued' rows
        await pgExec(
          `INSERT INTO public.crm_messages
             (id, tenant_id, customer_id, channel, direction, status, to_address,
              subject, body, provider, sent_at, created_at)
           VALUES (gen_random_uuid(), $1, $2::uuid, 'email', 'outbound', 'queued', $3,
                   'Your magic link to AllAboutPawz',
                   $4, 'resend', now(), now())`,
          [resolveTenantId(req), customerId, email, `Click here to sign in: https://www.aapawz.com/magic?token=${rawToken}`],
        );
        await auditAction({ action, domain: "crm", tableName: "portal_magic_links", recordId: linkId, afterData: { email, purpose, expiresAt }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, linkId, email, expiresAt, message: "Magic link generated — email queued for delivery" });
      }

      // ───────────────────────────────────────────────────────────────────
      // AUTOMATION / SCHEDULED-JOB handlers
      // Each "run_* automation" handler:
      //   1. SELECTs the affected rows
      //   2. INSERTs a queued crm_messages row for each customer
      //   3. Marks each affected row's reminder_sent_at so the next run
      //      doesn't double-send.
      // ───────────────────────────────────────────────────────────────────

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
        const tenant = resolveTenantId(req);
        const dryRun = payload.dry_run === true;
        const provider = await getEmailProviderSettings(tenant);
        if (!provider.resendApiKey) {
          return NextResponse.json({ ok: false, error: "Email not configured", detail: "Set a Resend API key at Admin → Settings → Email" }, { status: 503 });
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
        await auditAction({ action, domain: "crm", tableName: "crm_appointments", recordId: null, afterData: { candidates: appts.length, dryRun, ...tally }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({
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
        const tenant = resolveTenantId(req);
        const dryRun = payload.dry_run === true;
        const provider = await getEmailProviderSettings(tenant);
        if (!provider.resendApiKey) {
          return NextResponse.json({ ok: false, error: "Email not configured", detail: "Set a Resend API key at Admin → Settings → Email" }, { status: 503 });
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
        await auditAction({ action, domain: "crm", tableName: "crm_pets", recordId: null, afterData: { pets: rows.length, customers: groups.size, dryRun, ...tally }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({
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
        const tenant = resolveTenantId(req);
        const dryRun = payload.dry_run === true;
        const provider = await getEmailProviderSettings(tenant);
        if (!provider.resendApiKey) {
          return NextResponse.json({ ok: false, error: "Email not configured", detail: "Set a Resend API key at Admin → Settings → Email" }, { status: 503 });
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
        await auditAction({ action, domain: "crm", tableName: "crm_pet_vaccinations", recordId: null, afterData: { vaccinations: rows.length, customers: groups.size, dryRun, ...tally }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({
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
        // finance route: overdue invoices from public.invoices — the
        // table the Invoices UI reads. This handler used to read the
        // legacy acct_ar_invoices table instead; verified live
        // 2026-10-13, that table holds 2 rows under the master tenant
        // and NONE of them resolve to a customer email, while
        // public.invoices holds the real overdue set. The 7-day outbox
        // dedupe is shared with the finance batch, so running both
        // never double-sends. (Previously: note-only.)
        const tenant = resolveTenantId(req);
        const dryRun = payload.dry_run === true;
        const provider = await getEmailProviderSettings(tenant);
        if (!provider.resendApiKey) {
          return NextResponse.json({ ok: false, error: "Email not configured", detail: "Set a Resend API key at Admin → Settings → Email" }, { status: 503 });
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
        await auditAction({ action, domain: "acct", tableName: "invoices", recordId: null, afterData: { candidates: invoices.length, dryRun, ...tally }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({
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
        const tenant = resolveTenantId(req);
        const dryRun = payload.dry_run === true;
        const provider = await getEmailProviderSettings(tenant);
        if (!provider.resendApiKey) {
          return NextResponse.json({ ok: false, error: "Email not configured", detail: "Set a Resend API key at Admin → Settings → Email" }, { status: 503 });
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
        await auditAction({ action, domain: "crm", tableName: "crm_customers", recordId: null, afterData: { candidates: rows.length, dryRun, ...tally }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({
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
        const tenant = resolveTenantId(req);
        const dryRun = payload.dry_run === true;
        const provider = await getEmailProviderSettings(tenant);
        if (!provider.resendApiKey) {
          return NextResponse.json({ ok: false, error: "Email not configured", detail: "Set a Resend API key at Admin → Settings → Email" }, { status: 503 });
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
        await auditAction({ action, domain: "crm", tableName: "crm_unsigned_documents", recordId: null, afterData: { documents: rows.length, customers: groups.size, dryRun, ...tally }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({
          ok: true, ...tally, count: tally.sent, documents: rows.length, dryRun,
          message: rows.length === 0
            ? "No unsigned documents pending — nothing sent"
            : dryRun
              ? `Dry run — no emails sent. Would email ${tally.sent} document reminder(s) covering ${rows.length} document(s); ${tally.skipped_no_email} skipped (no email on file); ${tally.skipped_recent} skipped (already reminded this week)`
              : tallyMessage(tally, tally.sent === 1 ? "document reminder" : "document reminders"),
        });
      }

      case "run_duplicate_detection":
      case "run_duplicate": {
        // sys_run_duplicate_detection → run_duplicate_detection (legacy alias run_duplicate)
        const dupes = await pgQuery<{ email: string; cnt: string }>(
          `SELECT lower(email) AS email, COUNT(*)::text AS cnt
             FROM public.crm_customers
            WHERE tenant_id = $1 AND is_active = true AND email IS NOT NULL
            GROUP BY lower(email)
            HAVING COUNT(*) > 1
            LIMIT 50`,
          [resolveTenantId(req)],
        );
        await auditAction({ action, domain: "crm", tableName: "crm_customers", recordId: null, afterData: { count: dupes.length, duplicates: dupes }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, count: dupes.length, duplicates: dupes, message: `Detected ${dupes.length} duplicate email clusters` });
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
        const tenant = resolveTenantId(req);
        const dryRun = payload.dry_run === true;
        const provider = await getEmailProviderSettings(tenant);
        if (!provider.resendApiKey) {
          return NextResponse.json({ ok: false, error: "Email not configured", detail: "Set a Resend API key at Admin → Settings → Email" }, { status: 503 });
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
        await auditAction({ action, domain: "crm", tableName: "crm_customers", recordId: null, afterData: { candidates: rows.length, dryRun, ...tally }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({
          ok: true, ...tally, count: tally.sent, dryRun,
          message: rows.length === 0
            ? "No customers lapsed 90+ days — nothing sent"
            : dryRun
              ? `Dry run — no emails sent. Would email ${tally.sent} win-back offer(s); ${tally.skipped_no_email} skipped (no email on file); ${tally.skipped_recent} skipped (already sent this month)`
              : tallyMessage(tally, tally.sent === 1 ? "win-back offer" : "win-back offers"),
        });
      }

      // ───────────────────────────────────────────────────────────────────
      // MODULE 8 REMAINING — Org/Settings: business profile, branding,
      // roles, 2FA reset, user suspend, deposit/cancellation/no-show
      // policies, system health, backup, quick links.
      // ───────────────────────────────────────────────────────────────────

      case "edit_business_profile": {
        // Update the tenant's default location (business name, phone, email, address).
        const locationId = payload.location_id ? String(payload.location_id) : null;
        const name = payload.name ? String(payload.name) : null;
        const phone = payload.phone ? String(payload.phone) : null;
        const email = payload.email ? String(payload.email) : null;
        const addressLine1 = payload.address_line1 ? String(payload.address_line1) : null;
        const city = payload.city ? String(payload.city) : null;
        const state = payload.state ? String(payload.state) : null;
        const postalCode = payload.postal_code ? String(payload.postal_code) : null;
        // If no location_id, update the first (default) location
        const targetId = locationId || (await pgQuery<{ id: string }>(`SELECT id FROM public.crm_locations WHERE tenant_id = $1 ORDER BY created_at LIMIT 1`, [resolveTenantId(req)]))[0]?.id;
        if (!targetId) return NextResponse.json({ ok: false, error: "No location found" }, { status: 404 });
        const updated = await pgExec(
          `UPDATE public.crm_locations SET name = COALESCE($1, name), phone = COALESCE($2, phone),
              email = COALESCE($3, email), address_line1 = COALESCE($4, address_line1),
              city = COALESCE($5, city), state = COALESCE($6, state), postal_code = COALESCE($7, postal_code),
              updated_at = now() WHERE id = $8::uuid AND tenant_id = $9`,
          [name, phone, email, addressLine1, city, state, postalCode, targetId, resolveTenantId(req)],
        );
        await auditAction({ action, domain: "crm", tableName: "crm_locations", recordId: targetId, afterData: { name, phone, email, updated }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, locationId: targetId, updated });
      }

      case "edit_branding": {
        // Store branding settings (logo_url, brand_color, tagline) as
        // cms_global_content key-value pairs.
        const logoUrl = payload.logo_url ? String(payload.logo_url) : null;
        const brandColor = payload.brand_color ? String(payload.brand_color) : null;
        const tagline = payload.tagline ? String(payload.tagline) : null;
        let updated = 0;
        const pairs: Array<[string, string | null]> = [["branding_logo_url", logoUrl], ["branding_color", brandColor], ["branding_tagline", tagline]];
        for (const [key, val] of pairs) {
          if (val !== null) {
            const rows = await pgQuery<{ id: string }>(
              `INSERT INTO public.cms_global_content (id, tenant_id, content_key, label, value_text, content_group, locale, created_at, updated_at)
               VALUES (gen_random_uuid(), $1, $2, $3, $4, 'general', 'en', now(), now())
               ON CONFLICT (tenant_id, content_key, locale) DO UPDATE SET value_text = EXCLUDED.value_text, updated_at = now() RETURNING id`,
              [resolveTenantId(req), key, key.replace(/_/g, ' '), val],
            );
            if (rows[0]?.id) updated++;
          }
        }
        await auditAction({ action, domain: "crm", tableName: "cms_global_content", recordId: null, afterData: { logoUrl, brandColor, tagline, updated }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, updated, message: `${updated} branding settings saved` });
      }

      case "edit_role": {
        // Grant or revoke a module permission for a staff member.
        // Uses platform_module_permissions table.
        const staffId = String(payload.staff_id || "");
        const moduleCode = String(payload.module_code || "");
        const accessLevel = String(payload.access_level || "read");
        const action2 = String(payload.grant_or_revoke || "grant");
        if (action2 === "revoke") {
          const deleted = await pgExec(
            `DELETE FROM public.platform_module_permissions WHERE staff_id = $1::uuid AND module_code = $2 AND tenant_id = $3`,
            [staffId, moduleCode, resolveTenantId(req)],
          );
          await auditAction({ action: "edit_role_revoke", domain: "crm", tableName: "platform_module_permissions", recordId: staffId, afterData: { moduleCode, accessLevel, deleted }, actorUserId: actorId, ipAddress: ip });
          return NextResponse.json({ ok: true, staffId, moduleCode, action: "revoked", deleted });
        }
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.platform_module_permissions (id, tenant_id, staff_id, module_code, access_level, granted_by, granted_at)
           VALUES (gen_random_uuid(), $1, $2::uuid, $3, $4, $5::uuid, now())
           ON CONFLICT (tenant_id, staff_id, module_code) DO UPDATE SET access_level = EXCLUDED.access_level, granted_by = EXCLUDED.granted_by, granted_at = now()
           RETURNING id`,
          [resolveTenantId(req), staffId, moduleCode, accessLevel, actorId],
        );
        const permId = rows[0]?.id ?? null;
        if (!permId) {
          return NextResponse.json({ ok: false, error: `Permission for ${moduleCode} could not be granted — the grant was not saved` }, { status: 500 });
        }
        await auditAction({ action: "edit_role_grant", domain: "crm", tableName: "platform_module_permissions", recordId: permId, afterData: { staffId, moduleCode, accessLevel }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, permId, staffId, moduleCode, accessLevel, message: `Permission ${accessLevel} granted for ${moduleCode}` });
      }

      case "reset_2fa": {
        // Reset 2FA for a user — logs the request (actual 2FA reset
        // requires Supabase admin API which is outside the scope of
        // this route). We log it as a crm_notes entry on the staff.
        const staffId = String(payload.staff_id || "");
        const updated = await pgExec(
          `UPDATE public.crm_staff SET notes = COALESCE(notes || ' | ', '') || '2FA reset requested at ' || now()::text WHERE id = $1::uuid AND tenant_id = $2`,
          [staffId, resolveTenantId(req)],
        );
        await auditAction({ action, domain: "crm", tableName: "crm_staff", recordId: staffId, afterData: { resetRequested: true, updated }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, staffId, updated, message: "2FA reset request logged — use Supabase admin to complete" });
      }

      case "suspend_user": {
        // Suspend a staff member by setting is_active=false.
        const staffId = String(payload.staff_id || "");
        const reason = payload.reason ? String(payload.reason) : null;
        const updated = await pgExec(
          `UPDATE public.crm_staff SET is_active = false, notes = COALESCE(notes || ' | ', '') || $1 WHERE id = $2::uuid AND tenant_id = $3`,
          [reason ? `Suspended: ${reason} at ${new Date().toISOString()}` : `Suspended at ${new Date().toISOString()}`, staffId, resolveTenantId(req)],
        );
        await auditAction({ action, domain: "crm", tableName: "crm_staff", recordId: staffId, afterData: { suspended: true, reason, updated }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, staffId, updated, message: updated ? "User suspended" : "Staff not found" });
      }

      case "edit_deposit_settings": {
        // Store deposit policy settings as cms_global_content.
        const defaultAmount = payload.default_deposit_amount !== undefined ? String(payload.default_deposit_amount) : null;
        const required = payload.deposit_required !== undefined ? String(payload.deposit_required) : null;
        let updated = 0;
        if (defaultAmount) {
          const saved = await pgExec(`INSERT INTO public.cms_global_content (id, tenant_id, content_key, label, value_text, content_group, locale, created_at, updated_at) VALUES (gen_random_uuid(), $1, 'deposit_default_amount', 'Default Deposit Amount', $2, 'general', 'en', now(), now()) ON CONFLICT (tenant_id, content_key, locale) DO UPDATE SET value_text = EXCLUDED.value_text, updated_at = now()`, [resolveTenantId(req), defaultAmount]);
          if (saved) updated++;
        }
        if (required) {
          const saved = await pgExec(`INSERT INTO public.cms_global_content (id, tenant_id, content_key, label, value_text, content_group, locale, created_at, updated_at) VALUES (gen_random_uuid(), $1, 'deposit_required', 'Deposit Required', $2, 'general', 'en', now(), now()) ON CONFLICT (tenant_id, content_key, locale) DO UPDATE SET value_text = EXCLUDED.value_text, updated_at = now()`, [resolveTenantId(req), required]);
          if (saved) updated++;
        }
        await auditAction({ action, domain: "crm", tableName: "cms_global_content", recordId: null, afterData: { defaultAmount, required, updated }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, updated, message: `${updated} deposit settings saved` });
      }

      case "edit_cancellation_policy": {
        const windowHours = payload.cancellation_window_hours !== undefined ? String(payload.cancellation_window_hours) : null;
        const fee = payload.cancellation_fee !== undefined ? String(payload.cancellation_fee) : null;
        let updated = 0;
        if (windowHours) { const saved = await pgExec(`INSERT INTO public.cms_global_content (id, tenant_id, content_key, label, value_text, content_group, locale, created_at, updated_at) VALUES (gen_random_uuid(), $1, 'cancellation_window_hours', 'Cancellation Window (Hours)', $2, 'general', 'en', now(), now()) ON CONFLICT (tenant_id, content_key, locale) DO UPDATE SET value_text = EXCLUDED.value_text, updated_at = now()`, [resolveTenantId(req), windowHours]); if (saved) updated++; }
        if (fee) { const saved = await pgExec(`INSERT INTO public.cms_global_content (id, tenant_id, content_key, label, value_text, content_group, locale, created_at, updated_at) VALUES (gen_random_uuid(), $1, 'cancellation_fee', 'Cancellation Fee', $2, 'general', 'en', now(), now()) ON CONFLICT (tenant_id, content_key, locale) DO UPDATE SET value_text = EXCLUDED.value_text, updated_at = now()`, [resolveTenantId(req), fee]); if (saved) updated++; }
        await auditAction({ action, domain: "crm", tableName: "cms_global_content", recordId: null, afterData: { windowHours, fee, updated }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, updated, message: `${updated} cancellation policy settings saved` });
      }

      case "edit_no_show_penalty": {
        const fee = payload.no_show_fee !== undefined ? String(payload.no_show_fee) : null;
        const gracePeriod = payload.no_show_grace_period !== undefined ? String(payload.no_show_grace_period) : null;
        let updated = 0;
        if (fee) { const saved = await pgExec(`INSERT INTO public.cms_global_content (id, tenant_id, content_key, label, value_text, content_group, locale, created_at, updated_at) VALUES (gen_random_uuid(), $1, 'no_show_fee', 'No-Show Fee', $2, 'general', 'en', now(), now()) ON CONFLICT (tenant_id, content_key, locale) DO UPDATE SET value_text = EXCLUDED.value_text, updated_at = now()`, [resolveTenantId(req), fee]); if (saved) updated++; }
        if (gracePeriod) { const saved = await pgExec(`INSERT INTO public.cms_global_content (id, tenant_id, content_key, label, value_text, content_group, locale, created_at, updated_at) VALUES (gen_random_uuid(), $1, 'no_show_grace_period', 'No-Show Grace Period (min)', $2, 'general', 'en', now(), now()) ON CONFLICT (tenant_id, content_key, locale) DO UPDATE SET value_text = EXCLUDED.value_text, updated_at = now()`, [resolveTenantId(req), gracePeriod]); if (saved) updated++; }
        await auditAction({ action, domain: "crm", tableName: "cms_global_content", recordId: null, afterData: { fee, gracePeriod, updated }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, updated, message: `${updated} no-show penalty settings saved` });
      }

      case "view_system_health": {
        // Query key tables for row counts to surface system health.
        const tables = ["crm_customers", "crm_appointments", "crm_pets", "commerce_orders", "commerce_payments", "acct_ar_invoices", "commerce_gift_cards", "crm_staff", "erp_inventory_movements"];
        const health: Array<{ table: string; rowCount: number }> = [];
        for (const t of tables) {
          const r = await pgQuery<{ n: string }>(`SELECT COUNT(*)::text AS n FROM public.${t} WHERE tenant_id = $1`, [resolveTenantId(req)]);
          health.push({ table: t, rowCount: Number(r[0]?.n || 0) });
        }
        // Check for recent audit log activity (last hour)
        const auditCount = await pgQuery<{ n: string }>(`SELECT COUNT(*)::text AS n FROM public.crm_audit_log WHERE tenant_id = $1 AND occurred_at >= now() - INTERVAL '1 hour'`, [resolveTenantId(req)]);
        const result = { tables: health, recentAuditEntries: Number(auditCount[0]?.n || 0), status: "healthy" };
        await auditAction({ action, domain: "crm", tableName: null, recordId: null, afterData: { tableCount: health.length, recentAuditEntries: result.recentAuditEntries }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, systemHealth: result });
      }

      case "run_backup": {
        // REAL BACKUP: delegates to the per-tenant backup engine
        // (src/lib/backups/engine.ts). Backups are a paid add-on — the
        // engine enforces tenants.backup_addon_enabled, archives the
        // tenant's operational tables as JSON to the private tenant-backups
        // bucket, and records the run in platform_backups. Entitled tenants
        // get a real backup with real size/counts; non-entitled tenants get
        // the upsell refusal; a failed run surfaces the real error.
        const tenant = resolveTenantId(req);
        const backupType = String(payload.backup_type || "full");
        try {
          const result = await runTenantBackup(tenant, { requestedBy: actorId, backupType, source: "quick_action" });
          await auditAction({ action, domain: "crm", tableName: "platform_backups", recordId: result.id, afterData: { backupType, status: "completed", sizeBytes: result.sizeBytes, totalRows: result.totalRows, tableCount: result.tableCount, storagePath: result.storagePath }, actorUserId: actorId, ipAddress: ip });
          const mb = (result.sizeBytes / (1024 * 1024)).toFixed(2);
          return NextResponse.json({
            ok: true,
            backup: { id: result.id, status: result.status, sizeBytes: result.sizeBytes, totalRows: result.totalRows, tableCount: result.tableCount, storagePath: result.storagePath, completedAt: result.completedAt },
            message: `Backup completed — ${result.tableCount} tables, ${result.totalRows.toLocaleString()} rows, ${mb} MB archived. Download it from Settings → Backups.`,
          });
        } catch (e: any) {
          if (e instanceof BackupNotEntitledError) {
            await auditAction({ action, domain: "crm", tableName: "platform_backups", recordId: null, afterData: { backupType, status: "refused_not_entitled" }, actorUserId: actorId, ipAddress: ip });
            return NextResponse.json({ ok: false, upsell: true, error: BACKUP_UPSELL_MESSAGE, backupType, status: "not_entitled" }, { status: 403 });
          }
          await auditAction({ action, domain: "crm", tableName: "platform_backups", recordId: e?.backupId || null, afterData: { backupType, status: "failed", error: e?.message || "Backup failed" }, actorUserId: actorId, ipAddress: ip });
          return NextResponse.json({ ok: false, error: e?.message || "Backup failed", backupType, status: "failed", backupId: e?.backupId || null }, { status: 500 });
        }
      }

      case "view_quick_links": {
        const rows = await pgQuery<{ id: string; label: string; url: string | null; icon: string | null; sort_order: number; is_active: boolean }>(
          `SELECT id, label, url, icon, sort_order, is_active FROM public.platform_quick_links WHERE tenant_id = $1 AND is_active = true ORDER BY sort_order`,
          [resolveTenantId(req)],
        );
        const links = rows.map(r => ({ id: r.id, label: r.label, url: r.url, icon: r.icon, sortOrder: r.sort_order, isActive: r.is_active }));
        await auditAction({ action, domain: "crm", tableName: "platform_quick_links", recordId: null, afterData: { count: links.length }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, quickLinks: links, total: links.length });
      }

      default:
        return NextResponse.json({ error: `Unknown action: ${action} (short: ${shortAction})` }, { status: 400 });
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[system/actions] ${action} failed:`, msg);
    return NextResponse.json({ error: msg, action }, { status: 500 });
  }
}
