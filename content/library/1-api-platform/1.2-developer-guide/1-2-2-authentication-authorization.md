---
number: "1.2.2"
title: "Authentication and Authorization"
slug: "authentication-and-authorization"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.2-developer-guide/1-2-2-authentication-authorization.md"
---

# Authentication and Authorization

Authentication on the Platform answers two questions in order: who is this, and which door are they allowed through? The codebase is opinionated about both, and the opinions shape every integration you build. Access to the API, and the use of every credential, are governed by the Developer Agreement (§2.7.1) and the Developer API Terms (§2.7.2).

## Portals, not roles

The Platform does not have one login with a role flag. It has portals — `customer`, `groomer`, `seller`, `admin`, `lms` — declared as the `PortalId` type in `src/lib/pawz-auth.ts`, each with its own definition in the `PORTALS` record. A portal is a door with its own gate. The gate logic lives in `validatePortalAccess(portal, user)`: it decides whether a resolved user may enter that portal, and the check runs server-side on every request.

The helper that ties it together is `sessionForPortal(portal)` in `src/lib/portal-session-scope.ts`. Its header comment states the philosophy plainly: "The client never decides who someone is; each door answers for itself." If you are building anything that serves a portal — a page, an API route, a tool — you call `sessionForPortal` for that portal and you get back either an allowed user or nothing. There is no middle state.

## How a session is established

Two paths, in order:

1. **The signed portal session cookie.** `signSession(user)` in `pawz-auth.ts` mints a token, `verifySessionToken` validates it, and the cookie name is `SESSION_COOKIE_NAME`. The session payload carries who the user is and which portals they may enter; the signature is what makes it trustworthy. `verifySessionToken` returning null means "no session," not "try harder."
2. **The Supabase SSR fallback.** If there is no portal cookie but a Supabase auth session exists (site-origin sign-ins), `sessionForPortal` resolves the portal user from the Supabase user id via `resolvePortalUser`. This is how a customer who signed in on the storefront is recognized when they enter the customer portal — the Platform bridges the two identity systems instead of forcing a second login.

After resolution, `validatePortalAccess` runs for the requested portal. Skip that call and you have built a door that does not check who is entering.

## The credential split: service role and anon

Server code talks to Supabase with the service-role key (`src/lib/supabase.ts` builds the client from `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`). The service role bypasses row-level security — full stop. That is what makes it useful for trusted server code (the checkout route, the webhook handlers, the POS writer) and what makes it dangerous anywhere else: it never leaves the server, never appears in client bundles, and never gets logged.

Note the failure behavior in `supabase.ts` and `repo.ts`: when the keys are not set, the client is built against placeholder values and reads return empty results. The site renders; the data is just missing. If your integration suddenly sees empty tables, check the environment before you check the database.

The browser, meanwhile, only ever sees the anon key, and the anon key is only as powerful as the row-level security policies — which is the point. Row-level security is the security boundary you test, not the key.

## Issued API credentials

API credentials are issued by the Company. There is no self-serve key generation and no open developer sign-up: the Company issues credentials to manufacturer and supplier accounts, for importing data, under the Developer Agreement (§2.7.1) and the Developer API Terms (§2.7.2).

Each issued credential carries:

- A name that states its purpose, so usage can be logged and audited by name.
- An environment: a credential works only in the environment it was issued for.
- A set of scopes that name the domains the credential may reach — for example `catalog:read` and `orders:write`. A credential reaches only the domains in its scopes.
- A value shown once, at issuance. Store it in a secret manager at that moment; the Company does not display it again.

Where a third-party application acts on behalf of a seller, it does so under credentials the Company issued for that seller relationship. The seller may ask the Company to revoke those credentials, and revocation ends the application's access.

What this means for your integration:

- **Server-side work:** use the credential the Company issued to the account, keep it in a secret manager, inject it at deploy time, and scope your queries by `tenant_id` yourself — the credential will not do it for you.
- **Anything the browser touches:** the browser gets the anon key and row-level security does the enforcement. Design your row-level security policies before you ship, and test them with the anon key, not the service role.
- **Portal work:** resolve the session with `sessionForPortal`. Never roll your own cookie parsing, and never trust a client-supplied "I am an admin" claim.
- **Anything credential-shaped** — session tokens, issued API credentials, webhook signing secrets: encrypt at rest, name every credential by purpose, and revoke on suspicion, not on confirmation.

## The rules that prevent nearly every breach

- Secret keys stay server-side, injected at deploy time from a secret manager — never baked into images, never committed to code repositories, never pasted into chat.
- Rotate on schedule and on suspicion, with overlap so rotation does not cause downtime.
- Log key usage by key name so anomalies surface: a sync credential suddenly reading the payments domain at 3 a.m. is worth an alert.
- Treat `401` as a signal to investigate — check for key corruption first, because it is the classic cause on this Platform — not as a cue to retry.
- When in doubt, choose the narrower credential and the shorter lifetime.

Questions about credentials issued to your account: support@aapawz.com.
