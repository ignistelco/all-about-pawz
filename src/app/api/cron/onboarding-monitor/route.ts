import { timingSafeEqual } from "crypto";
import { runOnboardingMonitoring } from "@/lib/onboarding/monitoring";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Cron: onboarding monitoring (spec §6 — expiry reminders at 30/14/7
// days, capability lapse → RESTRICTED, grace period → SUSPENDED,
// sanctions rescreen flags). Fails CLOSED: no CRON_SECRET, no run —
// the same pattern as /api/cron/social-publish.
async function handle(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return Response.json({ error: "cron_not_configured" }, { status: 503 });
  }
  const provided = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const ok = provided.length === expected.length && timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
  if (!ok) return Response.json({ error: "unauthorized" }, { status: 401 });
  const result = await runOnboardingMonitoring();
  return Response.json({ ok: true, ...result });
}

export async function GET(req: Request) {
  return handle(req);
}

export async function POST(req: Request) {
  return handle(req);
}
