import { NextRequest, NextResponse } from "next/server";
import { sellerActor, createServiceClient } from "@/lib/social/host";
import { PLATFORM_CONFIG, type PlatformId } from "@/lib/social/platforms/config";
import { getOperatorKeys, platformConfigured } from "@/lib/social/platforms/operator-keys";
import { buildAuthorizeUrl, newPkceVerifier, newState, isValidShopDomain } from "@/lib/social/platforms/oauth";
import { sellerSectionGuard } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/social/connect/[platform] — begin OAuth for the signed-in
// seller. Refuses when the operator hasn't configured the platform's keys.
export async function GET(req: NextRequest, { params }: { params: Promise<{ platform: string }> }) {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const { platform } = await params;
  const back = (qs: string) => NextResponse.redirect(new URL(`/seller/social?${qs}`, req.url));
  const cfg = PLATFORM_CONFIG[platform as PlatformId];
  if (!cfg) return back("error=" + encodeURIComponent("Unknown platform."));
  if (!cfg.oauth) return back("error=" + encodeURIComponent(`${cfg.label} does not connect with OAuth — use its connect form.`));
  const actor = await sellerActor();
  if (!actor) return NextResponse.redirect(new URL("/seller/social?error=" + encodeURIComponent("Sign in as a seller first."), req.url));
  const keys = await getOperatorKeys(cfg.id);
  if (!platformConfigured(cfg.id, keys)) return back("error=" + encodeURIComponent(`${cfg.label} is not configured yet — your admin needs to add its platform keys first.`));
  const shop = req.nextUrl.searchParams.get("shop")?.trim().toLowerCase();
  if (cfg.id === "shopify") {
    if (!shop) return back("error=" + encodeURIComponent("Enter your shop domain to connect Shopify."));
    if (!isValidShopDomain(shop)) return back("error=" + encodeURIComponent("Shop domain must look like your-shop.myshopify.com."));
  }
  const state = newState();
  const verifier = cfg.oauth.pkce ? newPkceVerifier() : null;
  const admin = createServiceClient();
  const { error } = await admin.from("social_oauth_states").insert({
    state, tenant_id: actor.tenantId, seller_id: actor.sellerId, user_id: actor.userId,
    platform: cfg.db, pkce_verifier: verifier, shop: shop ?? null,
    expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
  });
  if (error) return back("error=" + encodeURIComponent("Could not start the connection. Try again."));
  const res = NextResponse.redirect(buildAuthorizeUrl(cfg.id, keys, state, { pkceVerifier: verifier ?? undefined, shop: shop ?? undefined }));
  if (shop) res.cookies.set("connect_shop", shop, { httpOnly: true, maxAge: 600, path: "/", sameSite: "lax", secure: process.env.NODE_ENV === "production" });
  return res;
}
