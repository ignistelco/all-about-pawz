// ---------------------------------------------------------------------------
// /api/admin/crm/customers/actions/route.ts
//
// Customer quick actions — FULL_FEATURE_TREE.txt Section 2.
//
// Actions:
//   merge_customer, merge_household, send_magic_link, send_rebooking_link,
//   add_to_campaign, book_next_visit, take_payment, create_invoice,
//   checkout, update_documents, view_grooming_history, view_payment_history,
//   view_documents, print_history
//
// Tables: crm_customers, crm_pets, crm_appointments, crm_documents,
// crm_messages, acct_ar_invoices.
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server";
import { adminGet, adminCreate, adminUpdate, adminList, resolveTenantId} from "@/lib/admin-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const T = {
  customers: "crm_customers",
  pets: "crm_pets",
  appointments: "crm_appointments",
  documents: "crm_documents",
  messages: "crm_messages",
  invoices: "acct_ar_invoices",
  campaigns: "crm_campaign_members",
};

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
    switch (action) {
      case "merge_customer": {
        const keepId = String(p.keep_customer_id || "");
        const dropId = String(p.drop_customer_id || "");
        if (!keepId || !dropId) return NextResponse.json({ error: "keep_customer_id and drop_customer_id required" }, { status: 400 });
        // Reassign pets, appointments, documents to the kept customer
        for (const tbl of [T.pets, T.appointments, T.documents]) {
          const rows = await adminList(tbl, { tenantId: resolveTenantId(req),  filters: { customer_id: dropId }, limit: 500 });
          const rj = await rows.json().catch(() => ({ data: [] }));
          for (const r of (rj?.data || [])) {
            await adminUpdate(tbl, r.id, { customer_id: keepId }, { tenantId: resolveTenantId(req) }).catch(() => null);
          }
        }
        const fin = await adminUpdate(T.customers, dropId, { status: "merged", merged_into_id: keepId, merged_at: new Date().toISOString() }, { tenantId: resolveTenantId(req) });
        const finJ = await fin.clone().json().catch(() => null);
        if (!fin.ok || finJ?.error || finJ?._empty || !finJ?.data) return fin;
        return NextResponse.json({ ok: true, kept: keepId, merged: dropId });
      }
      case "merge_household": {
        const customerIds: string[] = Array.isArray(p.customer_ids) ? p.customer_ids : [];
        if (customerIds.length < 2) return NextResponse.json({ error: "customer_ids (2+) required" }, { status: 400 });
        const householdId = p.household_id || `HH-${Date.now().toString(36).toUpperCase()}`;
        let linked = 0;
        for (const cid of customerIds) {
          const r = await adminUpdate(T.customers, cid, { household_id: householdId }, { tenantId: resolveTenantId(req) }).catch(() => null);
          if (r && r.ok) {
            const rj = await r.clone().json().catch(() => null);
            if (rj?.data) linked++;
          }
        }
        if (!linked) return NextResponse.json({ error: `Household ${householdId} was not applied — no customer records were updated` }, { status: 500 });
        return NextResponse.json({ ok: true, household_id: householdId, members: customerIds, linked });
      }
      case "send_magic_link":
      case "send_rebooking_link": {
        const customerId = String(p.customer_id || "");
        if (!customerId) return NextResponse.json({ error: "customer_id required" }, { status: 400 });
        const c = await adminGet(T.customers, customerId, { tenantId: resolveTenantId(req) });
        const cj = await c.json().catch(() => null);
        if (!cj?.data) return NextResponse.json({ error: "Customer not found" }, { status: 404 });
        const token = Buffer.from(`${customerId}:${Date.now()}`).toString("base64url");
        const kind = action === "send_magic_link" ? "magic_login" : "rebooking";
        const msgRes = await adminCreate(T.messages, {
          customer_id: customerId,
          channel: "email",
          direction: "outbound",
          subject: kind === "magic_login" ? "Your login link" : "Book your next visit",
          body: `Link: /auth/magic?token=${token}`,
          status: "queued",
          metadata: { kind, token },
        }, { tenantId: resolveTenantId(req) }).catch(() => null);
        const msgJ = msgRes ? await msgRes.clone().json().catch(() => null) : null;
        if (!msgRes || !msgRes.ok || msgJ?.error || msgJ?._empty || !msgJ?.data) {
          return NextResponse.json({ error: "The message could not be queued — the link was not sent" }, { status: 502 });
        }
        return NextResponse.json({ ok: true, customer_id: customerId, kind, token });
      }
      case "add_to_campaign": {
        const customerId = String(p.customer_id || "");
        const campaignId = String(p.campaign_id || "");
        if (!customerId || !campaignId) return NextResponse.json({ error: "customer_id and campaign_id required" }, { status: 400 });
        const r = await adminCreate(T.campaigns, { customer_id: customerId, campaign_id: campaignId, status: "added", added_at: new Date().toISOString() }, { tenantId: resolveTenantId(req) });
        const rj = await r.json().catch(() => ({}));
        if (rj?.error) return r;
        if (rj?._empty) return NextResponse.json({ error: "Campaign members table not available" }, { status: 501 });
        return NextResponse.json({ data: rj?.data }, { status: 201 });
      }
      case "book_next_visit": {
        const customerId = String(p.customer_id || "");
        if (!customerId) return NextResponse.json({ error: "customer_id required" }, { status: 400 });
        return adminCreate(T.appointments, {
          customer_id: customerId,
          pet_id: p.pet_id || null,
          starts_at: p.starts_at || null,
          status: "precheck",
          source_channel: "admin_rebook",
          internal_notes: p.notes || "Next visit booked from customer profile",
        }, { tenantId: resolveTenantId(req) });
      }
      case "take_payment": {
        const customerId = String(p.customer_id || "");
        const amount = Number(p.amount_cents ?? 0);
        if (!customerId || !amount) return NextResponse.json({ error: "customer_id and amount_cents required" }, { status: 400 });
        // HONEST: this route captures nothing and records nothing — the old
        // response claimed "recorded intent" for a write that never happened.
        return NextResponse.json({
          ok: false,
          error: "No payment was captured and nothing was recorded here — use /api/admin/payments (Stripe) to capture this payment.",
          customer_id: customerId,
          amount_cents: amount,
        }, { status: 501 });
      }
      case "create_invoice": {
        const customerId = String(p.customer_id || "");
        if (!customerId) return NextResponse.json({ error: "customer_id required" }, { status: 400 });
        return adminCreate(T.invoices, {
          customer_id: customerId,
          status: "draft",
          subtotal_cents: Number(p.subtotal_cents ?? 0),
          tax_cents: Number(p.tax_cents ?? 0),
          total_cents: Number(p.total_cents ?? 0),
          due_at: p.due_at || null,
          notes: p.notes || null,
        }, { tenantId: resolveTenantId(req) });
      }
      case "checkout": {
        const customerId = String(p.customer_id || "");
        if (!customerId) return NextResponse.json({ error: "customer_id required" }, { status: 400 });
        return NextResponse.json({ ok: true, customer_id: customerId, checkout_url: `/api/shop/checkout?customer_id=${customerId}` });
      }
      case "update_documents": {
        const customerId = String(p.customer_id || "");
        if (!customerId) return NextResponse.json({ error: "customer_id required" }, { status: 400 });
        // crm_documents has NO document_type / file_url / file_name columns and
        // its status CHECK rejects 'active' — the old insert could never land.
        // Real columns only: a document that already has a stored file is
        // 'submitted'; a metadata-only record starts 'pending'. Actual file
        // bytes go through POST /api/admin/crm/documents (multipart), which
        // writes this same shape after uploading to the customer-documents
        // bucket. p.file_url is still accepted as a legacy alias for the
        // stored location.
        const storagePath = p.storage_path || p.file_url || null;
        return adminCreate(T.documents, {
          customer_id: customerId,
          pet_id: p.pet_id || null,
          document_type_id: p.document_type_id || null,
          name: p.name || p.file_name || "Document",
          status: storagePath ? "submitted" : "pending",
          storage_path: storagePath,
          mime_type: p.mime_type || null,
          file_size_bytes: p.file_size_bytes ?? null,
          uploaded_at: storagePath ? new Date().toISOString() : null,
          expires_at: p.expires_at || null,
        }, { tenantId: resolveTenantId(req) });
      }
      case "view_grooming_history": {
        const customerId = String(p.customer_id || "");
        if (!customerId) return NextResponse.json({ error: "customer_id required" }, { status: 400 });
        const appts = await adminList(T.appointments, { tenantId: resolveTenantId(req),  filters: { customer_id: customerId }, order: "starts_at.desc", limit: 100 });
        return appts;
      }
      case "view_payment_history": {
        const customerId = String(p.customer_id || "");
        if (!customerId) return NextResponse.json({ error: "customer_id required" }, { status: 400 });
        const inv = await adminList(T.invoices, { tenantId: resolveTenantId(req),  filters: { customer_id: customerId }, order: "created_at.desc", limit: 100 });
        return inv;
      }
      case "view_documents": {
        const customerId = String(p.customer_id || "");
        if (!customerId) return NextResponse.json({ error: "customer_id required" }, { status: 400 });
        return adminList(T.documents, { tenantId: resolveTenantId(req),  filters: { customer_id: customerId }, limit: 100 });
      }
      case "print_history": {
        const customerId = String(p.customer_id || "");
        if (!customerId) return NextResponse.json({ error: "customer_id required" }, { status: 400 });
        const [appts, invs, docs] = await Promise.all([
          adminList(T.appointments, { tenantId: resolveTenantId(req),  filters: { customer_id: customerId }, limit: 100 }).then((r) => r.json().catch(() => ({ data: [] }))),
          adminList(T.invoices, { tenantId: resolveTenantId(req),  filters: { customer_id: customerId }, limit: 100 }).then((r) => r.json().catch(() => ({ data: [] }))),
          adminList(T.documents, { tenantId: resolveTenantId(req),  filters: { customer_id: customerId }, limit: 100 }).then((r) => r.json().catch(() => ({ data: [] }))),
        ]);
        return NextResponse.json({ data: { appointments: appts?.data || [], invoices: invs?.data || [], documents: docs?.data || [], generated_at: new Date().toISOString() } });
      }
      default:
        return NextResponse.json({ error: `Unknown customer action: ${action}` }, { status: 400 });
    }
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "customer action failed", action }, { status: 500 });
  }
}
