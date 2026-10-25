// POST /api/ai/token/verify — M6: present a scoped actor token and the
// scope it is presented for; the router answers whether the token
// authorizes that scope. Replay outside the minted scope (different
// actor, different grant, expired, purpose/capability/object mismatch,
// or a grant that has since been revoked) is refused with a reason.
// The token itself is never accepted as identity — the caller asserts
// the scope it claims, and verification checks the token against it.

import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { verifyActorToken } from "@/lib/ai/actor-token";

export const dynamic = "force-dynamic";

function str(v: unknown): string | null {
  const s = String(v ?? "").trim();
  return s ? s : null;
}

export async function POST(req: Request) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ valid: false, code: "token_invalid", reason: "Request body is not valid JSON." }, { status: 400 });
  }
  const token = str(body?.token);
  if (!token) {
    return NextResponse.json({ valid: false, code: "token_invalid", reason: "No actor token was presented." }, { status: 400 });
  }
  const expectation: {
    authUserId?: string | null;
    grantId?: string | null;
    purpose?: string;
    capability?: string;
    objectType?: string;
    objectId?: string | null;
  } = {};
  if (body?.actorId !== undefined) expectation.authUserId = str(body.actorId);
  if (body?.grantId !== undefined) expectation.grantId = str(body.grantId);
  if (body?.purpose !== undefined) expectation.purpose = str(body.purpose) ?? undefined;
  if (body?.capability !== undefined) expectation.capability = str(body.capability) ?? undefined;
  if (body?.objectType !== undefined) expectation.objectType = str(body.objectType) ?? undefined;
  if (body?.objectId !== undefined) expectation.objectId = str(body.objectId);

  const verdict = verifyActorToken(token, expectation);
  if (!verdict.ok) {
    return NextResponse.json({ valid: false, code: verdict.code, reason: verdict.reason });
  }
  // A token naming a grant that has since been revoked no longer
  // authorizes anything, even inside its expiry window.
  let grantChecked = false;
  let grantActive: boolean | null = null;
  const { sub, grant } = verdict.payload;
  if (sub && grant) {
    try {
      const rows = await pgQueryStrict<{ id: string }>(
        `SELECT id FROM public.identity_grants WHERE id = $1::uuid AND user_id = $2::uuid AND status = 'active'`,
        [grant, sub],
      );
      grantChecked = true;
      grantActive = rows.length > 0;
    } catch {
      grantChecked = false;
    }
    if (grantChecked && !grantActive) {
      return NextResponse.json({ valid: false, code: "grant_not_active", reason: "The token's grant is no longer active." });
    }
  }
  return NextResponse.json({
    valid: true,
    actorId: verdict.payload.sub,
    grantId: verdict.payload.grant,
    lens: verdict.payload.lens,
    purpose: verdict.payload.purpose,
    capabilities: verdict.payload.capabilities,
    objectType: verdict.payload.objectType,
    objectId: verdict.payload.objectId,
    expiresAt: verdict.payload.exp,
    grantChecked,
  });
}
