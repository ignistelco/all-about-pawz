import { timingSafeEqual } from "crypto";
import { createServiceClient } from "@/lib/social/host";
import { runWorker } from "@/lib/social/publish/engine";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Cron: social publish worker (due scheduled posts + outbox retries +
// series materialization). Fails CLOSED: no CRON_SECRET, no run.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return Response.json({ error: "cron_not_configured" }, { status: 503 });
  }
  const provided = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const ok = provided.length === expected.length && timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
  if (!ok) return Response.json({ error: "unauthorized" }, { status: 401 });
  const result = await runWorker(createServiceClient());
  return Response.json({ ok: true, ...result });
}
