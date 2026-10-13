import { NextRequest, NextResponse } from "next/server";
import { adminList, adminCreate, adminQuery, resolveTenantId} from "@/lib/admin-api";
import { withPg } from "@/lib/crm/enterprise";

const TABLE = "crm_appointments";
const SCHEMA = "public";
const SEARCH_COLS = ["status", "service_name"];

// Enriched list (?enrich=1): raw crm_appointments rows carry no pet, service,
// groomer, or location names — those live in crm_appointment_pets /
// crm_appointment_services / crm_staff / crm_locations. Consumers that render
// names (e.g. the admin customer profile) opt in here; the default list
// behavior above is unchanged.
async function enrichedList(req: NextRequest) {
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
      return NextResponse.json({ data: r.rows, appointments: r.rows, total: r.rows.length });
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
  return adminCreate(TABLE, body, { tenantId: resolveTenantId(req),  schema: SCHEMA, legacyKey: "appointments" });
}
