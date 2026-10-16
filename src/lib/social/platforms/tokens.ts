// Token vault I/O. social_oauth_tokens stores AES-GCM envelope bytes in
// bytea columns (access_token_ciphertext / refresh_token_ciphertext —
// migration 20261127); PostgREST speaks bytea as '\x<hex>'. All access goes
// through the server-only admin client; plaintext exists only in memory,
// only server-side.
import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptFromText, encryptToText } from "../crypto/vault";

const toBytea = (text: string) => "\\x" + Buffer.from(text, "utf8").toString("hex");
const fromBytea = (v: unknown): string => {
  if (typeof v === "string" && v.startsWith("\\x")) return Buffer.from(v.slice(2), "hex").toString("utf8");
  if (v instanceof Uint8Array) return Buffer.from(v).toString("utf8");
  return String(v ?? "");
};

export async function storeTokens(admin: SupabaseClient, args: {
  socialAccountId: string; tenantId: string; accessToken: string; refreshToken?: string | null; expiresAt?: string | null; scopes?: string[];
}) {
  const row = {
    social_account_id: args.socialAccountId, tenant_id: args.tenantId,
    access_token_ciphertext: toBytea(encryptToText(args.accessToken)),
    refresh_token_ciphertext: args.refreshToken ? toBytea(encryptToText(args.refreshToken)) : null,
    key_id: process.env.TOKEN_ENCRYPTION_KEY_ID ?? "prod-1",
    expires_at: args.expiresAt ?? null,
    scopes: args.scopes ?? [],
    updated_at: new Date().toISOString(),
  };
  const { error } = await admin.from("social_oauth_tokens").upsert(row, { onConflict: "social_account_id" });
  if (error) throw new Error(`token store failed: ${error.message}`);
}

export async function readTokens(admin: SupabaseClient, socialAccountId: string): Promise<{ accessToken: string; refreshToken: string | null; expiresAt: string | null }> {
  const { data, error } = await admin.from("social_oauth_tokens").select("access_token_ciphertext, refresh_token_ciphertext, expires_at").eq("social_account_id", socialAccountId).maybeSingle();
  if (error || !data) throw new Error("Connected account has no stored credentials. Reconnect the account.");
  return {
    accessToken: decryptFromText(fromBytea(data.access_token_ciphertext)),
    refreshToken: data.refresh_token_ciphertext ? decryptFromText(fromBytea(data.refresh_token_ciphertext)) : null,
    expiresAt: data.expires_at,
  };
}

export async function deleteTokens(admin: SupabaseClient, socialAccountId: string) {
  await admin.from("social_oauth_tokens").delete().eq("social_account_id", socialAccountId);
}
