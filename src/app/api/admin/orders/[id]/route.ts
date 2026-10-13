import { NextRequest } from "next/server";
import { adminGet, adminUpdate, adminDelete } from "@/lib/admin-api";

const TABLE = "commerce_orders";
const SCHEMA = "public";

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  return adminGet(TABLE, params.id, { schema: SCHEMA, legacyKey: "order" });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const body = await req.json().catch(() => null);
  return adminUpdate(TABLE, params.id, body, { schema: SCHEMA, legacyKey: "order" });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  return adminDelete(TABLE, params.id, { schema: SCHEMA });
}
