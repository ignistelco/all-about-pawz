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

// Reserved subdomains that can never be a tenant slug. Mirrors
// RESERVED_TENANT_SLUGS in src/lib/tenants/provision.ts (the provisioning
// service refuses to issue these); duplicated here because the proxy
// runs at the edge and must not import the pg/Stripe-carrying lib.
const RESERVED_SUBDOMAINS = new Set([
  "www", "learn", "api", "admin", "app", "support", "docs", "mail",
  "all-about-pawz", "aapawz", "staging", "dev", "blog", "shop", "book",
  "partners", "seller", "customer", "employee", "vet", "ads", "auth",
])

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
          const res = await fetch(
            `${supabaseUrl}/rest/v1/tenants?select=id,slug,subscription_status,stripe_subscription_id&slug=eq.${encodeURIComponent(sub)}&status=eq.active&limit=1`,
            { headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` } },
          )
          if (res.ok) {
            const rows = (await res.json()) as Array<{
              id: string; slug: string;
              subscription_status: string | null;
              stripe_subscription_id: string | null;
            }>
            const t = rows?.[0]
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
              return NextResponse.next({ request: { headers } })
            }
          }
        } catch {
          // Resolution failure never breaks the main site: fall through.
        }
      }
    }
  }

  // --- Shop: filtered/sorted/paged category URLs render dynamically; the bare
  // category URL stays a CDN-cached ISR page. ---
  const first = pathname.split("/")[2]
  const hasFilterParams = [...request.nextUrl.searchParams.keys()].some(
    (k) => !/^(utm_|gclid|fbclid|msclkid)/.test(k),
  )
  if (
    hasFilterParams &&
    pathname.startsWith("/shop/") &&
    first &&
    !["bag", "category", "collections", "cart"].includes(first)
  ) {
    const url = request.nextUrl.clone()
    url.pathname = `/shop-filtered${pathname.slice("/shop".length)}`
    return NextResponse.rewrite(url)
  }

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
  matcher: ["/((?!api|_next|assets|favicon).*)"],
}
