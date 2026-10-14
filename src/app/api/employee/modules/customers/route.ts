import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import {
  levelAtLeast,
  resolveEmployeeModule,
} from "@/lib/employee/module-gate";

// ============================================================================
// /api/employee/modules/customers — §7.1 Customers, the EMPLOYEE scoped
// surface's API (Sunny, 2026-10-14: employees get scoped surfaces in their
// own portal — they do not get into the admin doors, so this route never
// calls an admin route; it applies the platform gate's semantics on the
// employee side via src/lib/employee/module-gate.ts).
//
//   GET   — the tenant's customer directory, front-desk field set.
//   POST  — add a customer (write level and above).
//   PATCH — correct a customer's contact details (write level and above).
//
// GATE: identity = a crm_staff row in the resolved tenant; entitlement =
// a 'customers' grant at the required level ('owner' staff = full, as in
// requireModuleApi). No staff row or no grant → 403 and NO directory data
// — never an empty directory dressed as entitlement.
//
// FIELD SET (employee-appropriate; the admin directory route is the
// reference): names, contact, street address, pets, the canonical balance,
// lifetime value, visit counts, last visit / last service, next
// appointment + its service, assigned staff NAME. Deliberately NOT
// carried: lead_source_id and preferred location (assignment internals),
// the assigned staff member's id, follow-up queue state, lifecycle
// segmentation, merge, and every audit internal — those are admin
// substance, not a front-desk working directory.
//
// BALANCE is the canonical figure (computeOutstandingBalance in
// src/lib/admin/customer-metrics.ts): SUM(total − paid − credited −
// deposit_paid) over OPEN acct_ar_invoices matched on the customer's
// stored-key identity set { crm_customers.id, crm_customers.source_
// customer_id }, directly or via the AR customer whose
// external_customer_id is one of those ids. The crm_customers.
// outstanding_balance column is NOT maintained and is never read here.
// LIFETIME VALUE: succeeded/captured commerce_payments carrying the
// customer_id, as the admin directory computes it.
//
// TENANT SCOPING: the resolved tenant is a WHERE predicate in every
// statement — the directory is never listed whole and filtered in memory.
// ============================================================================

const MODULE_CODE = "customers";

