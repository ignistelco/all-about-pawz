import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser, createServerSupabase } from "@/lib/auth/server";
import { deliverDevWebhook } from "@/lib/dev-webhooks";

/**
 * POST /api/dashboard/webhooks/[id]/test — send a signed `ping` event to
 * the subscription's URL right now, so the developer can verify their
 * endpoint and signature handling. Records last_triggered.
 */
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const supabase = await createServerSupabase();
  const { data: sub, error } = await supabase
    .from("webhook_subscriptions")
    .select("id, url, secret, label")
    .eq("id", id)
    .single();
  if (error || !sub) {
    return NextResponse.json({ error: "webhook_not_found" }, { status: 404 });
  }
  const result = await deliverDevWebhook({
    url: sub.url as string,
    secret: sub.secret as string,
    event: "ping",
    data: {
      message: "Test event from All About Pawz Developers.",
      webhook_id: sub.id,
      label: sub.label,
    },
  });
  await supabase
    .from("webhook_subscriptions")
    .update({ last_triggered: new Date().toISOString() })
    .eq("id", id);
  return NextResponse.json(result, { status: 200 });
}
