import { NextRequest } from "next/server";
import { adminGet, adminUpdate, adminDelete } from "@/lib/admin-api";

const TABLE = "crm_appointments";
const SCHEMA = "public";

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  return adminGet(TABLE, params.id, { schema: SCHEMA, legacyKey: "appointments" });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const body = await req.json().catch(() => null);
  return adminUpdate(TABLE, params.id, body, { schema: SCHEMA, legacyKey: "appointments" });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  return adminDelete(TABLE, params.id, { schema: SCHEMA });
}