// ILIKE pattern for a literal substring search — user input never becomes
// pattern syntax.
const ilikeLiteral = (s: string) => `%${s.replace(/[%_\\]/g, "\\$&")}%`;

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Customers area is not assigned to you. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const q = (searchParams.get("q") || "").trim();

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const params: unknown[] = [tenant];
      let searchSql = "";
      if (q) {
        params.push(ilikeLiteral(q));
        const p = `$${params.length}`;
        searchSql = `AND (c.first_name ILIKE ${p} OR c.last_name ILIKE ${p} OR c.email ILIKE ${p} OR c.phone ILIKE ${p} OR c.mobile_phone ILIKE ${p})`;
      }

      const r = await client.query(
        `SELECT c.id::text AS id,
                NULLIF(trim(COALESCE(c.first_name,'') || ' ' || COALESCE(c.last_name,'')), '') AS name,
                c.email, c.phone, c.mobile_phone,
                c.address_line1, c.city, c.state, c.postal_code,
                c.is_active, c.customer_since, c.created_at,
                COALESCE((SELECT SUM(i.total - i.amount_paid - i.amount_credited - i.deposit_paid)
                            FROM public.acct_ar_invoices i
                           WHERE i.tenant_id = c.tenant_id
                             AND i.status NOT IN ('paid','void','cancelled','closed','rejected')
                             AND (i.source_customer_id = ANY(ARRAY[c.id::text, c.source_customer_id::text])
                                  OR i.customer_id IN (SELECT ac.id FROM public.acct_customers ac
                                                        WHERE ac.tenant_id = c.tenant_id
                                                          AND ac.external_customer_id = ANY(ARRAY[c.id::text, c.source_customer_id::text])))), 0)::float8 AS balance,
                COALESCE((SELECT SUM(p.amount) FROM public.commerce_payments p
                           WHERE p.customer_id = c.id AND p.tenant_id = c.tenant_id
                             AND p.status IN ('succeeded','captured')), 0)::float8 AS lifetime_value,
                COALESCE((SELECT jsonb_agg(jsonb_build_object('name', pt.name, 'breed', pt.breed) ORDER BY pt.name)
                            FROM public.crm_customer_pets cp
                            JOIN public.crm_pets pt ON pt.id = cp.pet_id AND pt.tenant_id = c.tenant_id
                           WHERE cp.customer_id = c.id AND cp.tenant_id = c.tenant_id), '[]'::jsonb) AS pets,
                (SELECT COUNT(*)::int FROM public.crm_appointments a
                  WHERE a.customer_id = c.id AND a.tenant_id = c.tenant_id) AS appointment_count,
                GREATEST(c.last_visit_at,
                  (SELECT MAX(a.starts_at) FROM public.crm_appointments a
                    WHERE a.customer_id = c.id AND a.tenant_id = c.tenant_id AND a.status = 'completed')) AS last_visit_at,
                (SELECT string_agg(sv.name, ', ') FROM public.crm_appointments a
                    JOIN public.crm_appointment_services aps ON aps.appointment_id = a.id
                    JOIN public.crm_services sv ON sv.id = aps.service_id AND sv.tenant_id = a.tenant_id
                   WHERE a.customer_id = c.id AND a.tenant_id = c.tenant_id AND a.status = 'completed'
                     AND a.starts_at = (SELECT MAX(a2.starts_at) FROM public.crm_appointments a2
                                         WHERE a2.customer_id = c.id AND a2.tenant_id = c.tenant_id AND a2.status = 'completed')) AS last_service,
                (SELECT a.starts_at FROM public.crm_appointments a
                  WHERE a.customer_id = c.id AND a.tenant_id = c.tenant_id
                    AND a.starts_at > now() AND a.status NOT IN ('cancelled','completed','no_show')
                  ORDER BY a.starts_at ASC LIMIT 1) AS next_appt_at,
                (SELECT string_agg(sv.name, ', ') FROM public.crm_appointments a
                    JOIN public.crm_appointment_services aps ON aps.appointment_id = a.id
                    JOIN public.crm_services sv ON sv.id = aps.service_id AND sv.tenant_id = a.tenant_id
                   WHERE a.customer_id = c.id AND a.tenant_id = c.tenant_id
                     AND a.starts_at > now() AND a.status NOT IN ('cancelled','completed','no_show')
                     AND a.starts_at = (SELECT MIN(a2.starts_at) FROM public.crm_appointments a2
                                         WHERE a2.customer_id = c.id AND a2.tenant_id = c.tenant_id
                                           AND a2.starts_at > now() AND a2.status NOT IN ('cancelled','completed','no_show'))) AS next_service,
                COALESCE(
                  (SELECT NULLIF(trim(COALESCE(s.first_name,'') || ' ' || COALESCE(s.last_name,'')), '')
                     FROM public.crm_staff s WHERE s.id = c.assigned_staff_id),
                  (SELECT NULLIF(trim(COALESCE(s.first_name,'') || ' ' || COALESCE(s.last_name,'')), '')
                     FROM public.crm_staff s WHERE s.id = c.preferred_groomer_id),
                  (SELECT NULLIF(trim(COALESCE(s.first_name,'') || ' ' || COALESCE(s.last_name,'')), '')
                     FROM public.crm_appointments a
                     JOIN public.crm_staff s ON s.id = a.assigned_groomer_id
                    WHERE a.customer_id = c.id AND a.tenant_id = c.tenant_id AND a.assigned_groomer_id IS NOT NULL
                    ORDER BY a.starts_at DESC LIMIT 1)) AS assigned_staff
           FROM public.crm_customers c
          WHERE c.tenant_id = $1
            ${searchSql}
          ORDER BY c.created_at DESC
          LIMIT 200`,
        params,
      );

      return NextResponse.json({
        customers: r.rows,
        total: r.rows.length,
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/customers GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load customers" }, { status: 500 });
  }
}

