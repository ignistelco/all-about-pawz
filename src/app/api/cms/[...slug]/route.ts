import { NextRequest, NextResponse } from "next/server"
import { repo, type CmsResource } from "@/lib/repo"
import { sendBookingConfirmation, sendConsultationRequest } from "@/lib/email"
import { offload } from "@/lib/offload"
import { captureServerEvent, logAnalyticsEvent } from "@/lib/analytics-server"
import { requireAdminApi } from "@/lib/admin/gate"
import { pgQuery } from "@/lib/pg"
import { resolveSiteTenant } from "@/lib/site-tenant"

const RESOURCES = new Set<CmsResource>([
  "services", "products", "gallery", "packages", "addons", "faqs",
  "policies", "testimonials", "bookings", "consultations", "messages",
  "orders", "order_items", "customers", "dogs", "activity_log", "dog_breeds",
  "staff", "haircut_styles",
  "coat_types", "coat_textures", "coat_lengths", "coat_conditions", "shedding_levels",
  "clip_lengths", "body_styles", "leg_styles", "face_styles", "head_styles",
  "ear_styles", "tail_styles", "feet_styles",
  "sanitary_options", "nail_services", "paw_pad_services", "ear_services",
  "teeth_services", "deshedding_services", "coat_techniques",
  "dog_grooming_profiles", "appointment_grooming_requests",
  "blocked_times", "availability", "service_pricing",
  "invoices", "invoice_items", "email_messages", "communications", "product_reviews",
  "pet_product_filters", "pet_product_filter_values", "pet_category_filters",
  "serviceItems",
])

// Resources the PUBLIC website forms are allowed to write to without admin
// sign-in. These are the only endpoints under /api/cms that any anonymous
// visitor can POST/PUT/DELETE — every other resource (orders, customers,
// staff, invoices, products, services, …) requires an admin session.
//
//   - bookings        → /book (booking-form)
//   - consultations    → /book/consultation (consultation-form, booking-wizard-v2)
//   - dogs             → booking-wizard-v2 (creates a pet profile before booking)
//   - messages         → /contact (contact-form)
//   - newsletter       → footer newsletter form
//   - product_reviews  → shop product pages (moderated, visible:false on insert)
//
// Anything else (orders, order_items, customers, staff, invoices,
// invoice_items, services, products, …) is admin-only on writes.
const PUBLIC_WRITE_RESOURCES = new Set<string>([
  "bookings", "consultations", "dogs", "messages", "newsletter", "product_reviews",
])

function isResource(k: string): k is CmsResource {
  return RESOURCES.has(k as CmsResource)
}

// Resources the PUBLIC website reads anonymously over GET. This is the
// complete list, traced caller by caller (2026-10-13) — everything else
// under /api/cms requires an admin session to READ, not just to write:
//
//   - services, serviceItems → public site islands (services accordion,
//     featured services grid) via useCms()
//   - testimonials           → home page island via useCms()
//   - faqs                   → FAQ accordion via useCms()
//   - policies               → policy boxes via useCms()
//   - gallery                → gallery grid via useCms()
//   - addons                 → pricing page add-ons grid via useCms()
//
// The special GET branches below follow the same rule: "settings" is read
// anonymously by the site chrome on every public page (and by the signed-in
// customer support page, which is not an admin session), and "banners" /
// "navigation" are read by the public promo banner and footer links.
// "status", "stats", and "newsletter" are admin-only: stats embeds full
// recent booking and contact-message rows, and the newsletter list is
// subscriber email addresses.
//
// Every other resource carries people, pet, order, or money data —
// customers, dogs, bookings, consultations, messages, orders, order_items,
// invoices, invoice_items, staff, activity_log, email_messages,
// communications, dog_grooming_profiles, appointment_grooming_requests —
// or simply has no anonymous reader anywhere in the codebase (products,
// packages, the grooming-style taxonomies, catalog facets, availability,
// service_pricing, product_reviews, …; the admin and the booking flow read
// those server-side through the repo or through gated /api/admin routes).
// Public FORMS still write to bookings / consultations / dogs / messages /
// product_reviews via POST — a public write never implied a public read.
const PUBLIC_READ_RESOURCES = new Set<string>([
  "services", "serviceItems", "testimonials", "faqs", "policies", "gallery", "addons",
])

