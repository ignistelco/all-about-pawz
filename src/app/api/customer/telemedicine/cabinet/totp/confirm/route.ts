import { NextRequest } from "next/server"
import {
  cabinetTotpConfirm,
} from "@/lib/telemedicine/cabinet-routes"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(req: NextRequest) {
  return cabinetTotpConfirm(req, "owner")
}