interface CustomerWriteBody {
  firstName?: string;
  lastName?: string;
  email?: string | null;
  phone?: string | null;
  mobilePhone?: string | null;
  addressLine1?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
}

const clean = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
};

export async function POST(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const body = (await req.json().catch(() => null)) as CustomerWriteBody | null;
  if (!body) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const firstName = clean(body.firstName);
  const lastName = clean(body.lastName);
  if (!firstName && !lastName) {
    return NextResponse.json({ error: "A first or last name is required" }, { status: 400 });
  }
  const email = clean(body.email);
  const phone = clean(body.phone);
  const mobilePhone = clean(body.mobilePhone);

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "write")) return notAssigned();

      if (email) {
        const dup = await client.query(
          `SELECT id::text AS id FROM public.crm_customers
            WHERE tenant_id = $1 AND lower(email) = lower($2) LIMIT 1`,
          [tenant, email],
        );
        if (dup.rows[0]) {
          return NextResponse.json(
            { error: "A customer with this email is already in this location's book." },
            { status: 409 },
          );
        }
      }

      const ins = await client.query(
        `INSERT INTO public.crm_customers (tenant_id, first_name, last_name, email, phone, mobile_phone)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id::text AS id`,
        [tenant, firstName, lastName, email, phone, mobilePhone],
      );
      return NextResponse.json({ id: ins.rows[0].id }, { status: 201 });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/customers POST]", e.message);
    return NextResponse.json({ error: e.message || "Failed to add customer" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const body = (await req.json().catch(() => null)) as (CustomerWriteBody & { id?: string }) | null;
  const id = clean(body?.id);
  if (!body || !id) {
    return NextResponse.json({ error: "Customer id required" }, { status: 400 });
  }

  // Only contact fields are employee-correctable from this surface.
  const fields: [string, string | null][] = [];
  const map: [keyof CustomerWriteBody, string][] = [
    ["email", "email"],
    ["phone", "phone"],
    ["mobilePhone", "mobile_phone"],
    ["addressLine1", "address_line1"],
    ["city", "city"],
    ["state", "state"],
    ["postalCode", "postal_code"],
  ];
  for (const [key, col] of map) {
    if (key in body) fields.push([col, clean(body[key])]);
  }
  if (!fields.length) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "write")) return notAssigned();

      const emailField = fields.find(([col]) => col === "email");
      if (emailField && emailField[1]) {
        const dup = await client.query(
          `SELECT id::text AS id FROM public.crm_customers
            WHERE tenant_id = $1 AND lower(email) = lower($2) AND id <> $3::uuid LIMIT 1`,
          [tenant, emailField[1], id],
        );
        if (dup.rows[0]) {
          return NextResponse.json(
            { error: "Another customer in this location's book already uses this email." },
            { status: 409 },
          );
        }
      }

      const params: unknown[] = [tenant, id];
      const sets = fields.map(([col, val]) => {
        params.push(val);
        return `${col} = $${params.length}`;
      });
      const upd = await client.query(
        `UPDATE public.crm_customers
            SET ${sets.join(", ")}, updated_at = now()
          WHERE tenant_id = $1 AND id = $2::uuid
          RETURNING id::text AS id`,
        params,
      );
      if (!upd.rows[0]) {
        return NextResponse.json({ error: "Customer not found" }, { status: 404 });
      }
      return NextResponse.json({ id: upd.rows[0].id });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/customers PATCH]", e.message);
    return NextResponse.json({ error: e.message || "Failed to update customer" }, { status: 500 });
  }
}
