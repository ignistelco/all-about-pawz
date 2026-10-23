import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"

// ============================================================================
// xAPI statement store (§6.16.12.10) — learning events recorded as
// Experience API statements in lms.xapi_statements (migration
// 20261064). Writers: the learning loop (lesson start/complete, quiz
// attempts) via recordXapiStatement — best-effort by design: a
// statement write never fails the learning action it describes. The
// learner reads their own statements back on the Media surface
// (sections payload), which is also where SCORM packages launch.
// ============================================================================

export async function recordXapiStatement(input: {
  userId: string
  verb: "experienced" | "completed" | "answered" | "progressed"
  objectType: "lesson" | "quiz" | "book" | "course"
  objectId: string
  objectName?: string
  result?: Record<string, unknown>
  context?: Record<string, unknown>
  tenantId?: string
}): Promise<void> {
  try {
    const statement = {
      actor: {
        objectType: "Agent",
        account: { homePage: "https://allaboutpawz.com", name: input.userId },
      },
      verb: {
        id: `http://adlnet.gov/expapi/verbs/${input.verb}`,
        display: { "en-US": input.verb },
      },
      object: {
        id: `https://allaboutpawz.com/learn/${input.objectType}/${input.objectId}`,
        objectType: "Activity",
        definition: { name: { "en-US": input.objectName || input.objectId } },
      },
      result: input.result ?? {},
      context: input.context ?? {},
      timestamp: new Date().toISOString(),
    }
    await pgQuery(
      `INSERT INTO lms.xapi_statements
         (tenant_id, actor_user_id, verb, object_type, object_id, result, context, statement)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb)`,
      [
        input.tenantId || TENANT_ID(),
        input.userId,
        input.verb,
        input.objectType,
        input.objectId,
        JSON.stringify(input.result ?? {}),
        JSON.stringify(input.context ?? {}),
        JSON.stringify(statement),
      ],
    )
  } catch (e) {
    console.error("[xapi] statement write failed (learning action unaffected)", e)
  }
}
