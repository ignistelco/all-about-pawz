import { NextRequest, NextResponse } from "next/server";
import { adminGet, adminUpdate, adminDelete, resolveTenantId} from "@/lib/admin-api";
import { fetchCommitmentLensInput } from "@/lib/booking/lens-input";
import {
  loadCommitmentLensRows,
  projectCommitment,
} from "@/lib/booking/lenses";

const TABLE = "crm_appointments";
const SCHEMA = "public";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const res = await adminGet(TABLE, id, { tenantId: resolveTenantId(req),  schema: SCHEMA, legacyKey: "appointments" });
  // M2: the admin detail reads through the lenses — full projections for
  // the three admin audiences (operator / manager / platform) ride
  // alongside the untouched adminGet body. A projection failure never
  // breaks the detail read: the row still returns without lensViews.
  if (!res.ok) return res;
  try {
    const body = (await res.json()) as any;
    const input = await fetchCommitmentLensInput(id, resolveTenantId(req));
    if (!input) return NextResponse.json(body);
    const lensRows = await loadCommitmentLensRows();
    return NextResponse.json({
      ...body,
      lensViews: {
        operator: projectCommitment(input, "operator", lensRows),
        manager: projectCommitment(input, "manager", lensRows),
        platform: projectCommitment(input, "platform", lensRows),
      },
    });
  } catch {
    return res;
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  return adminUpdate(TABLE, id, body, { tenantId: resolveTenantId(req),  schema: SCHEMA, legacyKey: "appointments" });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return adminDelete(TABLE, id, { tenantId: resolveTenantId(req),  schema: SCHEMA });
}
