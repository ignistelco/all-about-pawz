import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import {
  levelAtLeast,
  resolveEmployeeModule,
} from "@/lib/employee/module-gate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/employee/modules/products-services — §7.9 Products &
// Services, the EMPLOYEE scoped surface (Sunny, 2026-10-14: scoped
// surfaces in the employee portal — never the admin doors; gate
// semantics applied on the employee side via
// src/lib/employee/module-gate.ts).
//
// WHO IT IS FOR: staff who need the floor's two catalogs in one place —
// what we sell (products, from erp_products ⋈ erp_product_skus, the
// merged catalog) and what we do (services, from crm_services, the same
// rows the register reads for its service prices and durations).
//
// WRITE LEG (BL-12): the floor edits this surface's own field set —
// PATCH (write level) updates the displayed fields in place: a
// service's name / description / category / price / duration /
// deposit / add-on / bookable / active (the CMS edit_service COALESCE
// update, extended with the deposit and add-on fields this surface
// displays), a SKU's unit price / active, a product's name / brand /
// active. Authoring NEW catalog entries (creation, images, taxonomy)
// stays with the admin catalog and the sellers; standard_cost is
// never written here (margin data, not floor data) and no supplier
// data is read or written anywhere in this module.
//
// FIELD SET (products): name, SKU, brand (the product's own brand),
// unit price, active flags, and whether the SKU carries stock
// anywhere in this tenant. Deliberately NOT carried: supplier identity
// in any form — no vendor names, no supplier ids, no sourcing or
// fulfillment-type internals (supplier names are internal-only, R5) —
// and no standard cost (margin data, not floor data).
// FIELD SET (services): name, category, duration, price, deposit
// requirement, add-on / bookable flags, active. Tenant is a WHERE
// predicate in every statement.
// ============================================================================

const MODULE_CODE = "products_services";

const ilikeLiteral = (s: string) => `%${s.replace(/[%_\\]/g, "\\$&")}%`;

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Products & Services area is not assigned to you. Management sets the areas in each person's role.",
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
  const tab = searchParams.get("tab") === "services" ? "services" : "products";

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      if (tab === "services") {
        const summary = await client.query(
          `SELECT COUNT(*)::int AS total,
                  COUNT(*) FILTER (WHERE is_active)::int AS active
             FROM public.crm_services
            WHERE tenant_id = $1`,
          [tenant],
        );
        const params: unknown[] = [tenant];
        let searchSql = "";
        if (q) {
          params.push(ilikeLiteral(q));
          searchSql = `AND (name ILIKE $2 OR code ILIKE $2 OR category ILIKE $2)`;
        }
        const r = await client.query(
          `SELECT id::text AS id, name, code, category, service_category,
                  default_duration_minutes, default_price::float8 AS default_price,
                  deposit_required, default_deposit_amount::float8 AS default_deposit_amount,
                  is_add_on, bookable_online, is_active
             FROM public.crm_services
            WHERE tenant_id = $1 ${searchSql}
            ORDER BY name
            LIMIT 200`,
          params,
        );
        return NextResponse.json({
          tab,
          services: r.rows,
          total: r.rows.length,
          summary: summary.rows[0],
          accessLevel: gate.level,
        });
      }

      const summary = await client.query(
        `SELECT (SELECT COUNT(*)::int FROM public.erp_products WHERE tenant_id = $1) AS products_total,
                (SELECT COUNT(*)::int FROM public.erp_products WHERE tenant_id = $1 AND is_active) AS products_active,
                (SELECT COUNT(*)::int FROM public.erp_product_skus WHERE tenant_id = $1) AS skus_total`,
        [tenant],
      );
      const params: unknown[] = [tenant];
      let searchSql = "";
      if (q) {
        params.push(ilikeLiteral(q));
        const p = `$${params.length}`;
        searchSql = `AND (p.name ILIKE ${p} OR s.sku ILIKE ${p} OR p.brand ILIKE ${p})`;
      }
      const r = await client.query(
        `SELECT p.id::text AS product_id, s.id::text AS sku_id, s.sku,
                p.name, p.brand, s.unit_price::float8 AS unit_price,
                p.is_active AS product_active, s.is_active AS sku_active,
                EXISTS (SELECT 1 FROM public.erp_stock_levels sl
                         WHERE sl.sku_id = s.id AND sl.tenant_id = s.tenant_id) AS stocked
           FROM public.erp_products p
           JOIN public.erp_product_skus s
             ON s.product_id = p.id AND s.tenant_id = p.tenant_id
          WHERE p.tenant_id = $1 ${searchSql}
          ORDER BY p.name, s.sku
          LIMIT 200`,
        params,
      );
      return NextResponse.json({
        tab,
        products: r.rows,
        total: r.rows.length,
        summary: summary.rows[0],
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/products-services GET]", e.message);
    return NextResponse.json(
      { error: e.message || "Failed to load products & services" },
      { status: 500 },
    );
  }
}

// ---------------------------------------------------------------------------
// PATCH — edit one catalog row's displayed fields (BL-12). Gate:
// 'products_services' write. { kind: 'service' | 'sku' | 'product',
// id, ...fields } — every field optional, at least one required; the
// update is the CMS COALESCE shape (absent = unchanged); the response
// is the row re-read in the GET's shape so the page swaps it in.
// ---------------------------------------------------------------------------

const isUuid = (v: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v || "");

