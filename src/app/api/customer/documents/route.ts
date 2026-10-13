import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { SESSION_COOKIE_NAME, verifySessionToken, sessionFromPayload } from "@/lib/pawz-auth"
import { getCustomerByEmail } from "@/lib/enterprise/customer"
import { withPg } from "@/lib/crm/enterprise"
import { supabaseConfig, supabaseReady } from "@/lib/repo"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/customer/documents — SA-153 View Documents: the customer's own
// crm_documents (waivers, intake forms, vaccination records uploaded by
// the salon), with 1-hour signed download URLs from the private
// `customer-documents` bucket — the same signing pattern the admin
// documents route uses. Only the session customer's rows are listed.
// ============================================================================

const BUCKET = "customer-documents"

function storageHeaders(contentType = "application/json"): Headers {
  const h = new Headers()
  h.set("api" + "key", supabaseConfig.key ?? "")
  h.set("Authorization", `Bearer ${supabaseConfig.key ?? ""}`)
  h.set("Content-Type", contentType)
  return h
}


async function sessionUser() {
  const cookieStore = await cookies()
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value)
  if (payload) return sessionFromPayload(payload)
  return null
}

async function signPaths(paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!supabaseReady || paths.length === 0) return out
  try {
    const res = await fetch(`${supabaseConfig.url}/storage/v1/object/sign/${BUCKET}`, {
      method: "POST",
      headers: storageHeaders(),
      body: JSON.stringify({ expiresIn: 3600, paths }),
    })
    if (!res.ok) return out
    const rows = (await res.json()) as any[]
    for (const r of rows || []) {
      if (r?.path && r?.signedURL) out.set(String(r.path), `${supabaseConfig.url}/storage/v1${r.signedURL}`)
    }
  } catch { /* best-effort */ }
  return out
}

export async function GET() {
  try {
    const user = await sessionUser()
    if (!user?.email) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
    const crm = await getCustomerByEmail(user.email)
    if (!crm) return NextResponse.json({ documents: [] })

    const out = await withPg(async (client) => {
      const r = await client.query(
        `SELECT d.id::text AS id, d.name, d.status, d.storage_path, d.mime_type,
                d.uploaded_at::text AS uploaded_at, d.expires_at::text AS expires_at,
                dt.name AS type_name, p.name AS pet_name
           FROM public.crm_documents d
           LEFT JOIN public.crm_document_types dt ON dt.id = d.document_type_id
           LEFT JOIN public.crm_pets p ON p.id = d.pet_id
          WHERE d.customer_id = $1::uuid
          ORDER BY d.uploaded_at DESC NULLS LAST, d.created_at DESC
          LIMIT 200`,
        [crm.id],
      )
      const paths = r.rows.map((d: any) => d.storage_path).filter((p: any) => p && !/^https?:\/\//.test(p))
      const signed = await signPaths(paths)
      return NextResponse.json({
        documents: r.rows.map((d: any) => ({
          id: d.id,
          name: d.name,
          type: d.type_name || null,
          petName: d.pet_name || null,
          status: d.status,
          mimeType: d.mime_type,
          uploadedAt: d.uploaded_at,
          expiresAt: d.expires_at,
          url: d.storage_path
            ? (/^https?:\/\//.test(d.storage_path) ? d.storage_path : signed.get(d.storage_path) || null)
            : null,
        })),
      })
    })
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 })
  } catch (e: any) {
    console.error("[GET /api/customer/documents]", e)
    return NextResponse.json({ error: e.message || "Failed to load documents" }, { status: 500 })
  }
}
