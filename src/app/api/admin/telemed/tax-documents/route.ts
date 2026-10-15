import { NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"
import { getActorIdFromRequest } from "@/lib/quick-actions/audit"
import {
  recordVetTaxDocument,
  updateVetTaxDocument,
  getAdminTaxOverview,
  VET_TAX_DOC_TYPES,
  VET_TAX_DOC_STATUSES,
} from "@/lib/telemedicine/payouts"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET / POST /api/admin/telemed/tax-documents — Telemedicine §17.4
// TAX HANDLING & 1099 REPORTING: the vet tax-document register desk +
// the reporting read. Gate: telemed module (read / write).
// Store: clinical.telemed_vet_tax_documents (created live 20261062 from
// the tree, mirroring the platform's seller_tax_documents register —
// payouts.ts's header).
//
// GET ?vet_id=&year= → the register (W-9 collection + 1099-NEC
// records) and the reporting read: per vet, per tax year, what the
// platform PAID OUT (released payouts by released_at year — the
// amounts a 1099-NEC reports), reversals reported separately, and
// recorded-but-unpaid amounts in their own block.
//
// POST actions:
//   "record" {vetId, docType: W-9 | 1099-NEC, taxYear?, documentUrl?,
//     status?} → register a document record (audited)
//   "update" {documentId, status, documentUrl?} → move a record
//     (pending | received | verified | issued | rejected; 'issued'
//     requires the artifact URL — the register records the issued
//     form, it does not generate or file it; no IRS integration
//     exists and none is pretended)
// ============================================================================

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(req: Request) {
  const denied = await requireModuleApi("telemed", "read")
  if (denied) return denied
  const url = new URL(req.url)
  const vetId = (url.searchParams.get("vet_id") || "").trim()
  const yearRaw = (url.searchParams.get("year") || "").trim()
  if (vetId && !UUID_RE.test(vetId)) {
    return NextResponse.json(
      { ok: false, error: "bad_vet_id", message: "vet_id must be a uuid." },
      { status: 400 },
    )
  }
  const year = yearRaw ? Number(yearRaw) : undefined
  if (yearRaw && (!Number.isInteger(year) || year! < 2000 || year! > 2100)) {
    return NextResponse.json(
      { ok: false, error: "bad_year", message: "year must be a tax year." },
      { status: 400 },
    )
  }
  try {
    const tenantId = resolveTenantId(req)
    const tax = await withPg((client) =>
      getAdminTaxOverview(client, tenantId, {
        vetId: vetId || undefined,
        year,
      }),
    ).catch(() => null)
    if (!tax) {
      return NextResponse.json(
        { ok: false, error: "db_unavailable" },
        { status: 503 },
      )
    }
    return NextResponse.json({ ok: true, tax })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: "db_unavailable", message: err instanceof Error ? err.message : "db" },
      { status: 503 },
    )
  }
}

export async function POST(req: Request) {
  const denied = await requireModuleApi("telemed", "write")
  if (denied) return denied
  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: "bad_json" }, { status: 400 })
  }
  const action = String(body?.action || "").trim()
  if (action !== "record" && action !== "update") {
    return NextResponse.json(
      { ok: false, error: "bad_action", message: "action must be record | update." },
      { status: 400 },
    )
  }
  const actorAuthUserId = await getActorIdFromRequest(req)
  try {
    const tenantId = resolveTenantId(req)
    if (action === "record") {
      const vetId = String(body?.vetId || "").trim()
      if (!UUID_RE.test(vetId)) {
        return NextResponse.json(
          { ok: false, error: "missing_vet", message: "record needs the vet id (uuid)." },
          { status: 400 },
        )
      }
      const taxYearRaw = body?.taxYear
      const taxYear =
        taxYearRaw == null || taxYearRaw === "" ? null : Number(taxYearRaw)
      if (taxYear != null && (!Number.isInteger(taxYear) || taxYear < 2000 || taxYear > 2100)) {
        return NextResponse.json(
          { ok: false, error: "bad_year", message: "taxYear must be a tax year." },
          { status: 400 },
        )
      }
      const result = await withPg((client) =>
        recordVetTaxDocument(client, tenantId, actorAuthUserId, req, {
          vetId,
          docType: String(body?.docType || "").trim(),
          taxYear,
          documentUrl: typeof body?.documentUrl === "string" ? body.documentUrl : null,
          status: typeof body?.status === "string" ? body.status : null,
        }),
      ).catch(() => null)
      if (!result) {
        return NextResponse.json(
          { ok: false, error: "db_unavailable" },
          { status: 503 },
        )
      }
      if (!result.ok) {
        const messages: Record<string, { status: number; message: string }> = {
          vet_not_found: { status: 404, message: "No veterinarian matches that id." },
          bad_doc_type: {
            status: 400,
            message: `docType must be one of ${VET_TAX_DOC_TYPES.join(" | ")} — the documents the vet relationship uses.`,
          },
          bad_status: {
            status: 400,
            message: `status must be one of ${VET_TAX_DOC_STATUSES.join(" | ")}.`,
          },
          issued_needs_url: {
            status: 400,
            message: "An 'issued' record requires the issued form's document URL — the register records the artifact, it does not generate it.",
          },
        }
        const m = messages[result.error]
        return NextResponse.json(
          { ok: false, error: result.error, message: m.message },
          { status: m.status },
        )
      }
      return NextResponse.json({ ok: true, document: result.doc })
    }
    const documentId = String(body?.documentId || "").trim()
    if (!UUID_RE.test(documentId)) {
      return NextResponse.json(
        { ok: false, error: "missing_document", message: "update needs the document record id (uuid)." },
        { status: 400 },
      )
    }
    const result = await withPg((client) =>
      updateVetTaxDocument(client, tenantId, actorAuthUserId, req, documentId, {
        status: String(body?.status || "").trim(),
        documentUrl:
          typeof body?.documentUrl === "string" ? body.documentUrl : undefined,
      }),
    ).catch(() => null)
    if (!result) {
      return NextResponse.json(
        { ok: false, error: "db_unavailable" },
        { status: 503 },
      )
    }
    if (!result.ok) {
      if (result.error === "not_found") {
        return NextResponse.json(
          { ok: false, error: "document_not_found", message: "No tax document record matches that id." },
          { status: 404 },
        )
      }
      return NextResponse.json(
        {
          ok: false,
          error: result.error,
          message:
            result.error === "issued_needs_url"
              ? "An 'issued' record requires the issued form's document URL."
              : `status must be one of ${VET_TAX_DOC_STATUSES.join(" | ")}.`,
        },
        { status: 400 },
      )
    }
    return NextResponse.json({ ok: true, document: result.doc })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: "db_unavailable", message: err instanceof Error ? err.message : "db" },
      { status: 503 },
    )
  }
}
