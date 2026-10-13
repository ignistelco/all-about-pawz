import { NextRequest } from "next/server";
import { adminGet, adminUpdate, adminDelete, resolveTenantId} from "@/lib/admin-api";

const TABLE = "commerce_orders";
const SCHEMA = "public";

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  return adminGet(TABLE, params.id, { tenantId: resolveTenantId(req),  schema: SCHEMA, legacyKey: "order" });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const body = await req.json().catch(() => null);
  return adminUpdate(TABLE, params.id, body, { tenantId: resolveTenantId(req),  schema: SCHEMA, legacyKey: "order" });
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  return adminDelete(TABLE, params.id, { tenantId: resolveTenantId(req),  schema: SCHEMA });
}
