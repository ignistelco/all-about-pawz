import { NextResponse } from "next/server";
import { sellerActor } from "@/lib/social/host";
import { PLATFORM_CONFIG, type PlatformId } from "@/lib/social/platforms/config";
import { getOperatorKeys, missingKeyFields } from "@/lib/social/platforms/operator-keys";
import { sellerSectionGuard } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/social/platforms — the connect catalog for this seller:
// every platform, how it connects, and whether the operator has configured
// its keys yet (names only — key values never leave the server).
export async function GET() {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const actor = await sellerActor();
  if (!actor) return NextResponse.json({ error: "Not authenticated as a seller" }, { status: 401 });
  const platforms = await Promise.all((Object.keys(PLATFORM_CONFIG) as PlatformId[]).map(async (id) => {
    const cfg = PLATFORM_CONFIG[id];
    let configured = true;
    if (cfg.adminKeys.length > 0) {
      const keys = await getOperatorKeys(id);
      configured = missingKeyFields(id, keys).length === 0;
    }
    return {
      id, label: cfg.label, capability: cfg.capability, authType: cfg.authType,
      connectKind: cfg.oauth ? "oauth" : cfg.authType === "app_password" && id === "bluesky" ? "bluesky"
        : id === "wordpress_self" ? "wordpress_self" : id === "telegram" ? "telegram" : id === "discord" ? "discord"
        : id === "whatsapp" ? "whatsapp" : cfg.capability === "user_handoff" ? "handoff" : "oauth",
      configured,
    };
  }));
  return NextResponse.json({ platforms });
}
