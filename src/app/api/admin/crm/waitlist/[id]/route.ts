import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg, platformAudit } from "@/lib/crm/enterprise";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WAITLIST_STATUSES = ["waiting", "offered", "booked", "expired", "cancelled"] as const;

// PATCH /api/admin/crm/waitlist/[id] — move a queue row through its real
// status vocabulary (crm_waitlist_status_check). "Remove from waitlist" is
// status='cancelled' — the row stays on record, it leaves the active queue.
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await requireModuleApi("customers", "write"); if (g) return g;
  const { id } = await ctx.params;
  let body: any; try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const status = String(body?.status || "");
  if (!WAITLIST_STATUSES.includes(status as any)) {
    return NextResponse.json({ error: `status must be one of ${WAITLIST_STATUSES.join(", ")}` }, { status: 400 });
  }
  return withPg(async (c) => {
    const r = await c.query(
      `UPDATE public.crm_waitlist SET status = $3, updated_at = now()
        WHERE tenant_id = $1 AND id = $2::uuid
        RETURNING id::text, status`,
      [resolveTenantId(req), id, status],
    );
    if (!r.rows[0]) return NextResponse.json({ error: "Waitlist entry not found" }, { status: 404 });
    return NextResponse.json({ ok: true, id: r.rows[0].id, status: r.rows[0].status });
  }).then((r) => r ?? NextResponse.json({ error: "DB unavailable" }, { status: 503 })).catch((e) => NextResponse.json({ error: e?.message }, { status: 500 }));
}

// POST /api/admin/crm/waitlist/[id]/convert — book a real appointment from
// the queue row through the same writes the appointment create path makes:
// a crm_appointments row (status 'scheduled') plus crm_appointment_pets /
// crm_appointment_services join rows for the pet/service the queue row
// holds, then the queue row flips to 'booked'. All in one transaction.
// Body: { starts_at?: ISO } — falls back to the row's requested_start_at;
// with neither, the conversion refuses instead of inventing a slot.
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await requireModuleApi("appointments", "write"); if (g) return g;
  const { id } = await ctx.params;
  let body: any = {}; try { body = await req.json(); } catch { /* empty body is fine */ }
  const tenant = resolveTenantId(req);
  return withPg(async (c) => {
    await c.query("BEGIN");
    try {
      const w = await c.query(
        `SELECT id::text, customer_id::text, pet_id::text, service_id::text,
                location_id::text, preferred_groomer_id::text, requested_start_at, requested_end_at, status, notes
           FROM public.crm_waitlist
          WHERE tenant_id = $1 AND id = $2::uuid FOR UPDATE`,
        [tenant, id],
      );
      const row = w.rows[0];
      if (!row) { await c.query("ROLLBACK"); return NextResponse.json({ error: "Waitlist entry not found" }, { status: 404 }); }
      if (row.status === "booked") { await c.query("ROLLBACK"); return NextResponse.json({ error: "This waitlist entry has already been converted to an appointment" }, { status: 409 }); }
      if (row.status === "cancelled" || row.status === "expired") { await c.query("ROLLBACK"); return NextResponse.json({ error: `This waitlist entry is ${row.status} and can no longer be booked` }, { status: 409 }); }

      const startsAtRaw = body?.starts_at || body?.startsAt || row.requested_start_at;
      if (!startsAtRaw) {
        await c.query("ROLLBACK");
        return NextResponse.json({ error: "No appointment time available — the waitlist entry has no requested time and none was supplied" }, { status: 400 });
      }
      const startsAt = new Date(startsAtRaw);
      if (Number.isNaN(startsAt.getTime())) { await c.query("ROLLBACK"); return NextResponse.json({ error: "Invalid appointment start time" }, { status: 400 }); }
      const endsAt = row.requested_end_at ? new Date(row.requested_end_at) : new Date(startsAt.getTime() + 60 * 60 * 1000);

      let unitPrice = 0;
      if (row.service_id) {
        const svc = await c.query(
          `SELECT default_price::float8 AS price FROM public.crm_services WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
          [tenant, row.service_id],
        );
        unitPrice = Number(svc.rows[0]?.price) || 0;
      }

      const appt = await c.query(
        `INSERT INTO public.crm_appointments
           (id, tenant_id, customer_id, location_id, assigned_groomer_id,
            appointment_number, starts_at, ends_at, status,
            subtotal, total, amount_paid, outstanding_amount, currency,
            source_channel, internal_notes, created_at, updated_at)
         VALUES (gen_random_uuid(), $1, $2::uuid, $3::uuid, $4::uuid,
                 'APT-' || upper(to_hex(extract(epoch from now())::bigint)),
                 $5, $6, 'scheduled', $7, $7, 0, $7, 'USD',
                 'waitlist', $8, now(), now())
         RETURNING id::text`,
        [tenant, row.customer_id, row.location_id, row.preferred_groomer_id,
         startsAt.toISOString(), endsAt.toISOString(), unitPrice, row.notes || null],
      );
      if (!appt.rows[0]) { await c.query("ROLLBACK").catch(() => {}); return NextResponse.json({ error: "Appointment could not be created" }, { status: 500 }); }
      const appointmentId = appt.rows[0].id;

      if (row.pet_id) {
        await c.query(
          `INSERT INTO public.crm_appointment_pets (tenant_id, appointment_id, pet_id, sequence_no)
           VALUES ($1, $2::uuid, $3::uuid, 1) ON CONFLICT DO NOTHING`,
          [tenant, appointmentId, row.pet_id],
        );
      }
      if (row.service_id) {
        await c.query(
          `INSERT INTO public.crm_appointment_services
             (tenant_id, appointment_id, service_id, quantity, unit_price, total, status)
           VALUES ($1, $2::uuid, $3::uuid, 1, $4, $4, 'scheduled')`,
          [tenant, appointmentId, row.service_id, unitPrice],
        );
      }
      await c.query(
        `INSERT INTO public.crm_appointment_status_history
           (id, tenant_id, appointment_id, from_status, to_status, changed_at, reason)
         VALUES (gen_random_uuid(), $1, $2::uuid, NULL, 'scheduled', now(), $3)`,
        [tenant, appointmentId, `Booked from waitlist entry ${id}`],
      );
      await c.query(
        `UPDATE public.crm_waitlist SET status = 'booked', updated_at = now() WHERE tenant_id = $1 AND id = $2::uuid`,
        [tenant, id],
      );
      try { await c.query("SAVEPOINT audit_sp"); await platformAudit(c, { action: "crm.waitlist.converted", targetType: "crm_waitlist", targetId: id, actorRole: "admin", metadata: { appointmentId } }); await c.query("RELEASE SAVEPOINT audit_sp"); } catch { await c.query("ROLLBACK TO SAVEPOINT audit_sp").catch(() => {}); }
      await c.query("COMMIT");
      return NextResponse.json({ ok: true, appointmentId, waitlistId: id, status: "booked" }, { status: 201 });
    } catch (e: any) {
      await c.query("ROLLBACK").catch(() => {});
      return NextResponse.json({ error: e?.message }, { status: 500 });
    }
  }).then((r) => r ?? NextResponse.json({ error: "DB unavailable" }, { status: 503 })).catch((e) => NextResponse.json({ error: e?.message }, { status: 500 }));
}
