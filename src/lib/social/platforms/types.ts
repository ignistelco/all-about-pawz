// Production adapter contract. Every adapter is a pure server-side module:
// given decrypted credentials + a canonical post, make the platform's real
// HTTP calls and return the platform's own post id/url — or throw
// PublishError with a mapped code. Adapters never touch the database.
import type { PlatformId } from "./config";

export interface MediaItem { url: string; mimeType: string }
export interface PublishInput {
  body: string; title?: string | null; linkUrl?: string | null;
  media: MediaItem[]; idempotencyKey: string;
  platformSpecific?: Record<string, unknown>;
}
export interface AccountContext {
  platformAccountId: string;           // page id / channel id / blog id / chat id / DID / shop domain…
  handle?: string | null;
  accessToken: string;                 // decrypted, in-memory only
  refreshToken?: string | null;
  metadata: Record<string, unknown>;   // social_accounts.metadata (non-secret routing data)
  operator: Record<string, string>;    // decrypted operator keys for this platform (bot token etc.)
}
export interface PublishResult { platformPostId: string; url?: string; note?: string }
export class PublishError extends Error {
  // ambiguous = the request may have reached the platform (network failure,
  // timeout, 5xx). Ambiguous failures are NEVER auto-retried: a blind retry
  // can double-post. They land the target in 'unknown' for a human decision.
  constructor(public code: string, message: string, public retryable = false, public ambiguous = false) { super(message); }
}
export interface PlatformAdapter {
  platform: PlatformId;
  publish(input: PublishInput, account: AccountContext): Promise<PublishResult>;
  validate?(input: PublishInput, account: AccountContext): string[]; // human-readable problems, [] = ok
}

// Shared fetch helper: JSON with platform error mapping, no token logging.
export async function httpJson(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<any> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 30_000);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await res.text();
    let json: any = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
    if (!res.ok) {
      const msg = json?.error?.message ?? json?.message ?? json?.error_description ?? text.slice(0, 300) ?? res.statusText;
      // 429 = rejected before processing (safe to retry). 5xx = the platform
      // may have processed it (ambiguous — never auto-retry).
      throw new PublishError(`http_${res.status}`, `${url.split("?")[0]} -> ${res.status}: ${msg}`, res.status === 429 || res.status >= 500, res.status >= 500);
    }
    return json;
  } catch (e) {
    if (e instanceof PublishError) throw e;
    // Network failure / timeout: the request may or may not have landed.
    throw new PublishError("network_error", `Network failure calling ${url.split("?")[0]}: ${e instanceof Error ? e.message : String(e)}`, true, true);
  } finally { clearTimeout(t); }
}
export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
export const firstMedia = (input: PublishInput, kind: "image" | "video") =>
  input.media.find((m) => m.mimeType.startsWith(kind + "/"));
