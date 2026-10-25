// POST /api/ai/intent — M6: the AI intent router (DOCX §7.7 / §5.3).
//
// Validates the intent envelope BEFORE any execution: every AI call
// declares actor (with lens + active grant), capability, object and
// purpose. Invalid envelopes are refused with a denial reason — no
// execution, no silent fallback to an unscoped path.
//
// Envelope shapes accepted (both normalize to the same intent):
//   DOCX §5.3: { intent: { purpose, principal: { account_id, grant_id,
//     lens }, agent: { id, version, grant_id }, object: { type, id },
//     capability, args, autonomy, budget } }
//   Flat: { purpose, capability, object: { type, id }, lens, grantId,
//     tool, agentId, agentVersion, fromState, toState }
//
// The SESSION is the actor — asserted principal fields are checked
// against it, never trusted: an account_id or grant_id that does not
// match the session is itself a denial (actor_mismatch /
// grant_mismatch). Guests (no session) act under the guest lens.
//
// GET returns the live registries (purposes + tools) so the router's
// authority can be inspected without guessing at rows.

import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { resolveCapabilityActor } from "@/lib/capabilities/guards";
import {
  actorFromCapabilityActor,
  guestActor,
  validateAndMint,
  writeIntentEvent,
  lensForActor,
  type IntentInput,
  type RouterActor,
} from "@/lib/ai/intent-router";

export const dynamic = "force-dynamic";

const KNOWN_AGENTS = new Set(["pawzsly"]);

function str(v: unknown): string | null {
  const s = String(v ?? "").trim();
  return s ? s : null;
}

/** Normalize either envelope shape into an IntentInput, or report the
 *  missing fields (invalid_envelope, named — not a silent default). */
function parseEnvelope(body: any): { input: IntentInput } | { missing: string[] } {
  const docx = body?.intent && typeof body.intent === "object" ? body.intent : null;
  const src = docx ?? body ?? {};
  const principal = docx?.principal && typeof docx.principal === "object" ? docx.principal : {};
  const agent = docx?.agent && typeof docx.agent === "object" ? docx.agent : {};
  const object = docx?.object && typeof docx.object === "object" ? docx.object : body?.object;
  const purpose = str(src.purpose);
  const capability = str(src.capability);
  const objectType = str(object?.type) ?? str(body?.objectType);
  const objectId = str(object?.id) ?? str(body?.objectId);
  const lens = str(principal.lens) ?? str(body?.lens);
  const toolName = str(body?.tool) ?? str(body?.toolName) ?? str(src.tool);
  const missing: string[] = [];
  if (!purpose) missing.push("purpose");
  if (!capability) missing.push("capability");
  if (!objectType) missing.push("object");
  if (missing.length) return { missing };
  return {
    input: {
      purpose: purpose as string,
      capability: capability as string,
      objectType: objectType as string,
      objectId: objectId,
      lens,
      toolName,
      agentId: str(agent.id) ?? str(body?.agentId) ?? "pawzsly",
      agentVersion: str(agent.version) ?? str(body?.agentVersion) ?? null,
      fromState: str(body?.fromState) ?? null,
      toState: str(src.args?.to_state) ?? str(body?.toState) ?? null,
    },
  };
}

export async function POST(req: Request) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ allowed: false, denial: { code: "invalid_envelope", reason: "Request body is not valid JSON." } }, { status: 400 });
  }
  const parsed = parseEnvelope(body);
  if ("missing" in parsed) {
    return NextResponse.json(
      {
        allowed: false,
        denial: {
          code: "invalid_envelope",
          reason: `The intent envelope is missing ${parsed.missing.join(", ")} — an AI call must declare actor, capability, object and purpose before it executes.`,
        },
      },
      { status: 403 },
    );
  }
  const input = parsed.input;

  // The session is the actor; asserted identity is verified, never taken.
  const capabilityActor = await resolveCapabilityActor().catch(() => null);
  const actor: RouterActor = capabilityActor ? actorFromCapabilityActor(capabilityActor) : guestActor();

  const docx = body?.intent && typeof body.intent === "object" ? body.intent : null;
  const principal = docx?.principal && typeof docx.principal === "object" ? docx.principal : {};
  const agent = docx?.agent && typeof docx.agent === "object" ? docx.agent : {};
  const assertedAccount = str(principal.account_id) ?? str(body?.accountId);
  const assertedGrant = str(principal.grant_id) ?? str(agent.grant_id) ?? str(body?.grantId);
  const assertedAgent = str(agent.id) ?? str(body?.agentId);
  const denyWithEvent = async (code: string, reason: string) => {
    // Denied rows carry the actor's own lens; a claimed lens that did
    // not match goes in metadata, never in actor_lens.
    const ev = await writeIntentEvent({ actor, lens: lensForActor(actor), input, result: "denied", denial: { code, reason }, metadata: input.lens ? { claimed_lens: input.lens } : {} });
    return NextResponse.json({ allowed: false, denial: { code, reason }, eventId: ev.id }, { status: 403 });
  };
  if (assertedAccount && assertedAccount !== actor.authUserId) {
    return denyWithEvent("actor_mismatch", "The envelope's principal account does not match the session actor — asserted identity is never trusted over the session.");
  }
  if (assertedGrant !== null && assertedGrant !== actor.grantId) {
    return denyWithEvent("grant_mismatch", "The envelope's grant does not match the session's active grant — intents run under the active grant or not at all.");
  }
  if (assertedAgent && !KNOWN_AGENTS.has(assertedAgent)) {
    return denyWithEvent("agent_not_registered", `Agent "${assertedAgent}" is not a registered AI actor.`);
  }

  const result = await validateAndMint(input, actor);
  if (!result.allowed) {
    return NextResponse.json(
      { allowed: false, denial: result.denial, eventId: result.eventId, auditDegraded: result.auditDegraded || undefined },
      { status: 403 },
    );
  }
  return NextResponse.json({
    allowed: true,
    token: result.token,
    expiresInSeconds: result.expiresInSeconds,
    lens: result.lens,
    grantId: actor.grantId,
    eventId: result.eventId,
    auditDegraded: result.auditDegraded || undefined,
  });
}

export async function GET() {
  try {
    const purposes = await pgQueryStrict(
      `SELECT purpose_code, display_name, allowed_capabilities, allowed_objects, audit_posture FROM public.ai_purposes ORDER BY purpose_code`,
    );
    const tools = await pgQueryStrict(
      `SELECT tool_name, display_name, capability_code, object_codes, purpose_codes, lens_mode, enabled FROM public.platform_tools ORDER BY tool_name`,
    );
    return NextResponse.json({ purposes, tools });
  } catch {
    return NextResponse.json({ error: "registry_unavailable" }, { status: 503 });
  }
}
