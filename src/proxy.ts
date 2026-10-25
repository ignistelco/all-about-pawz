import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { createServerClient } from "@supabase/ssr"

// LMS subdomain routing + multi-tenant role isolation.
//
// 1. learn.aapawz.com → host-based rewrite to /learn/* routes
// 2. /portal/* routes → role validation against Supabase user_roles table
//    Blocks access if the user doesn't have the required role.

const ROLE_ROUTES: Record<string, string> = {
  "/portal/admin": "admin",
  "/portal/employee": "groomer",
  "/portal/grooming": "grooming_customer",
  "/portal/shop": "shop_customer",
  "/portal/learner": "learner",
}

// Tenant-row cache (perf root-cause fix, 2026-10-24): resolving a
// tenant slug costs a Supabase REST round trip, and this proxy runs on
// every matched request — a tenant subdomain paid it per page AND per
// asset the matcher still lets through. Tenant rows change rarely
// (subscription state, template choice), so a 60s in-process map (per
// isolate) is the right price: a subscription flip propagates within
// a minute, the same TTL the repo chrome cache already accepts. Only
// FOUND rows are cached — an unknown slug keeps resolving live.
const TENANT_ROW_TTL_MS = 60_000
type TenantCacheRow = {
  id: string; slug: string;
  subscription_status: string | null;
  stripe_subscription_id: string | null;
  website_mode?: string | null;
  template_key?: string | null;
}
const tenantRowCache = new Map<string, { at: number; row: TenantCacheRow }>()
function tenantRowCacheGet(slug: string): TenantCacheRow | null {
  const e = tenantRowCache.get(slug)
  if (!e) return null
  if (Date.now() - e.at > TENANT_ROW_TTL_MS) { tenantRowCache.delete(slug); return null }
  return e.row
}
function tenantRowCacheSet(slug: string, row: TenantCacheRow): void {
  tenantRowCache.set(slug, { at: Date.now(), row })
}

// Reserved subdomains that can never be a tenant slug. Mirrors
// RESERVED_TENANT_SLUGS in src/lib/tenants/provision.ts (the provisioning
// service refuses to issue these); duplicated here because the proxy
// runs at the edge and must not import the pg/Stripe-carrying lib.
const RESERVED_SUBDOMAINS = new Set([
  "www", "learn", "api", "admin", "app", "support", "docs", "mail",
  "all-about-pawz", "aapawz", "staging", "dev", "blog", "shop", "book",
  "partners", "seller", "customer", "employee", "vet", "ads", "auth",
])

// Top-level route segments the app itself owns (src/app's first-level
// routes and the (site) group's children). A tenant template page may
// never shadow one of these: routing precedence gives them to the real
// route on master and tenant hosts alike, so the template rewrite
// below skips them. Hand-maintained mirror of the route tree, same
// rationale as RESERVED_SUBDOMAINS above.
const RESERVED_ROUTE_SEGMENTS = new Set([
  "access-customer", "access-seller", "account", "admin", "admin-login",
  "checkout", "classroom", "create-account", "customer", "employee",
  "learn", "about", "ads", "advertise", "affiliate",
  "become-a-grooming-partner", "become-a-pharmacy-partner",
  "become-a-seller", "become-a-veterinary-partner", "book",
  "brand-opt-out", "developers", "dmca", "docs", "e-triage", "feedback",
  "free-shipping", "gallery", "gift-cards", "go-live", "help",
  "leave-feedback", "legal", "offers", "onboarding", "open-a-ticket",
  "opt-out", "partner-u", "partners", "pet-education", "pet-insurance",
  "policies", "pricing", "process", "seller", "services", "shop",
  "shop-by-animal", "sitemap", "start-a-return", "subscriptions",
  "support", "telemed", "tenant-site", "veterinary-partners",
])

// Published custom site templates (key + pages), 60s edge cache — the
// same TTL the app-side loader (site-templates-db) converges on.
let templatePagesCache: {
  at: number
  rows: Array<{ key: string; pages: unknown }>
} | null = null

/** True when a PUBLISHED custom template named `templateKey` defines a
 * page with slug `segment`. This is the edge half of
 * resolveTenantTemplatePage: it makes the ROUTING decision only. The
 * (site)/tenant-site/[slug] route re-resolves authoritatively when it
 * renders, and any failure here answers false (no rewrite) so a tenant
 * host degrades to the normal route, never to a broken page. */
