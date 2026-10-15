import { NextRequest } from "next/server"
import {
  cabinetLock,
} from "@/lib/telemedicine/cabinet-routes"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(req: NextRequest) {
  return cabinetLock(req, "owner")
}
