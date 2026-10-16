// ---------------------------------------------------------------------------
// Supabase Realtime broadcast — the §1.3 carrier for portal-facing events.
// Server-side broadcast goes through Realtime's HTTP API (no WebSocket
// to hold open in a serverless drain): one POST per channel, service-role
// authenticated. A non-2xx or a missing configuration THROWS — the drain
// treats a failed broadcast as a failed delivery and applies the §9.4
// retry profile; a broadcast that silently didn't happen is the failure
// mode this rail exists to eliminate.
// ---------------------------------------------------------------------------

import type { EventEnvelope } from "./envelope";

export type BroadcastFn = (channel: string, envelope: EventEnvelope) => Promise<void>;

export const realtimeBroadcast: BroadcastFn = async (channel, envelope) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("realtime broadcast not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing)");
  }
  const res = await fetch(`${url.replace(/\/$/, "")}/realtime/v1/api/broadcast`, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messages: [
        { topic: channel, event: envelope.type, payload: envelope, private: false },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`realtime broadcast failed: HTTP ${res.status} on ${channel}`);
  }
};
