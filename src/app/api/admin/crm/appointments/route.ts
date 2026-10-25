import { NextRequest, NextResponse } from "next/server";
import { adminList, adminCreate, adminQuery, resolveTenantId} from "@/lib/admin-api";
import { requireAdminApi } from "@/lib/admin/gate";
import { withPg } from "@/lib/crm/enterprise";
import {
  loadCommitmentLensRows,
  normalizeLensState,
  renderLensLabel,
  visibleLensFields,
} from "@/lib/booking/lenses";

const TABLE = "crm_appointments";
const SCHEMA = "public";
const SEARCH_COLS = ["status", "service_name"];

// Enriched list (?enrich=1): raw crm_appointments rows carry no pet, service,
// groomer, or location names — those live in crm_appointment_pets /
// crm_appointment_services / crm_staff / crm_locations. Consumers that render
// names (e.g. the admin customer profile) opt in here; the default list
// behavior above is unchanged.
async function enrichedList(req: NextRequest) {
  // Admin gate: the default list path is gated in adminList, but this
  // enriched path reads crm rows directly, so it carries its own gate.
  const gate = await requireAdminApi();
  if (gate) return gate;
  const { searchParams } = new URL(req.url);
  const customerId = searchParams.get("customer_id");
  const tenant = resolveTenantId(req);
  try {
    const out = await withPg(async (client) => {
      const where = customerId ? "AND a.customer_id = $2::uuid" : "";
      const params: unknown[] = customerId ? [tenant, customerId] : [tenant];
      const r = await client.query(
        `SELECT a.id::text, a.appointment_number, a.starts_at, a.ends_at, a.status,
                a.total, a.amount_paid, a.assigned_groomer_id::text,
                a.customer_id::text, a.deposit_amount, a.outstanding_amount,
                a.subtotal, a.tax_total, a.customer_notes, a.internal_notes,
                a.booking_outcome, a.lost_reason_id::text, a.service_type_confirmed,
                a.payment_method_confirmed, a.ends_at, a.cancellation_reason,
                a.checked_in_at,
                (SELECT COUNT(*)::int FROM public.crm_appointments x
                  WHERE x.customer_id = a.customer_id AND x.tenant_id = a.tenant_id
                    AND x.status = 'no_show'
                    AND date_trunc('month', x.starts_at) = date_trunc('month', now())) AS no_show_this_month,
                a.pickup_notification_sent_at, a.processed_payment_sent_at, a.thank_you_sent_at,
                (SELECT NULLIF(trim(COALESCE(c.first_name, '') || ' ' || COALESCE(c.last_name, '')), '')
                   FROM public.crm_customers c
                  WHERE c.id = a.customer_id AND c.tenant_id = a.tenant_id) AS customer_name,
                (SELECT c.email FROM public.crm_customers c
                  WHERE c.id = a.customer_id AND c.tenant_id = a.tenant_id) AS customer_email,
                (SELECT c.phone FROM public.crm_customers c
                  WHERE c.id = a.customer_id AND c.tenant_id = a.tenant_id) AS customer_phone,
                (SELECT ap.pet_id::text FROM public.crm_appointment_pets ap
                  WHERE ap.appointment_id = a.id
                  ORDER BY ap.sequence_no NULLS LAST LIMIT 1) AS pet_id,
                (SELECT p.breed FROM public.crm_appointment_pets ap
                   JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
                  WHERE ap.appointment_id = a.id
                  ORDER BY ap.sequence_no NULLS LAST LIMIT 1) AS pet_breed,
                (SELECT string_agg(p.name, ', ') FROM public.crm_appointment_pets ap
                   JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
                  WHERE ap.appointment_id = a.id) AS pet_names,
                (SELECT string_agg(sv.name, ', ') FROM public.crm_appointment_services aps
                   JOIN public.crm_services sv ON sv.id = aps.service_id AND sv.tenant_id = a.tenant_id
                  WHERE aps.appointment_id = a.id) AS service_names,
                (SELECT COALESCE(s.display_name, NULLIF(trim(COALESCE(s.first_name, '') || ' ' || COALESCE(s.last_name, '')), ''))
                   FROM public.crm_staff s WHERE s.id = a.assigned_groomer_id) AS groomer_name,
                (SELECT l.name FROM public.crm_locations l WHERE l.id = a.location_id) AS location_name
           FROM public.crm_appointments a
          WHERE a.tenant_id = $1 ${where}
          ORDER BY a.starts_at ASC
          LIMIT 200`,
        params
      );
      // M2: the admin surface reads through the lenses. The list carries
      // the state WORD per admin audience (operator / manager / platform)
      // and the VISIBLE FIELD SET per audience — values for the expensive
      // fields (audit trail, other visits) live on the single-row detail
      // and the /api/commitments/[id]/lens endpoint, not on a 200-row
      // list. Row keys are otherwise untouched (no reader breaks).
      const lensRows = await loadCommitmentLensRows();
      const rows = r.rows.map((row: any) => {
        const state = normalizeLensState(row.status);
        const ctx = {
          startsAt: row.starts_at,
          checkedInAt: row.checked_in_at,
          petName: String(row.pet_names || "").split(",")[0]?.trim() || null,
          noShowCountThisMonth: Number(row.no_show_this_month || 0),
        };
        return {
          ...row,
          lensState: state,
          lensLabels: {
            operator: renderLensLabel("operator", state, ctx, lensRows),
            manager: renderLensLabel("manager", state, ctx, lensRows),
            platform: renderLensLabel("platform", state, ctx, lensRows),
          },
          lensFields: {
            operator: visibleLensFields("operator", lensRows),
            manager: visibleLensFields("manager", lensRows),
            platform: visibleLensFields("platform", lensRows),
          },
        };
      });
      return NextResponse.json({ data: rows, appointments: rows, total: rows.length });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to fetch appointments" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  if (new URL(req.url).searchParams.get("enrich") === "1") {
    return enrichedList(req);
  }
  const q = adminQuery(req);
  return adminList(TABLE, { tenantId: resolveTenantId(req), 
    schema: SCHEMA,
    search: q.search,
    searchCols: SEARCH_COLS,
    limit: q.limit,
    offset: q.offset,
    filters: q.filters,
    ...(q.order ? { order: q.order } : {}),
    legacyKey: "appointments",
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const tenantId = resolveTenantId(req);

  // Pet / service picks are NOT crm_appointments columns — they persist as
  // join rows in crm_appointment_pets / crm_appointment_services (the rows
  // the list views read pet/service names from, and the same rows the
  // website-booking sync writes). Pull them out of the body before the row
  // insert so PostgREST never sees unknown columns.
  const petId =
    typeof body.pet_id === "string" && body.pet_id.trim() ? body.pet_id.trim() : null;
  const serviceId =
    typeof body.service_id === "string" && body.service_id.trim()
      ? body.service_id.trim()
      : null;
  const addonIds: string[] = [];
  if (Array.isArray(body.addon_service_ids)) {
    for (const raw of body.addon_service_ids) {
      if (typeof raw !== "string") continue;
      const id = raw.trim();
      if (id && id !== serviceId && !addonIds.includes(id)) addonIds.push(id);
    }
  }
  const rowBody: Record<string, unknown> = { ...body };
  delete rowBody.pet_id;
  delete rowBody.service_id;
  delete rowBody.addon_service_ids;

  const created = await adminCreate(TABLE, rowBody, {
    tenantId,
    schema: SCHEMA,
    legacyKey: "appointments",
  });
  if (created.status !== 201) return created;
  const payload = await created
    .clone()
    .json()
    .catch(() => null);
  const appointment = payload?.data;
  if (!appointment?.id) return created;
  if (!petId && !serviceId && addonIds.length === 0) return created;

  // Join rows — same column usage as the website-booking sync
  // (src/lib/crm/enterprise.ts): pets get (tenant_id, appointment_id,
  // pet_id, sequence_no); service lines get (tenant_id, appointment_id,
  // service_id, quantity, unit_price, total, status) with the price
  // snapshotted from the service's crm_services.default_price.
  const joinResult = await withPg(async (client) => {
    const failures: string[] = [];
    let petLinked = false;
    let servicesLinked = 0;
    if (petId) {
      try {
        await client.query(
          `INSERT INTO public.crm_appointment_pets (tenant_id, appointment_id, pet_id, sequence_no)
           VALUES ($1, $2::uuid, $3::uuid, 1)
           ON CONFLICT DO NOTHING`,
          [tenantId, appointment.id, petId],
        );
        petLinked = true;
      } catch (e: any) {
        failures.push(`pet link failed (${e?.message || "insert error"})`);
      }
    }
    const serviceIds = [serviceId, ...addonIds].filter((x): x is string => !!x);
    for (const sid of serviceIds) {
      try {
        const svc = await client.query(
          `SELECT default_price::float8 AS price FROM public.crm_services
            WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
          [tenantId, sid],
        );
        if (!svc.rows[0]) {
          failures.push(`service ${sid} not found for this tenant`);
          continue;
        }
        const price = Number(svc.rows[0].price) || 0;
        await client.query(
          `INSERT INTO public.crm_appointment_services
             (tenant_id, appointment_id, service_id, quantity, unit_price, total, status)
           VALUES ($1, $2::uuid, $3::uuid, 1, $4, $4, 'scheduled')`,
          [tenantId, appointment.id, sid, price],
        );
        servicesLinked += 1;
      } catch (e: any) {
        failures.push(`service link failed for ${sid} (${e?.message || "insert error"})`);
      }
    }
    return { petLinked, servicesLinked, failures };
  });

  if (!joinResult || joinResult.failures.length > 0) {
    // The appointment row exists — say so plainly instead of claiming a
    // clean success the list views would contradict (no pet/service names).
    const detail = !joinResult
      ? "database unavailable while writing the pet/service links"
      : joinResult.failures.join("; ");
    return NextResponse.json(
      {
        error: `Appointment ${appointment.id} was created, but linking its pet/service failed: ${detail}. The appointment exists without those links.`,
        data: appointment,
        joins: joinResult ?? { petLinked: false, servicesLinked: 0 },
      },
      { status: 502 },
    );
  }

  return NextResponse.json(
    {
      ...payload,
      joins: { petLinked: joinResult.petLinked, servicesLinked: joinResult.servicesLinked },
    },
    { status: 201 },
  );
}
