// ---------------------------------------------------------------------------
// onboarding/desk-ticket.ts — file a REAL Support Desk ticket from a
// system event (self-serve onboarding completion, brand-proof filing,
// the deferred tax-form trigger). The desk is the admin's oversight
// surface under the self-serve model (owner ruling 2026-10-22): gates
// act automatically and the ticket is the UPDATE — never an approval
// request. This is the public intake's machinery (lib/support/tickets
// createTicket + appendTicketMessage) driven server-side, so every
// filing lands in the same queue the admin support console works and
// carries a real SUP-#### reference.
// ---------------------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any */

import { createTicket, appendTicketMessage } from "@/lib/support/tickets";

export interface FiledDeskTicket {
  id: string;
  ticketRef: string;
}

/** File a desk ticket + its first message inside the caller's withPg
 *  transaction. requesterType 'seller' with the seller linkage when the
 *  event is a seller's; category is the desk's own vocabulary
 *  ('seller_support' for partner events). */
export async function fileDeskTicket(
  client: any,
  tenant: string,
  input: {
    requesterType: "seller" | "external";
    requesterSellerId?: string | null;
    requesterUserId?: string | null;
    requesterName?: string | null;
    requesterEmail?: string | null;
    subject: string;
    category?: string;
    body: string;
    metadata?: Record<string, unknown>;
  },
): Promise<FiledDeskTicket> {
  const ticket = await createTicket(client, tenant, {
    requesterType: input.requesterType,
    requesterSellerId: input.requesterSellerId ?? null,
    requesterUserId: input.requesterUserId ?? null,
    requesterName: input.requesterName ?? null,
    requesterEmail: input.requesterEmail ?? null,
    subject: input.subject,
    category: (input.category as any) ?? "seller_support",
    priority: "normal",
    channel: "system",
    metadata: input.metadata ?? {},
  });
  await appendTicketMessage(client, tenant, ticket, {
    channel: "system",
    direction: "inbound",
    status: "received",
    body: input.body,
    fromAddress: input.requesterEmail ?? null,
    metadata: { source: "self_serve_system" },
  });
  return { id: ticket.id, ticketRef: ticket.ticketRef };
}

/** Append a follow-up message to an EXISTING ticket, found by its
 *  SUP-#### reference (the desk thread is the record of the gate event:
 *  proof filed → verified/denied lands on the same thread). Returns
 *  false when the ticket can't be found — the caller's own record (the
 *  authorization row) still stands. */
export async function appendToTicketByRef(
  client: any,
  tenant: string,
  ticketRef: string,
  body: string,
): Promise<boolean> {
  const { rows } = await client.query(
    `SELECT id::text AS id, ticket_ref, conversation_id::text AS conversation_id, subject
       FROM public.support_tickets
      WHERE tenant_id = $1 AND ticket_ref = $2 LIMIT 1`,
    [tenant, ticketRef],
  );
  const t = rows[0];
  if (!t) return false;
  await appendTicketMessage(
    client,
    tenant,
    { id: t.id, ticketRef: t.ticket_ref, conversationId: t.conversation_id, subject: t.subject } as any,
    {
      channel: "system",
      direction: "outbound",
      status: "sent",
      body,
      metadata: { source: "self_serve_system" },
    },
  );
  return true;
}
