import { NextRequest } from "next/server";
import { lmsTableList, lmsTableCreate } from "@/lib/lms/admin-tables";

// pg-native (lib/lms/admin-tables): the PostgREST-backed generic family
// cannot reach the lms schema — see admin-tables.ts for the record.
// Quick-check question writer for the authoring tool: the learner reads
// (learning-loop loadQuestions) consume lms.question_bank rows joined
// through lms.quiz_questions; until now no admin route could write one.
export async function GET(req: NextRequest) {
  return lmsTableList(req, "question_bank");
}

export async function POST(req: NextRequest) {
  return lmsTableCreate(req, "question_bank");
}
