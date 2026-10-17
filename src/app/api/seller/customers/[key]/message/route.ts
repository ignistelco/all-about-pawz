import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import {
  sellerContext,
  sellerContextError,
  sellerSectionGuard,
} from "@/lib/sellers/api-context";
import {
  getSellerCustomer,
  type CustomerQueryFn,
} from "@/lib/sellers/customers";
import { sendEmail } from "@/lib/email";

export const dynamic = "force-dynamic";

// POST /api/seller/customers/[key]/message — message one of the
// seller's customers from their customer record.
//
// Why it is built this way (from the messages code as found): the
// seller messages model (seller_message_threads / seller_messages)
// supports threads and seller replies, but NOTHING in the app creates
// a thread and no buyer surface reads threads — a thread alone would
// reach nobody. The channel that actually reaches the buyer is email.
// So a send here does both real things and fakes neither:
//   1. finds (or opens) the seller's thread for this customer in the
//      existing messages model and appends the message as a seller
//      message — the conversation lives in the seller's inbox, where
//      replies already work;
//   2. sends the same message to the customer by email via the house
//      sendEmail;
//   3. logs the send on the customer's timeline
//      (seller_customer_messages, migration 20261142) with the real
//      delivery outcome — a failed email is recorded as failed, and
//      the seller is told, never shown a pretend success.

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ key: string }> },
) {
  const denied = await sellerSectionGuard("customers");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId, seller } = sc.ctx;
    const key = decodeURIComponent((await params).key || "").trim();
    if (!key) {
      return NextResponse.json({ error: "Customer key is required" }, { status: 400 });
    }
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const text = typeof body.body === "string" ? body.body.trim().slice(0, 5000) : "";
    if (!text) {
      return NextResponse.json({ error: "A message body is required" }, { status: 400 });
    }
    const storeName = String(
      seller.display_name || seller.legal_name || "Your seller",
    );
    const subject =
      typeof body.subject === "string" && body.subject.trim()
        ? body.subject.trim().slice(0, 200)
        : `A message from ${storeName} on All About Pawz`;

    const prepared = await withPg(async (c) => {
      const q: CustomerQueryFn = async (sql, p) =>
        (await c.query(sql, p as unknown[])).rows as Record<string, unknown>[];

      const customer = await getSellerCustomer(q, tenant, sellerId, key);
      if (!customer) return { notFound: true as const };
      if (!customer.email) return { noEmail: true as const };

      // Find this seller's existing thread for the customer (account
      // customers match by customer_id; guest threads carry the
      // customer's email in the subject line we stamped at creation).
      let threadId: string | null = null;
      if (customer.customer_id) {
        const found = await q(
          `SELECT id FROM public.seller_message_threads
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND customer_id = $3::uuid
            ORDER BY created_at DESC LIMIT 1`,
          [tenant, sellerId, customer.customer_id],
        );
        threadId = found[0]?.id ? String(found[0].id) : null;
      }
      if (!threadId) {
        const created = await q(
          `INSERT INTO public.seller_message_threads
             (tenant_id, seller_id, customer_id, subject, status, last_message_at)
           VALUES ($1, $2::uuid, $3::uuid, $4, 'open', now())
           RETURNING id`,
          [
            tenant,
            sellerId,
            customer.customer_id,
            customer.customer_id
              ? subject
              : `${subject} — ${customer.name || customer.email}`,
          ],
        );
        threadId = created[0]?.id ? String(created[0].id) : null;
      }
      if (threadId) {
        await q(
          `INSERT INTO public.seller_messages (tenant_id, thread_id, sender_type, body)
           VALUES ($1, $2::uuid, 'seller', $3)`,
          [tenant, threadId, text],
        );
        await q(
          `UPDATE public.seller_message_threads
              SET last_message_at = now(), updated_at = now()
            WHERE id = $1::uuid`,
          [threadId],
        );
      }
      return { customer, threadId };
    });

    if (!prepared) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    if ("notFound" in prepared) {
      return NextResponse.json({ error: "Customer not found" }, { status: 404 });
    }
    if ("noEmail" in prepared) {
      return NextResponse.json(
        { error: "This customer has no email address on file" },
        { status: 422 },
      );
    }

    const { customer, threadId } = prepared;
    const html = `<p>${escapeHtml(text).replace(/\n/g, "<br>")}</p><p style="color:#666;font-size:12px">Sent by ${escapeHtml(storeName)} via All About Pawz. Reply to this email or sign in to your account to continue the conversation.</p>`;
    const sent = await sendEmail({
      to: customer.email as string,
      customerId: customer.customer_id || undefined,
      template: "seller-customer-message",
      subject,
      html,
      tenantId: tenant,
    }).catch((e) => ({
      ok: false,
      error: e instanceof Error ? e.message : "send failed",
    }));

    await withPg(async (c) => {
      await c.query(
        `INSERT INTO public.seller_customer_messages
           (tenant_id, seller_id, customer_key, thread_id, channel, subject, body, status)
         VALUES ($1, $2::uuid, $3, $4::uuid, 'email', $5, $6, $7)`,
        [
          tenant,
          sellerId,
          customer.customer_key,
          threadId,
          subject,
          text,
          sent.ok ? "sent" : "failed",
        ],
      );
    });

    if (!sent.ok) {
      return NextResponse.json(
        {
          error: `The message was saved to the conversation but the email could not be sent${sent.error ? `: ${sent.error}` : ""}`,
          thread_id: threadId,
          email_sent: false,
        },
        { status: 502 },
      );
    }
    return NextResponse.json(
      { ok: true, thread_id: threadId, email_sent: true },
      { status: 201 },
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to send message" },
      { status: 500 },
    );
  }
}
