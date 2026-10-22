import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { EmployeeDoorPage } from "@/components/pawz/auth/EmployeeDoorPage";
import { sessionForPortal } from "@/lib/portal-session-scope";
import {
  SESSION_COOKIE_NAME,
  autoDestination,
  sessionFromPayload,
  verifySessionToken,
} from "@/lib/pawz-auth";

// Prerender scope (owner doctrine, 2026-10-22): authenticated interiors
// are never statically prerendered — the build generates the public
// site only. This door resolves the visitor's session on every hit.
export const dynamic = "force-dynamic";

export const metadata = { title: "Employee Portal — All About Pawz" };

// /employee — the single flat entry for the Employee Portal (the old
// access-* employee door is retired; next.config permanently redirects it
// here). Signed-out visitors get the employee sign-in door rendered in
// place; a visitor whose session passes the employee portal gate goes
// straight to the dashboard; a visitor signed in under another scope is
// sent to their own portal's destination (the same bounce the portal
// layout has always applied). A Google-callback bounce (?error=…) always
// renders the door so its error message is seen.
export default async function EmployeeIndexPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;

  if (typeof params.error !== "string") {
    const { user } = await sessionForPortal("groomer");
    if (user) redirect("/employee/dashboard");

    const cookieStore = await cookies();
    const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
    if (payload) {
      const destination = autoDestination(sessionFromPayload(payload));
      if (destination !== "/employee/dashboard") redirect(destination);
      // Employee-destined but the portal gate above found no valid user
      // (stale cookie) — fall through and render the door.
    }
  }

  return <EmployeeDoorPage params={params} />;
}