export async function PATCH(req: NextRequest) {
  const payload = await req.json().catch(() => null);
  const userId = await employeeUserId(payload?.user_id);
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const kind = String(payload?.kind || "").trim().toLowerCase();
  const id = String(payload?.id || "");
  if (kind !== "service" && kind !== "sku" && kind !== "product") {
    return NextResponse.json({ error: "kind must be 'service', 'sku', or 'product'" }, { status: 400 });
  }
  if (!isUuid(id)) {
    return NextResponse.json({ error: "id (uuid) is required" }, { status: 400 });
  }

  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const num = (v: unknown) => {
    if (v === undefined || v === null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined; // undefined = invalid input
  };
  const bool = (v: unknown) => (typeof v === "boolean" ? v : null);

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "write")) return notAssigned();

      if (kind === "service") {
        const price = num(payload.default_price);
        const duration = num(payload.default_duration_minutes);
        const depositAmt = num(payload.default_deposit_amount);
        if (price === undefined || duration === undefined || depositAmt === undefined) {
          return NextResponse.json({ error: "Price, duration, and deposit amount must be numbers" }, { status: 400 });
        }
        if (price !== null && price < 0) {
          return NextResponse.json({ error: "Price cannot be negative" }, { status: 400 });
        }
        if (duration !== null && (!Number.isInteger(duration) || duration <= 0)) {
          return NextResponse.json({ error: "Duration must be a positive whole number of minutes" }, { status: 400 });
        }
        if (depositAmt !== null && depositAmt < 0) {
          return NextResponse.json({ error: "Deposit amount cannot be negative" }, { status: 400 });
        }
        const fields = {
          name: str(payload.name),
          description: typeof payload.description === "string" ? payload.description : null,
          category: str(payload.category),
          service_category: str(payload.service_category),
          default_price: price,
          default_duration_minutes: duration,
          deposit_required: bool(payload.deposit_required),
          default_deposit_amount: depositAmt,
          is_add_on: bool(payload.is_add_on),
          bookable_online: bool(payload.bookable_online),
          is_active: bool(payload.is_active),
          image_url: str(payload.image_url),
        };
        if (Object.values(fields).every((v) => v === null)) {
          return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
        }
        const upd = await client.query(
          `UPDATE public.crm_services
              SET name = COALESCE($1, name),
                  description = COALESCE($2, description),
                  category = COALESCE($3, category),
                  service_category = COALESCE($4, service_category),
                  default_price = COALESCE($5, default_price),
                  default_duration_minutes = COALESCE($6, default_duration_minutes),
                  deposit_required = COALESCE($7, deposit_required),
                  default_deposit_amount = COALESCE($8, default_deposit_amount),
                  is_add_on = COALESCE($9, is_add_on),
                  bookable_online = COALESCE($10, bookable_online),
                  is_active = COALESCE($11, is_active),
                  image_url = COALESCE($12, image_url),
                  updated_at = now()
            WHERE id = $13::uuid AND tenant_id = $14
            RETURNING id::text AS id, name, code, category, service_category,
                      default_duration_minutes, default_price::float8 AS default_price,
                      deposit_required, default_deposit_amount::float8 AS default_deposit_amount,
                      is_add_on, bookable_online, is_active`,
          [
            fields.name, fields.description, fields.category, fields.service_category,
            fields.default_price, fields.default_duration_minutes, fields.deposit_required,
            fields.default_deposit_amount, fields.is_add_on, fields.bookable_online,
            fields.is_active, fields.image_url, id, tenant,
          ],
        );
        if (!upd.rows[0]) {
          return NextResponse.json({ error: "Service not found" }, { status: 404 });
        }
        return NextResponse.json({ ok: true, service: upd.rows[0] });
      }

      if (kind === "sku") {
        const price = num(payload.unit_price);
        if (price === undefined || (price !== null && price < 0)) {
          return NextResponse.json({ error: "Unit price must be a non-negative number" }, { status: 400 });
        }
        const active = bool(payload.is_active);
        if (price === null && active === null) {
          return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
        }
        const upd = await client.query(
          `UPDATE public.erp_product_skus
              SET unit_price = COALESCE($1, unit_price),
                  is_active = COALESCE($2, is_active),
                  updated_at = now()
            WHERE id = $3::uuid AND tenant_id = $4
            RETURNING id::text AS sku_id, unit_price::float8 AS unit_price, is_active AS sku_active`,
          [price, active, id, tenant],
        );
        if (!upd.rows[0]) {
          return NextResponse.json({ error: "SKU not found" }, { status: 404 });
        }
        return NextResponse.json({ ok: true, sku: upd.rows[0] });
      }

      // product
      const name = str(payload.name);
      const brand = str(payload.brand);
      const active = bool(payload.is_active);
      if (name === null && brand === null && active === null) {
        return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
      }
      const upd = await client.query(
        `UPDATE public.erp_products
            SET name = COALESCE($1, name),
                brand = COALESCE($2, brand),
                is_active = COALESCE($3, is_active),
                updated_at = now()
          WHERE id = $4::uuid AND tenant_id = $5
          RETURNING id::text AS product_id, name, brand, is_active AS product_active`,
        [name, brand, active, id, tenant],
      );
      if (!upd.rows[0]) {
        return NextResponse.json({ error: "Product not found" }, { status: 404 });
      }
      return NextResponse.json({ ok: true, product: upd.rows[0] });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/products-services PATCH]", e.message);
    return NextResponse.json({ error: e.message || "Failed to update" }, { status: 500 });
  }
}
