import { NextRequest, NextResponse } from "next/server"
import { repo } from "@/lib/repo"
import { requireAdminApi } from "@/lib/admin/gate"

export async function POST(req: NextRequest) {
  const { email } = await req.json()
  if (!email || typeof email !== "string") {
    return NextResponse.json({ error: "Email required" }, { status: 400 })
  }
  const sub = await repo.addNewsletter(email)
  return NextResponse.json({ ok: true, id: sub.id }, { status: 201 })
}

// The subscriber list is people data — admin session required to read it.
// (POST below stays public: it is the footer subscribe form.)
export async function GET() {
  const gate = await requireAdminApi()
  if (gate) return gate
  return NextResponse.json(await repo.listNewsletter())
}
