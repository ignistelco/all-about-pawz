import { NextResponse } from "next/server";
import { sessionForPortal } from "@/lib/portal-session-scope";

// ============================================================================
// GET /api/auth/employee/session — Employee-scoped session endpoint (the
// canonical path since the portal rename; /api/auth/groomer/session remains
// a working legacy alias). Returns the signed-in user ONLY when they belong
// to the employee portal (validatePortalAccess, server-side); otherwise
// { user: null }. Never cached — the answer is a function of the request
// cookie.
// ============================================================================

export async function GET() {
  const { user, error } = await sessionForPortal("groomer");
  const res = NextResponse.json({ user, error: user ? undefined : error || "not_signed_in" }, {
    status: user ? 200 : 401,
  });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}
