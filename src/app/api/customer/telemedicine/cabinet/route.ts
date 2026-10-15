import { NextRequest } from "next/server"
import {
  cabinetState,
} from "@/lib/telemedicine/cabinet-routes"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
  return cabinetState(req, "owner")
}
