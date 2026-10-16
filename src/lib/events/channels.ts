// ---------------------------------------------------------------------------
// The per-surface channel map (framework §10 G6 — portals.md §1.3 assigns
// Realtime to "portal-facing events" without drawing the map; this module
// IS the map, and CHANNELS.md (beside this module) is its human-readable form).
//
// Carrier for this slice: Supabase Realtime broadcast. An event rides the
// channel of every SURFACE its registry subscribers belong to:
//   M9 → customer portal · M10 → seller center · M8/M6 → employee ·
//   M11/M14 → telemedicine · M7 → admin (metrics/oversight is an admin
//   surface) · every event also rides the platform ops channel.
// Subscribers with no portal surface (M1/M2/M3/M5/M13 internals) are
// served by in-process consumers on the drain and, in a later slice, the
// LISTEN/NOTIFY carrier — they add no Realtime channel.
// ---------------------------------------------------------------------------

import { registryByType } from "./registry";

export type Surface = "customer" | "seller" | "employee" | "telemed" | "admin";

const MODULE_SURFACE: Record<string, Surface> = {
  M6: "employee",
  M7: "admin",
  M8: "employee",
  M9: "customer",
  M10: "seller",
  M11: "telemed",
  M14: "telemed",
};

export function channelForSurface(tenantId: string, surface: Surface): string {
  return `aapawz:tenant:${tenantId}:${surface}`;
}

export const PLATFORM_EVENTS_CHANNEL = "aapawz:platform:events";

/** Every Realtime channel an event is broadcast on, in publish order. */
export function channelsForEvent(type: string, tenantId: string): string[] {
  const entry = registryByType.get(type);
  const surfaces = new Set<Surface>();
  if (entry) {
    for (const sub of entry.subscribers) {
      const surface = MODULE_SURFACE[sub];
      if (surface) surfaces.add(surface);
    }
  }
  const channels = [...surfaces].map((s) => channelForSurface(tenantId, s));
  channels.push(PLATFORM_EVENTS_CHANNEL);
  return channels;
}
