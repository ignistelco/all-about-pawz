import type { NextRequest } from "next/server";

export type Visitor = {
  id: string;
  name: string;
  email: string | null;
  token: string;
};

// Demo learner identity for the unified classroom build.
// The original app derived identity from PromptQL visitor-token headers at a
// trusted proxy. This standalone build uses a fixed demo learner so the
// classroom runs anywhere, while keeping the same getVisitor() contract so the
// rest of the server code is unchanged.
const DEMO_VISITOR: Omit<Visitor, "token"> = {
  id: "demo-avery",
  name: "Avery Johnson",
  email: "avery.johnson@classroom.demo",
};

export function getVisitor(_request: NextRequest): Visitor {
  // The visitor token is credential material (defect census, Class C):
  // it is read from the environment only — the demo-token literal that
  // lived here shipped in source. A missing variable throws a named
  // error at the point of use, never a silent fallback.
  const token = process.env.VISITOR_API_TOKEN
  if (!token) {
    throw new Error(
      "VISITOR_TOKEN_NOT_CONFIGURED: VISITOR_API_TOKEN is not set",
    )
  }
  return { ...DEMO_VISITOR, token };
}
