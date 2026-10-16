// Meta data-deletion callback — the C1 fix pattern.
// The donor route called an intake RPC with arguments the function never
// accepted, through a client that could never pass its own auth checks, and
// wrote a status outside the enum. This handler does the job directly with
// the service client, the way the schema design intended ("platform
// callbacks are accepted only from the service_role worker, which verifies
// the platform's signed request before inserting"):
//   verify HMAC -> insert evidence row (hashed user ref, VALID status)
//   -> retire matching accounts -> mark in_progress.
// Statuses used: 'received' | 'in_progress' | 'completed' | 'rejected'.
import { createHmac, timingSafeEqual, createHash } from "crypto";
import { createServiceClient } from "../host";

export async function handleMetaDataDeletion(args: {
  signedRequest: string;            // raw signed_request form value
  appSecret: string;                // operator Meta app secret (platform keys)
  appUrl: string;                   // public base URL for the status page
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const [sigB64, payloadB64] = (args.signedRequest ?? "").split(".");
  if (!sigB64 || !payloadB64) return { status: 400, body: { error: "invalid_signed_request" } };
  const expected = createHmac("sha256", args.appSecret).update(payloadB64).digest();
  const actual = Buffer.from(sigB64.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return { status: 401, body: { error: "invalid_signature" } };
  }
  const payload = JSON.parse(Buffer.from(payloadB64.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
  const platformUserId = String(payload.user_id ?? "");
  if (!platformUserId) return { status: 400, body: { error: "missing_user_id" } };

  const admin = createServiceClient();
  const confirmationCode = `del_${createHash("sha256").update(platformUserId + Date.now()).digest("hex").slice(0, 24)}`;
  // Evidence row: the platform user reference is stored HASHED, never raw.
  const { error: insErr } = await admin.from("social_data_deletion_requests").insert({
    source: "meta_callback", platform: "facebook",
    platform_user_ref_hash: createHash("sha256").update(platformUserId).digest("hex"),
    confirmation_code: confirmationCode, status: "received",
  });
  if (insErr) return { status: 500, body: { error: "intake_failed" } };

  // Retire what we hold for this Meta user. Meta sends the USER id; Facebook
  // accounts are keyed by PAGE id, so match the user id recorded at connect
  // (metadata.fb_user_id / metadata.platform_user_id) or a direct id match.
  const { data: metaAccounts } = await admin.from("social_accounts")
    .select("id, platform_account_id, metadata")
    .in("platform", ["facebook", "instagram", "threads"]).is("deleted_at", null);
  const matches = (metaAccounts ?? []).filter((a: any) =>
    a.platform_account_id === platformUserId ||
    a.metadata?.fb_user_id === platformUserId ||
    a.metadata?.platform_user_id === platformUserId);
  for (const a of matches) {
    await admin.from("social_oauth_tokens").delete().eq("social_account_id", a.id);
    await admin.from("social_accounts").update({ status: "revoked", deleted_at: new Date().toISOString() }).eq("id", a.id);
  }
  await admin.from("social_data_deletion_requests").update({ status: "in_progress" }).eq("confirmation_code", confirmationCode);
  return { status: 200, body: { url: `${args.appUrl}/data-deletion/status/${confirmationCode}`, confirmation_code: confirmationCode } };
}
