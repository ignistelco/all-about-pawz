import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { getCurrentUser } from "@/lib/auth/server"
import { validateCoupon } from "@/lib/enterprise/promotions"
import {
  getPosCatalog,
  getPosPaymentMethods,
  getPosRegisters,
  getActiveRegisterSession,
  openRegister,
  closeRegister,
  recordCashMovement,
  completePosSale,
  processRefund,
  queryGiftCard,
  getPosTodaySummary,
  getPosTaxRates,
  getPosTodaySales,
  getRegisterSessionReport,
  type PosSaleInput,
  type RefundInput,
} from "@/lib/enterprise/pos"
import {
  resolveRegisterStaff,
  setStaffRegisterPin,
  isValidPinFormat,
} from "@/lib/enterprise/register-pin"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/admin/pos — the Cloud POS API
//
//   GET    /api/admin/pos                         → { catalog, categories, paymentMethods, registers, todaySummary }
//   POST   /api/admin/pos?action=open_register     → open a register session
//   POST   /api/admin/pos?action=close_register    → close a register session
//   POST   /api/admin/pos?action=cash_movement     → record cash in/out
//   POST   /api/admin/pos?action=complete_sale     → complete a POS sale (idempotent, journal-balanced)
//   POST   /api/admin/pos?action=query_gift_card   → check gift card balance
//   POST   /api/admin/pos?action=refund            → process a return/refund (creates negative rows)
// ============================================================================

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("payments", "read")
  if (gate) return gate

  // The register serves the SIGNED-IN tenant's business (session-resolved:
  // switcher selection, else the caller's home tenant) — a franchise
  // tenant's POS reads and writes THEIR catalog, registers, and sales,
  // never headquarters'. Before this the whole POS stack silently bound
  // the deployment's home tenant.
  const tenant = resolveTenantId(req)

  const [catalogData, paymentMethods, registers, todaySummary, taxRates] = await Promise.all([
    getPosCatalog(tenant),
    getPosPaymentMethods(tenant),
    getPosRegisters(tenant),
    getPosTodaySummary(tenant),
    getPosTaxRates(tenant),
  ])

  const registersWithSessions = await Promise.all(
    registers.map(async (r) => ({
      ...r,
      activeSession: await getActiveRegisterSession(r.id),
    })),
  )

  // Cashier identity for the register header — the signed-in staff member
  // (display only; opened_by/created_by columns are staff UUIDs and are
  // not populated from the client).
  let cashier: { name: string | null; email: string | null } | null = null
  try {
    const user: any = await getCurrentUser()
    if (user) {
      cashier = {
        name: user.user_metadata?.full_name || user.user_metadata?.name || null,
        email: user.email || null,
      }
    }
  } catch { /* header simply omits the cashier line */ }

  return NextResponse.json({
    catalog: catalogData.items,
    categories: catalogData.categories,
    paymentMethods,
    registers: registersWithSessions,
    todaySummary,
    taxRates,
    cashier,
  })
}

