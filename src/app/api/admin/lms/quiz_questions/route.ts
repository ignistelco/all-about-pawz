import { NextRequest } from "next/server";
import { lmsTableList, lmsTableCreate } from "@/lib/lms/admin-tables";

// pg-native (lib/lms/admin-tables): the PostgREST-backed generic family
// cannot reach the lms schema — see admin-tables.ts for the record.
// The quiz <-> question link rows the learner reads join through.
export async function GET(req: NextRequest) {
  return lmsTableList(req, "quiz_questions");
}

export async function POST(req: NextRequest) {
  return lmsTableCreate(req, "quiz_questions");
}
