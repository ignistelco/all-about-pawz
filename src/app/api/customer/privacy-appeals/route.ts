import { NextRequest, NextResponse } from "next/server";
import { sessionForPortal } from "@/lib/portal-session-scope";
import { getCustomerByEmail } from "@/lib/enterprise/customer";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// /api/customer/privacy-appeals — the customer filing path for F2's
// Privacy appeals leaf. A privacy APPEAL is an F2 record in the same
// store as every other appeal (seller_appeals, appeal_type='privacy',
// DDL 20261072) — it contests the OUTCOME of a privacy request. The
// underlying request stays exactly where it lives: a privacy_request
// support ticket + privacy_request_details, worked by the support
// desk's DSAR machinery. This route does NOT fork that pipeline; the
// appeal links the ticket by reference in evidence_urls and is decided
// at the admin §F Appeals desk's Privacy queue.
//
// The filer is the SESSION customer (never a client-sent id); the
// ticket must be that customer's own privacy request (ownership in
// SQL). seller_id is NULL by design — a customer appeal has no seller
// (the column's nullability is the DDL's recorded reason).
// ---------------------------------------------------------------------------

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}

async function sessionCustomer() {
  const { user } = await sessionForPortal("customer");
  if (!user) return { error: noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401) };
  const crm = await getCustomerByEmail(String(user.email || ""));
  if (!crm) return { error: noStore({ error: "no customer record" }, 404) };
  return { user, crm };
}

// GET -> my privacy requests (with outcomes) + my filed privacy appeals.
export async function GET(req: NextRequest) {
  try {
    const s = await sessionCustomer();
    if (s.error) return s.error;
    const tenant = resolveTenantId(req);
    const out = await withPg(async (c) => {
      const { rows: requests } = await c.query(
        `SELECT t.id, t.ticket_ref, t.created_at::text AS created_at,
                p.request_type, p.outcome
           FROM public.support_tickets t
           JOIN public.privacy_request_details p
             ON p.tenant_id = t.tenant_id AND p.ticket_id = t.id
          WHERE t.tenant_id = $1::uuid AND t.requester_customer_id = $2::uuid
            AND t.category = 'privacy_request'
          ORDER BY t.created_at DESC LIMIT 50`,
        [tenant, s.crm.id]
      );
      const { rows: appeals } = await c.query(
        `SELECT id, appeal_text, status, decision, decided_at, created_at,
                evidence_urls->0->>'ticket_ref' AS ticket_ref
           FROM public.seller_appeals
          WHERE tenant_id = $1::uuid AND appeal_type = 'privacy'
            AND evidence_urls @> $2::jsonb
          ORDER BY created_at DESC LIMIT 50`,
        [tenant, JSON.stringify([{ customer_id: s.crm.id }])]
      );
      return { requests, appeals };
    });
    return noStore(out as any);
  } catch (e: any) {
    return noStore({ error: e?.message || "privacy appeals load failed" }, 500);
  }
}

// POST { ticket_id, appeal_text } -> file a privacy appeal against one
// of my own privacy requests. One open appeal per request.
export async function POST(req: NextRequest) {
  try {
    const s = await sessionCustomer();
    if (s.error) return s.error;
    const tenant = resolveTenantId(req);
    const body = await req.json().catch(() => ({}));
    const ticketId = String(body.ticket_id || "");
    const appealText = String(body.appeal_text || "").trim();
    if (!ticketId) return noStore({ error: "ticket_id required" }, 400);
    if (!appealText) return noStore({ error: "appeal_text required" }, 400);

    const out = await withPg(async (c) => {
      const { rows: t } = await c.query(
        `SELECT t.id, t.ticket_ref FROM public.support_tickets t
          WHERE t.tenant_id = $1::uuid AND t.id = $2::uuid
            AND t.requester_customer_id = $3::uuid AND t.category = 'privacy_request'`,
        [tenant, ticketId, s.crm.id]
      );
      if (!t[0]) return { error: "privacy request not found for this customer" as const };
      const { rows: existing } = await c.query(
        `SELECT id FROM public.seller_appeals
          WHERE tenant_id = $1::uuid AND appeal_type = 'privacy' AND status = 'pending'
            AND evidence_urls @> $2::jsonb`,
        [tenant, JSON.stringify([{ ticket_id: ticketId }])]
      );
      if (existing[0]) return { error: "an open privacy appeal already exists for this request" as const };
      const evidence = [
        {
          kind: "privacy_request",
          ticket_id: ticketId,
          ticket_ref: t[0].ticket_ref,
          customer_id: s.crm.id,
        },
      ];
      const { rows } = await c.query(
        `INSERT INTO public.seller_appeals
           (tenant_id, seller_id, violation_id, appeal_type, status, appeal_text, evidence_urls)
         VALUES ($1::uuid, NULL, NULL, 'privacy', 'pending', $2, $3::jsonb)
         RETURNING id, appeal_type, status, created_at`,
        [tenant, appealText, JSON.stringify(evidence)]
      );
      return { appeal: rows[0] };
    });
    if (!out) return noStore({ error: "Database unavailable" }, 503);
    if ("error" in out) {
      const message = String(out.error ?? "privacy appeal filing failed");
      const status = message.includes("already exists") ? 409 : 404;
      return noStore({ error: message }, status);
    }
    return noStore(out as any, 201);
  } catch (e: any) {
    return noStore({ error: e?.message || "privacy appeal filing failed" }, 500);
  }
}
