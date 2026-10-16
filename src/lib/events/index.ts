// The event rails (installation I-1) — portals.md Layer 1, installed.
// Producers: migration 20261078 (triggers) + emitEvent for pg producers.
// Publisher: drainOutbox, run every minute by /api/cron/event-drain.
export * from "./registry";
export * from "./envelope";
export * from "./channels";
export * from "./broadcast";
export * from "./consumers";
export * from "./drain";
