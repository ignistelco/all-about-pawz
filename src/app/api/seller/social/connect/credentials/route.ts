import { NextRequest, NextResponse } from "next/server";
import { sellerActor, createServiceClient } from "@/lib/social/host";
import { saveConnectedAccount } from "@/lib/social/platforms/connect";
import { getOperatorKeys } from "@/lib/social/platforms/operator-keys";
import { sellerSectionGuard } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// POST /api/seller/social/connect/credentials — the non-OAuth connect
// paths: Bluesky app password, self-hosted WordPress application password,
// Telegram/Discord via the operator bot, WhatsApp via the operator's Meta
// configuration, and handoff accounts (Snapchat/Messages). Secrets go
// straight into the encrypted vault via saveConnectedAccount.
export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const actor = await sellerActor();
  if (!actor) return NextResponse.json({ error: "Not authenticated as a seller" }, { status: 401 });
  const body = await req.json().catch(() => null) as Record<string, string> | null;
  if (!body?.kind) return NextResponse.json({ error: "Missing connect kind" }, { status: 400 });
  const admin = createServiceClient();
  const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
  try {
    switch (body.kind) {
      case "bluesky": {
        const handle = (body.handle ?? "").trim().replace(/^@/, "");
        if (!handle || !body.appPassword) return fail("Enter your Bluesky handle and an app password.");
        const res = await fetch("https://bsky.social/xrpc/com.atproto.server.createSession", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ identifier: handle, password: body.appPassword }) });
        const json: any = await res.json().catch(() => null);
        if (!res.ok || !json?.accessJwt) return fail(`Bluesky sign-in failed: ${json?.message ?? res.status}. Use an App Password (Bluesky → Settings → App Passwords), not your main password.`);
        await saveConnectedAccount(admin, actor, { platform: "bluesky", identity: { platformAccountId: json.did, displayName: json.handle, handle: json.handle, metadata: { handle: json.handle } }, accessToken: json.accessJwt, refreshToken: json.refreshJwt ?? null });
        return NextResponse.json({ ok: true, connected: "bluesky" });
      }
      case "wordpress_self": {
        const siteUrl = (body.siteUrl ?? "").trim().replace(/\/$/, "");
        const username = (body.username ?? "").trim();
        const appPassword = (body.appPassword ?? "").replace(/\s+/g, "");
        if (!siteUrl.startsWith("https://")) return fail("Site URL must start with https:// — Application Passwords require HTTPS.");
        const creds = Buffer.from(`${username}:${appPassword}`).toString("base64");
        const res = await fetch(`${siteUrl}/wp-json/wp/v2/users/me`, { headers: { authorization: `Basic ${creds}` } });
        const json: any = await res.json().catch(() => null);
        if (!res.ok || !json?.id) return fail("Could not verify that WordPress site. Check the URL, username and Application Password (wp-admin → Users → Profile → Application Passwords).");
        await saveConnectedAccount(admin, actor, { platform: "wordpress_self", identity: { platformAccountId: `${siteUrl}#${json.id}`, displayName: json.name ?? siteUrl, handle: siteUrl, metadata: { siteUrl, wpUserId: json.id, username } }, accessToken: creds });
        return NextResponse.json({ ok: true, connected: "wordpress_self" });
      }
      case "telegram": {
        const chat = (body.chat ?? "").trim();
        const keys = await getOperatorKeys("telegram");
        if (!keys.botToken) return fail("Telegram is not configured yet — your admin needs to add the bot token first.", 409);
        const res = await fetch(`https://api.telegram.org/bot${keys.botToken}/getChat?chat_id=${encodeURIComponent(chat)}`);
        const json: any = await res.json().catch(() => null);
        if (!json?.ok) return fail("Telegram could not find that chat. Add the bot to your channel as an admin first, then enter the channel @username or chat ID.");
        await saveConnectedAccount(admin, actor, { platform: "telegram", identity: { platformAccountId: String(json.result.id), displayName: json.result.title ?? json.result.username ?? chat, handle: json.result.username, metadata: { chatId: String(json.result.id), type: json.result.type } }, accessToken: "" });
        return NextResponse.json({ ok: true, connected: "telegram" });
      }
      case "discord": {
        const channelId = (body.channelId ?? "").trim();
        const keys = await getOperatorKeys("discord");
        if (!keys.botToken) return fail("Discord is not configured yet — your admin needs to add the bot token first.", 409);
        const res = await fetch(`https://discord.com/api/v10/channels/${channelId}`, { headers: { authorization: `Bot ${keys.botToken}` } });
        const json: any = await res.json().catch(() => null);
        if (!res.ok || !json?.id) return fail("Discord could not read that channel. Make sure the bot is installed in the server and can view the channel, then paste the channel ID.");
        await saveConnectedAccount(admin, actor, { platform: "discord", identity: { platformAccountId: channelId, displayName: `#${json.name}`, handle: json.name, metadata: { channelId, guildId: json.guild_id } }, accessToken: "" });
        return NextResponse.json({ ok: true, connected: "discord" });
      }
      case "whatsapp": {
        const keys = await getOperatorKeys("whatsapp");
        if (!keys.accessToken || !keys.phoneNumberId) return fail("WhatsApp is not configured yet — your admin needs to add the system-user token and phone number ID first.", 409);
        const res = await fetch(`https://graph.facebook.com/v21.0/${keys.phoneNumberId}?fields=display_phone_number,verified_name`, { headers: { authorization: `Bearer ${keys.accessToken}` } });
        const json: any = await res.json().catch(() => null);
        if (!res.ok) return fail("Meta rejected the WhatsApp configuration. Your admin should check the token and phone number ID.");
        await saveConnectedAccount(admin, actor, { platform: "whatsapp", identity: { platformAccountId: keys.phoneNumberId, displayName: `${json.verified_name ?? "WhatsApp"} (${json.display_phone_number ?? ""})`, metadata: { phoneNumberId: keys.phoneNumberId, wabaId: keys.wabaId } }, accessToken: "" });
        return NextResponse.json({ ok: true, connected: "whatsapp" });
      }
      case "handoff": {
        const platform = body.platform as "snapchat" | "messages";
        if (platform !== "snapchat" && platform !== "messages") return fail("Handoff connect is only for Snapchat and Messages.");
        const handle = (body.handle ?? "").trim();
        if (!handle) return fail("Enter a username/handle to connect.");
        await saveConnectedAccount(admin, actor, { platform, identity: { platformAccountId: handle, displayName: handle, handle, metadata: {} }, accessToken: "" });
        return NextResponse.json({ ok: true, connected: platform });
      }
      default:
        return fail("Unknown connect kind.");
    }
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Connection failed.", 500);
  }
}
