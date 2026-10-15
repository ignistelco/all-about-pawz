import { NextRequest } from "next/server"
import {
  cabinetDownload,
} from "@/lib/telemedicine/cabinet-routes"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ fileId: string }> },
) {
  const { fileId } = await params
  return cabinetDownload(req, "owner", fileId)
}
