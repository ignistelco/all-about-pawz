import { NextRequest } from "next/server"
import {
  cabinetUnlock,
} from "@/lib/telemedicine/cabinet-routes"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(req: NextRequest) {
  return cabinetUnlock(req, "owner")
}
