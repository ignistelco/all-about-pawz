// ---------------------------------------------------------------------------
// WordPress connection for TENANT websites (Franchise Management
// Portal, 2026-10-17) — NOT the social module's WordPress publishing
// adapter (src/lib/social), which pushes posts to a seller's blog.
// This module is the other direction of the owner's model: a franchise
// owner's WEBSITE is their WordPress, and the platform holds a
// verified connection to it per tenant.
//
// The flow is the standard WordPress application-password handshake:
//   1. GET {site}/wp-json/                     (public index: site
//      name + the wp/v2 namespace must be present)
//   2. GET {site}/wp-json/wp/v2/users/me        (Basic auth with the
//      username + application password) -> the WP identity
// Application passwords are a WP core feature (Users -> Profile ->
// Application Passwords); the user creates one named for this
// platform and pastes it once. It is stored ONLY as a token-vault
// envelope (the platform's one secret store,
// src/lib/social/crypto/vault.ts) and never returned by any API.
// ---------------------------------------------------------------------------

import { encryptToText, decryptFromText } from "@/lib/social/crypto/vault"

export const encryptWpPassword = (plain: string): string => encryptToText(plain)
export const decryptWpPassword = (ciphertext: string): string => decryptFromText(ciphertext)

/**
 * Normalize a tenant-entered WordPress site URL: add https:// when no
 * scheme is present, strip trailing slashes and any /wp-admin or
 * /wp-json suffix the user pasted by mistake. http:// is accepted only
 * for localhost (local/staging installs) — production WP sites are
 * https, and application passwords must never travel in cleartext.
 */
export function normalizeWpSiteUrl(raw: string): string | null {
  let v = String(raw || "").trim()
  if (!v) return null
  if (!/^https?:\/\//i.test(v)) v = `https://${v}`
  let u: URL
  try {
    u = new URL(v)
  } catch {
    return null
  }
  if (u.protocol === "http:" && !/^(localhost|127\.0\.0\.1)$/i.test(u.hostname)) return null
  if (u.protocol !== "https:" && u.protocol !== "http:") return null
  u.pathname = u.pathname.replace(/\/(wp-admin|wp-json)\/?$/i, "").replace(/\/+$/, "")
  u.search = ""
  u.hash = ""
  return u.toString().replace(/\/$/, "")
}

/** Application passwords display in space-separated groups; WP
 *  ignores the spaces. Strip them before building the Basic header. */
export function wpBasicAuthHeader(username: string, appPassword: string): string {
  const token = Buffer.from(`${username}:${appPassword.replace(/\s+/g, "")}`, "utf-8").toString("base64")
  return `Basic ${token}`
}

export type WpHandshake =
  | {
      ok: true
      siteName: string | null
      user: { name: string | null; slug: string | null; roles: string[] }
    }
  | { ok: false; error: string }

// Per-fetch budget 5s: the handshake runs two of these in sequence, and a
// tenant site that cannot answer its REST index within 5s is a failed
// connection test — surfaced to the owner as a plain-language error — not
// a reason to hold the connect form open for 10s per leg.
async function fetchJson(url: string, headers: Record<string, string>, timeoutMs = 5_000): Promise<{ status: number; json: any }> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetch(url, { headers, signal: ctl.signal, redirect: "follow" })
    const json = await res.json().catch(() => null)
    return { status: res.status, json }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Run the full handshake against a WordPress site. Every failure is
 * returned as a plain-language error the owner can act on — the
 * caller surfaces it verbatim in the connect form.
 */
export async function testWordPressConnection(
  siteUrl: string,
  username: string,
  appPassword: string,
): Promise<WpHandshake> {
  const base = normalizeWpSiteUrl(siteUrl)
  if (!base) {
    return { ok: false, error: "That doesn't look like a valid WordPress site address. Use the site's full address (https://…)." }
  }
  if (!username.trim()) return { ok: false, error: "Enter the WordPress username." }
  if (!appPassword.trim()) return { ok: false, error: "Enter the application password." }

  // 1. Public REST index.
  let index: { status: number; json: any }
  try {
    index = await fetchJson(`${base}/wp-json/`, { Accept: "application/json" })
  } catch {
    return { ok: false, error: `Could not reach ${base}. Check the address and that the site is online.` }
  }
  if (index.status !== 200 || !index.json || typeof index.json !== "object") {
    return { ok: false, error: `The site at ${base} did not answer as a WordPress REST API (HTTP ${index.status}). Check the address.` }
  }
  const namespaces: string[] = Array.isArray(index.json.namespaces) ? index.json.namespaces : []
  if (!namespaces.includes("wp/v2")) {
    return { ok: false, error: "That site answered, but its REST API doesn't expose the WordPress core endpoints (wp/v2). Permalinks may need to be re-saved in WP Admin → Settings → Permalinks." }
  }
  const siteName = typeof index.json.name === "string" ? index.json.name : null

  // 2. Authenticated identity check with the application password.
  let me: { status: number; json: any }
  try {
    me = await fetchJson(`${base}/wp-json/wp/v2/users/me`, {
      Accept: "application/json",
      Authorization: wpBasicAuthHeader(username.trim(), appPassword),
    })
  } catch {
    return { ok: false, error: "The site stopped answering during the sign-in check. Try again in a moment." }
  }
  if (me.status === 401 || me.status === 403) {
    return { ok: false, error: "WordPress refused the username or application password. Application passwords are created in WP Admin → Users → Profile → Application Passwords — a regular account password won't work here." }
  }
  if (me.status !== 200 || !me.json || typeof me.json !== "object") {
    return { ok: false, error: `WordPress answered the sign-in check with HTTP ${me.status}. Try again, or check the site's security plugins.` }
  }
  return {
    ok: true,
    siteName,
    user: {
      name: typeof me.json.name === "string" ? me.json.name : null,
      slug: typeof me.json.slug === "string" ? me.json.slug : null,
      roles: Array.isArray(me.json.roles) ? me.json.roles.map(String) : [],
    },
  }
}
