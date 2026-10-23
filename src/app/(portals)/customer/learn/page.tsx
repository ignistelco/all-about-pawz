import { PortalClassroom } from "@/components/learn/portal-classroom";
import "../../../learn/classroom.css";
import "@/components/learn/portal-classroom.css";

// ============================================================================
// Customer Portal — Learning Center (§6.16): THE CLASSROOM CANVAS, mounted
// inside the portal.
//
// The owner's ruling (2026-10-22, restated 2026-10-23): the customer
// portal's Learn entry opens the actual classroom canvas — the same
// component that mounts at /learn/classroom (src/components/classroom.tsx)
// — on the same account, inside the portal's own chrome. The portal keeps
// its home and its view (the (portals)/customer layout's sidebar + header
// render around this page; the §6.16 section doors stay routed at
// /customer/learn/<section> over /api/customer/learn/sections); the canvas
// is the shared component, per the design-replication rule, reading the
// signed-in learner's real enrollments, progress, notes and books through
// its own lms-backed API family.
//
// What this replaced: a portal-only panel composition that never mounted
// the canvas — reaching the canvas took an "Open in classroom" button
// that navigated OUT of the portal to /learn/classroom. The canvas is
// the Learning Center now; there is no second learning home in the portal.
//
// Deep links (?course=<lms uuid>, used by the employee Training face)
// keep their contract through PortalClassroom's preselect.
// ============================================================================

export default async function CustomerLearnPage({
  searchParams,
}: {
  searchParams: Promise<{ course?: string }>;
}) {
  const { course } = await searchParams;
  return <PortalClassroom courseUuid={course} />;
}