// Enforce the admin gate on writes for any resource that is NOT in the
// public allowlist. Returns a NextResponse (401/500) when access is denied,
// or null when the caller is allowed to proceed.
async function enforceWriteGate(resource: CmsResource): Promise<NextResponse | null> {
  if (PUBLIC_WRITE_RESOURCES.has(resource)) return null
  return await requireAdminApi()
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await ctx.params
  const [resource, id] = slug

  if (resource === "status") {
    const gate = await requireAdminApi()
    if (gate) return gate
    const { getBackend } = await import("@/lib/repo")
    return NextResponse.json({ backend: await getBackend(), supabaseConfigured: !!(process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL), resendReady: !!process.env.RESEND_API_KEY })
  }
  if (resource === "stats") {
    const gate = await requireAdminApi()
    if (gate) return gate
    return NextResponse.json(await repo.stats())
  }
  // S5 host→tenant binding: the public reads below (settings, banners,
  // navigation) serve the tenant resolved from the request host. Unknown
  // hosts, the master domain, and any DB failure all resolve to the master
  // tenant — never an error, never another tenant's rows. Admin-gated
  // branches above (status, stats, writes) are untouched.
  const siteTenantId = (await resolveSiteTenant()).id
  if (resource === "settings") return NextResponse.json(await repo.getSettings(siteTenantId))
  if (resource === "newsletter") {
    const gate = await requireAdminApi()
    if (gate) return gate
    return NextResponse.json(await repo.listNewsletter())
  }
  // CMS publish path: banners and navigation links are managed in the
  // admin CMS (cms_banners / cms_navigation) and READ here — until this
  // reader existed, publishing a banner in the admin changed nothing on
  // the public site.
  if (resource === "banners") {
    try {
      const rows = await pgQuery(
        `SELECT id, name, banner_type, headline, subheadline, cta_label, cta_url,
                image_url, placement, dismissible
           FROM public.cms_banners
          WHERE tenant_id = $1 AND is_active = true
            AND (starts_at IS NULL OR starts_at <= now())
            AND (ends_at IS NULL OR ends_at >= now())
          ORDER BY sort_order ASC, created_at ASC`,
        [siteTenantId],
      )
      return NextResponse.json(rows)
    } catch {
      return NextResponse.json([])
    }
  }
  if (resource === "navigation") {
    const menu = req.nextUrl.searchParams.get("menu") || "footer"
    try {
      const rows = await pgQuery(
        `SELECT id, label, url, icon, sort_order
           FROM public.cms_navigation
          WHERE tenant_id = $1 AND menu_key = $2 AND is_active = true
          ORDER BY sort_order ASC, created_at ASC`,
        [siteTenantId, menu],
      )
      return NextResponse.json(rows)
    } catch {
      return NextResponse.json([])
    }
  }
  if (!isResource(resource)) return NextResponse.json({ error: `Unknown resource: ${resource}` }, { status: 404 })
  // Read gate: only the proved-public content resources above are readable
  // without a session. Every other resource — list AND single-record —
  // requires the same admin session the write gate already demands.
  if (!PUBLIC_READ_RESOURCES.has(resource)) {
    const gate = await requireAdminApi()
    if (gate) return gate
  }
  if (id) {
    const rec = await repo.get(resource, id)
    if (!rec) return NextResponse.json({ error: "Not found" }, { status: 404 })
    return NextResponse.json(rec)
  }
  return NextResponse.json(await repo.list(resource))
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await ctx.params
  const [resource] = slug

  if (resource === "settings") {
    // Settings writes are admin-only — the public site only reads them via GET.
    const gate = await requireAdminApi()
    if (gate) return gate
    const body = await req.json()
    if (body.settings && typeof body.settings === "object") {
      await repo.saveSettings(body.settings as Record<string, string>)
      return NextResponse.json({ ok: true })
    }
    if (body.key) {
      await repo.saveSettings({ [body.key]: String(body.value ?? "") })
      return NextResponse.json({ ok: true })
    }
    return NextResponse.json({ error: "Invalid settings payload" }, { status: 400 })
  }

  if (!isResource(resource)) return NextResponse.json({ error: `Unknown resource: ${resource}` }, { status: 404 })

  // Gate: only public-form resources (bookings, consultations, dogs, messages,
  // newsletter, product_reviews) accept anonymous writes. Everything else
  // (orders, customers, staff, invoices, services, products, …) requires
  // an admin session.
  const writeGate = await enforceWriteGate(resource)
  if (writeGate) return writeGate

  // Online self-booking gate (org quick action "Toggle Online
  // Self-Booking" writes online_booking_enabled into the settings store).
  // Staff bookings go through the admin CRM routes and are unaffected.
  if (resource === "bookings") {
    const settings = await repo.getSettings().catch(() => ({}) as Record<string, string>)
    if (settings.online_booking_enabled === "false") {
      return NextResponse.json({ error: "Online booking is currently turned off — please call us to book." }, { status: 403 })
    }
  }

  const body = await req.json()
  const rec = await repo.create(resource, body)

  // ---- Email notifications (fail-soft, OFFLOADED 2026-10-24) ----
  // Bare fire-and-forget promises can be frozen by the platform the moment
  // this response flushes (the send silently never happens). offload()
  // keeps the invocation alive until the send settles — same response
  // timing, guaranteed delivery attempt.
  if (resource === "bookings") {
    offload(sendBookingConfirmation(rec as any), "cms-booking-confirm-email")
  } else if (resource === "consultations") {
    offload(sendConsultationRequest(rec as any), "cms-consultation-email")

    // Authoritative generate_lead — the consultation was actually submitted
    // and persisted (server-side, independent of cookie consent). Fail-safe:
    // neither helper ever throws; the wrap is belt-and-braces so analytics
    // can NEVER fail the submission response.
    try {
      const c: any = rec
      const props: Record<string, unknown> = {
        lead_type: "consultation",
        currency: "USD",
        value: 0,
      }
      if (c?.email) props.email = c.email
      if (c?.breed) props.breed = c.breed
      if (c?.dogName) props.dog_name = c.dogName
      await captureServerEvent({ event: "generate_lead", distinctId: c?.email || undefined, properties: props })
      await logAnalyticsEvent({
        event: "generate_lead",
        data: props,
        page: "/book/consultation",
        value: 0,
        currency: "USD",
      })
    } catch { /* analytics must never fail the submission */ }
  }

  return NextResponse.json(rec, { status: 201 })
}

