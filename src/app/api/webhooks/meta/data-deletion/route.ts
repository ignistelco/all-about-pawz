import { NextRequest, NextResponse } from "next/server";
import { getOperatorKeys } from "@/lib/social/platforms/operator-keys";
import { appUrl } from "@/lib/social/platforms/config";
import { handleMetaDataDeletion } from "@/lib/social/handlers/meta-data-deletion";

export const dynamic = "force-dynamic";

// Meta data-deletion callback (public endpoint Meta calls when a user
// removes the app). Verifies the signed_request HMAC with the operator's
// Meta app secret, records the request, retires the user's accounts, and
// returns the confirmation code + status URL Meta requires.
export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  const signedRequest = String(form?.get("signed_request") ?? "");
  const keys = await getOperatorKeys("facebook");
  if (!keys.clientSecret) return NextResponse.json({ error: "meta_not_configured" }, { status: 503 });
  const result = await handleMetaDataDeletion({ signedRequest, appSecret: keys.clientSecret, appUrl: appUrl() });
  return NextResponse.json(result.body, { status: result.status });
}

// Public status page data for a confirmation code.
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  if (!code) return NextResponse.json({ error: "missing_code" }, { status: 400 });
  const { createServiceClient } = await import("@/lib/social/host");
  const admin = createServiceClient();
  const { data } = await admin.from("social_data_deletion_requests")
    .select("status, requested_at, completed_at").eq("confirmation_code", code).maybeSingle();
  if (!data) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json(data);
}
