import { NextRequest } from "next/server"
import {
  cabinetView,
} from "@/lib/telemedicine/cabinet-routes"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ fileId: string }> },
) {
  const { fileId } = await params
  return cabinetView(req, "owner", fileId)
}