async function tenantTemplateHasPage(
  supabaseUrl: string,
  supabaseKey: string,
  templateKey: string,
  segment: string,
): Promise<boolean> {
  try {
    const now = Date.now()
    if (!templatePagesCache || now - templatePagesCache.at > 60_000) {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/site_templates?select=key,pages,status&status=eq.published`,
        {
          headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
          signal: AbortSignal.timeout(2000),
        },
      )
      if (!res.ok) return false
      const rows = await res.json().catch(() => null)
      templatePagesCache = { at: now, rows: Array.isArray(rows) ? rows : [] }
    }
    const tpl = templatePagesCache.rows.find((r) => r.key === templateKey)
    const pages = Array.isArray(tpl?.pages)
      ? (tpl.pages as Array<{ slug?: unknown }>)
      : []
    return pages.some((p) => p?.slug === segment)
  } catch {
    return false
  }
}

export async function proxy(request: NextRequest) {
  const host = (request.headers.get("host") || "").toLowerCase()
  const pathname = request.nextUrl.pathname

  // --- LMS subdomain rewrite ---
  if (host.startsWith("learn.")) {
    if (pathname === "/sign-in" || pathname === "/sign-in/" || pathname === "" || pathname === "/") {
      return NextResponse.rewrite(new URL("/learn/sign-in", request.nextUrl.origin))
    }
    if (!pathname.startsWith("/learn")) {
      return NextResponse.rewrite(
        new URL(`/learn${pathname === "/" ? "" : pathname}`, request.nextUrl.origin)
      )
    }
  }

  // --- Leashed tenant subdomains: <slug>.aapawz.com ---
  // Generalizes the learn-host handling above: the wildcard domain is
  // already on the project, so any active tenant's slug resolves here.
  // The tenant is looked up by slug over the Supabase REST API (the edge
  // cannot carry pg) and stamped as request headers — the same
  // NextResponse.next({ request: { headers } }) pattern the /ads gate
  // below uses — for the portal/data layers to consume:
  //   x-tenant-slug, x-tenant-id, x-tenant-subscription-status,
  //   x-tenant-locked (1 when a subscription is on record and not
  //   active/trialing — the same predicate as the enforcement read).
  // A slug that names a page of the tenant's published site template
  // is rewritten to the dynamic (site)/tenant-site/[slug] route — see
  // tenantTemplateHasPage below.
  // Unknown or reserved slugs fall through to the main site untouched.
  // API routes are outside this proxy's matcher (house pattern): their
  // tenant scope comes from the session, not the host header.
  if (host.endsWith(".aapawz.com")) {
    const sub = host.slice(0, -".aapawz.com".length).split(".")[0]
    if (sub && !RESERVED_SUBDOMAINS.has(sub)) {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
      const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
      if (supabaseUrl && supabaseKey && !supabaseUrl.startsWith("your-")) {
        try {
          const restHeaders = { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` }
          const readTenant = async (cols: string) => {
            const res = await fetch(
              `${supabaseUrl}/rest/v1/tenants?select=${cols}&slug=eq.${encodeURIComponent(sub)}&status=eq.active&limit=1`,
              { headers: restHeaders, signal: AbortSignal.timeout(2000) },
            )
            if (!res.ok) return null
            const rows = await res.json().catch(() => null)
            return Array.isArray(rows) ? rows : null
          }
          // The template columns ride along when the schema carries
          // them; on an older database the base read still resolves
          // the tenant (same fallback shape as site-tenant.ts).
          type TenantRow = {
            id: string; slug: string;
            subscription_status: string | null;
            stripe_subscription_id: string | null;
            website_mode?: string | null;
            template_key?: string | null;
          }
          const cachedRow = tenantRowCacheGet(sub)
          const rows = cachedRow
            ? [cachedRow]
            : ((await readTenant("id,slug,subscription_status,stripe_subscription_id,website_mode,template_key")) ??
              (await readTenant("id,slug,subscription_status,stripe_subscription_id")))
          const t = (rows as TenantRow[] | null)?.[0]
          if (t && !cachedRow) tenantRowCacheSet(sub, t)
          if (t) {
            const headers = new Headers(request.headers)
            headers.set("x-tenant-slug", t.slug)
            headers.set("x-tenant-id", t.id)
            headers.set("x-tenant-subscription-status", t.subscription_status || "")
            const locked =
              !!t.stripe_subscription_id &&
              t.subscription_status !== "active" &&
              t.subscription_status !== "trialing"
            headers.set("x-tenant-locked", locked ? "1" : "0")

            // Tenant template pages: when this tenant's website is
            // platform-templated and its published custom template
            // defines a page for this single-segment slug, the page is
            // host-dependent — it renders on the dynamic twin route,
            // keeping (site)/[slug] host-independent and statically
            // generatable (the 2026-10-23 root-500 fix). Reserved
            // segments keep their real routes; any check failure
            // falls through to the normal route untouched.
            const segment = /^\/([^/]+)$/.exec(pathname)?.[1]
            if (
              segment &&
              !RESERVED_ROUTE_SEGMENTS.has(segment) &&
              t.website_mode === "template" &&
              t.template_key &&
              (await tenantTemplateHasPage(supabaseUrl, supabaseKey, t.template_key, segment))
            ) {
              return NextResponse.rewrite(
                new URL(`/tenant-site/${segment}`, request.nextUrl.origin),
                { request: { headers } },
              )
            }

            return NextResponse.next({ request: { headers } })
          }
        } catch {
          // Resolution failure never breaks the main site: fall through.
        }
      }
    }
  }

  // --- Shop filter routing REMOVED (2026-10-25): this block rewrote
  // param'd /shop URLs to a /shop-filtered dynamic twin so the bare
  // category URL could stay an ISR prerender. Measured platform fact:
  // a middleware rewrite LOSES to an existing prerender of the source
  // path on document loads (param'd requests were served the bare
  // page's prerender, unfiltered), while RSC fetches rewrote fine —
  // so shared/back-button arrivals lied about their URL and in-site
  // clicks worked. The category route now renders filtered and bare
  // URLs itself, server-side, at the canonical address; there is
  // nothing left to rewrite. ---

  // --- Ad Center gate (BL-5): /ads/* is a signed-in portal. Until now
  // the route tree had NO group-level auth check — pages rendered for
  // anyone and only the data APIs verified a session. The gate is the
  // same Supabase session check the /portal/* isolation below runs;
  // the sign-in page and the OAuth callback stay public (the sign-in
  // page already honors ?next=, which is set here on the bounce). ---
  if (pathname === "/ads" || pathname.startsWith("/ads/")) {
    const adsPublic =
      pathname === "/ads/signin" || pathname.startsWith("/ads/auth")
    if (!adsPublic) {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
      const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

      if (supabaseUrl && supabaseKey && !supabaseUrl.startsWith("your-")) {
        let response = NextResponse.next({ request: { headers: request.headers } })

        const supabase = createServerClient(supabaseUrl, supabaseKey, {
          cookies: {
            getAll() { return request.cookies.getAll() },
            setAll(cookiesToSet) {
              cookiesToSet.forEach(({ name, value, options }) => request.cookies.set({ name, value, ...options }))
              response = NextResponse.next({ request })
              cookiesToSet.forEach(({ name, value, options }) => response.cookies.set({ name, value, ...options }))
            },
          },
        })

        const { data: { user } } = await supabase.auth.getUser()

        if (!user) {
          const url = new URL("/ads/signin", request.url)
          url.searchParams.set("next", pathname)
          return NextResponse.redirect(url)
        }

        return response
      }
    }
  }

  // --- Multi-tenant role isolation for /portal/* routes ---
  const matchedPrefix = Object.keys(ROLE_ROUTES).find(prefix => pathname.startsWith(prefix))

  if (matchedPrefix) {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

    if (supabaseUrl && supabaseKey && !supabaseUrl.startsWith("your-")) {
      let response = NextResponse.next({ request: { headers: request.headers } })

      const supabase = createServerClient(supabaseUrl, supabaseKey, {
        cookies: {
          getAll() { return request.cookies.getAll() },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) => request.cookies.set({ name, value, ...options }))
            response = NextResponse.next({ request })
            cookiesToSet.forEach(({ name, value, options }) => response.cookies.set({ name, value, ...options }))
          },
        },
      })

      const { data: { user } } = await supabase.auth.getUser()

      if (!user) {
        return NextResponse.redirect(new URL("/access-customer", request.url))
      }

      const requiredRole = ROLE_ROUTES[matchedPrefix]

      // Resolve this user's active LMS roles. lms.lms_roles lives in the
      // lms schema, which is not API-exposed, so a direct .from("lms_roles")
      // can only error; roles resolve through the caller-scoped
      // public.get_my_lms_roles() RPC (migration 20261163), which returns
      // only the caller's own active roles.
      const { data: rolesData } = await supabase.rpc("get_my_lms_roles")

      const userRoles = rolesData?.map(r => r.role) || []

      // Also check staff table for groomer/owner roles
      if (!userRoles.includes(requiredRole)) {
        const { data: staffData } = await supabase
          .from("staff")
          .select("role")
          .eq("email", user.email)
        if (staffData) {
          staffData.forEach(s => {
            if (s.role === "owner" || s.role === "admin") userRoles.push("admin")
            if (s.role === "groomer" || s.role.includes("groomer")) userRoles.push("groomer")
          })
        }
      }

      if (!userRoles.includes(requiredRole)) {
        return NextResponse.redirect(new URL("/portal/unauthorized", request.url))
      }

      return response
    }
  }

  return NextResponse.next()
}

export const config = {
  // images/ and Shop/ are public/ asset directories (perf root-cause
  // fix, 2026-10-24): they were not excluded, so on tenant subdomains
  // every static image request ran this proxy AND its uncached tenant
  // REST read — 30–90 database round trips per pageview for files that
  // need no routing at all.
  matcher: ["/((?!api|_next|assets|favicon|images|Shop).*)"],
}