export async function PUT(req: NextRequest, ctx: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await ctx.params
  const [resource, id] = slug
  if (!isResource(resource) || !id) return NextResponse.json({ error: "Bad request" }, { status: 400 })
  const writeGate = await enforceWriteGate(resource)
  if (writeGate) return writeGate
  const body = await req.json()
  const rec = await repo.update(resource, id, body)
  return NextResponse.json(rec)
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await ctx.params
  const [resource, id] = slug
  if (!isResource(resource) || !id) return NextResponse.json({ error: "Bad request" }, { status: 400 })
  const writeGate = await enforceWriteGate(resource)
  if (writeGate) return writeGate

  // When a product is deleted, archive its Stripe twin too (fail-soft — the
  // catalog row is the source of truth, so deletion must always succeed).
  let stripeCleanup: { ok: boolean; detail?: string } | null = null
  if (resource === "products") {
    try {
      const p = await repo.get("products", id)
      if (p?.stripeProductId && process.env.STRIPE_SECRET_KEY) {
        const { default: Stripe } = await import("stripe")
        const stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
        await stripe.products.update(p.stripeProductId, { active: false })
        if (p.stripePriceId) {
          await stripe.prices.update(p.stripePriceId, { active: false }).catch(() => {})
        }
        stripeCleanup = { ok: true }
      }
    } catch (e: any) {
      stripeCleanup = { ok: false, detail: e?.message || "Stripe archive failed" }
    }
  }

  await repo.remove(resource, id)
  return NextResponse.json({ ok: true, ...(stripeCleanup ? { stripeCleanup } : {}) })
}

// ---------------------------------------------------------------------------