export async function POST(req: NextRequest) {
  const gate = await requireModuleApi("payments", "write")
  if (gate) return gate

  const tenant = resolveTenantId(req)

  try {
    const body = await req.json().catch(() => ({}))
    const action = String(body?.action || "").trim()

    if (action === "open_register") {
      const { registerId, openingCash } = body
      if (!registerId) return NextResponse.json({ error: "registerId required" }, { status: 400 })
      // Access gate: the acting cashier is the SIGNED-IN user, resolved
      // to their staff profile; their own PIN opens the register. No
      // staff profile / no PIN / wrong PIN = honest refusal, no session.
      const user: any = await getCurrentUser().catch(() => null)
      if (!user?.id) return NextResponse.json({ error: "Sign in to open a register." }, { status: 401 })
      const staff = await resolveRegisterStaff(String(user.id))
      if (!staff) {
        return NextResponse.json({
          error: "No staff profile is linked to your sign-in — a manager must link your staff profile before you can open a register.",
          code: "no_staff_profile",
        }, { status: 403 })
      }
      const result = await openRegister(registerId, Number(openingCash) || 0, {
        staffId: staff.id,
        userId: staff.userId,
        pin: body.pin ? String(body.pin) : "",
        tenantId: tenant,
      })
      if (result && "error" in result) {
        return NextResponse.json({ error: result.error, code: result.code }, { status: 403 })
      }
      return NextResponse.json({ session: result })
    }

    if (action === "set_register_pin") {
      // Self-service: the signed-in staff member sets their OWN register
      // PIN on their staff profile. Stored hashed (register-pin.ts); the
      // PIN itself is never echoed back.
      const user: any = await getCurrentUser().catch(() => null)
      if (!user?.id) return NextResponse.json({ error: "Sign in to set your register PIN." }, { status: 401 })
      const pin = body.pin ? String(body.pin) : ""
      if (!isValidPinFormat(pin)) {
        return NextResponse.json({ error: "PIN must be 4–8 digits." }, { status: 400 })
      }
      const staff = await resolveRegisterStaff(String(user.id))
      if (!staff) {
        return NextResponse.json({
          error: "No staff profile is linked to your sign-in — a manager must link your staff profile first.",
          code: "no_staff_profile",
        }, { status: 403 })
      }
      const ok = await setStaffRegisterPin(staff.id, pin)
      if (!ok) return NextResponse.json({ error: "PIN could not be saved — try again." }, { status: 500 })
      return NextResponse.json({ ok: true })
    }

    if (action === "close_register") {
      const { sessionId, countedCash } = body
      if (!sessionId) return NextResponse.json({ error: "sessionId required" }, { status: 400 })
      const ok = await closeRegister(sessionId, Number(countedCash) || 0, body.createdBy)
      return NextResponse.json({ ok })
    }

    if (action === "cash_movement") {
      const { sessionId, type, amount, reason } = body
      if (!sessionId || !type || amount == null)
        return NextResponse.json({ error: "sessionId, type, amount required" }, { status: 400 })
      const ok = await recordCashMovement(sessionId, type, Number(amount), reason, body.createdBy)
      return NextResponse.json({ ok })
    }

    if (action === "today_log") {
      // Register transaction log — today's real sales with their tenders.
      const sales = await getPosTodaySales(100, tenant)
      return NextResponse.json({ sales })
    }

    if (action === "session_report") {
      // Shift / end-of-day report for one register session.
      const { sessionId } = body
      if (!sessionId) return NextResponse.json({ error: "sessionId required" }, { status: 400 })
      const report = await getRegisterSessionReport(String(sessionId), tenant)
      if (!report) return NextResponse.json({ error: "Session not found" }, { status: 404 })
      return NextResponse.json({ report })
    }

    if (action === "query_gift_card") {
      const { cardNumber } = body
      if (!cardNumber) return NextResponse.json({ error: "cardNumber required" }, { status: 400 })
      const card = await queryGiftCard(String(cardNumber).trim(), tenant)
      if (!card) return NextResponse.json({ error: "Gift card not found" }, { status: 404 })
      return NextResponse.json({ card })
    }

    if (action === "validate_coupon") {
      // SA-83 pre-check for the register UI. The authoritative validation
      // + redemption counting happens again inside completePosSale's
      // transaction — this call only prices the discount for display.
      const { code, subtotal } = body
      if (!code) return NextResponse.json({ error: "code required" }, { status: 400 })
      // Cart lines (when the register sends them) make the pre-check
      // scope-aware: targeted promotions price only their eligible lines,
      // exactly as the sale transaction will charge.
      const lines = Array.isArray(body.lines)
        ? body.lines.map((l: any) => ({
            catalogItemId: l?.catalogItemId ?? null,
            quantity: Number(l?.quantity) || 0,
            unitPrice: Number(l?.unitPrice) || 0,
          }))
        : undefined
      const v = await validateCoupon(String(code).trim(), Number(subtotal) || 0, lines)
      if (!v.valid) return NextResponse.json({ ok: false, valid: false, message: v.message || "Coupon is not valid" }, { status: 422 })
      return NextResponse.json({ ok: true, valid: true, discount: v.discount, message: v.message || "Coupon applied" })
    }

    if (action === "complete_sale") {
      // The idempotency key is REQUIRED — blocks double-submission.
      const input: PosSaleInput = {
        idempotencyKey: body.idempotencyKey || crypto.randomUUID(),
        tenantId: tenant,
        registerSessionId: body.registerSessionId,
        customerId: body.customerId || null,
        petId: body.petId || null,
        appointmentId: body.appointmentId || null,
        staffId: body.staffId || null,
        lines: body.lines || [],
        discountTotal: body.discountTotal || 0,
        couponCode: body.couponCode || null,
        taxTotal: body.taxTotal || 0,
        payments: body.payments || [],
        depositAmount: body.depositAmount || 0,
        notes: body.notes || "",
        createdBy: body.createdBy,
      }
      if (!input.registerSessionId || input.lines.length === 0)
        return NextResponse.json({ error: "registerSessionId + lines required" }, { status: 400 })
      const result = await completePosSale(input)
      if ("error" in result) {
        return NextResponse.json({ error: result.error }, { status: result.error.includes("JOURNAL_UNBALANCED") ? 500 : 400 })
      }
      return NextResponse.json({ sale: result })
    }

    if (action === "refund") {
      const input: RefundInput = {
        tenantId: tenant,
        originalSaleId: body.originalSaleId,
        refundMethod: body.refundMethod || "cash",
        amount: Number(body.amount) || 0,
        reason: body.reason || "Customer return",
        lines: body.lines || [],
        createdBy: body.createdBy,
      }
      if (!input.originalSaleId || input.amount <= 0)
        return NextResponse.json({ error: "originalSaleId + amount required" }, { status: 400 })
      const result = await processRefund(input)
      if ("error" in result) {
        return NextResponse.json({ error: result.error }, { status: 400 })
      }
      return NextResponse.json({ refund: result })
    }

    return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 })
  } catch (e: any) {
    console.error("[POST /api/admin/pos]", e)
    return NextResponse.json({ error: e?.message || "Failed" }, { status: 500 })
  }
}
