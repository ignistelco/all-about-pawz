// ---------------------------------------------------------------------------
// /api/admin/purchasing/actions/route.ts
//
// Purchasing quick actions — FULL_FEATURE_TREE.txt Section 6.
//
// Actions:
//   PO: create_po, receive_order, cancel_po
//   VENDOR: create_vendor, update_vendor, view_vendor
//
// Tables: purchase_orders (primary), erp_purchase_orders (fallback),
// vendors (primary), erp_vendors (fallback).
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server";
import { adminGet, adminCreate, adminUpdate, resolveTenantId} from "@/lib/admin-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function pickTable(primary: string, fallback: string): Promise<string> {
  const probe = await adminGet(primary, "__probe__", { noTenant: true });
  const j = await probe.json().catch(() => ({}));
  return j?._empty ? fallback : primary;
}

export async function POST(req: NextRequest) {
  let body: Record<string, any> = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const action = String(body.action || "");
  const p = body.payload ?? body;

  try {
    const PO = await pickTable("purchase_orders", "erp_purchase_orders");
    const VENDOR = await pickTable("vendors", "erp_vendors");

    switch (action) {
      case "create_po": {
        const po = await adminCreate(PO, {
          vendor_id: p.vendor_id || null,
          status: "draft",
          expected_at: p.expected_at || null,
          subtotal_cents: Number(p.subtotal_cents ?? 0),
          notes: p.notes || null,
        }, { tenantId: resolveTenantId(req) });
        const pj = await po.json().catch(() => null);
        if (pj?.error || pj?._empty) return po;
        return NextResponse.json({ data: pj?.data }, { status: 201 });
      }
      case "receive_order": {
        const id = String(p.po_id || "");
        if (!id) return NextResponse.json({ error: "po_id required" }, { status: 400 });
        const r = await adminUpdate(PO, id, {
          status: "received",
          received_at: new Date().toISOString(),
          received_note: p.note || null,
        }, { tenantId: resolveTenantId(req) });
        const rj = await r.json().catch(() => null);
        if (rj?._empty) return NextResponse.json({ error: "Purchase order table not available" }, { status: 501 });
        return r;
      }
      case "cancel_po": {
        const id = String(p.po_id || "");
        if (!id) return NextResponse.json({ error: "po_id required" }, { status: 400 });
        return adminUpdate(PO, id, { status: "cancelled", cancelled_at: new Date().toISOString(), cancel_reason: p.reason || null }, { tenantId: resolveTenantId(req) });
      }
      case "create_vendor": {
        return adminCreate(VENDOR, {
          name: p.name || null,
          contact_name: p.contact_name || null,
          email: p.email || null,
          phone: p.phone || null,
          address: p.address || null,
          status: "active",
          payment_terms: p.payment_terms || null,
        }, { tenantId: resolveTenantId(req) });
      }
      case "update_vendor":
      case "edit_vendor": {
        const id = String(p.vendor_id || "");
        if (!id) return NextResponse.json({ error: "vendor_id required" }, { status: 400 });
        const { vendor_id: _v, action: _a, payload: _pl, ...rest } = p;
        return adminUpdate(VENDOR, id, rest, { tenantId: resolveTenantId(req) });
      }
      case "view_vendor": {
        const id = String(p.vendor_id || "");
        if (!id) return NextResponse.json({ error: "vendor_id required" }, { status: 400 });
        return adminGet(VENDOR, id, { tenantId: resolveTenantId(req) });
      }
      default:
        return NextResponse.json({ error: `Unknown purchasing action: ${action}` }, { status: 400 });
    }
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "purchasing action failed", action }, { status: 500 });
  }
}
