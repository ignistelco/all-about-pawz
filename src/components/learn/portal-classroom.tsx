"use client";

import { useEffect, useState } from "react";
import Classroom from "@/components/classroom";

// ============================================================================
// PortalClassroom — the owner's classroom canvas (src/components/classroom)
// mounted INSIDE the customer portal at /customer/learn.
//
// The canvas is the shared component, per the design-replication rule: the
// portal keeps its own chrome (the (portals)/customer layout's sidebar +
// header render around this mount) and its own home (/customer/learn is the
// portal's Learning Center home), while the canvas itself — its tools,
// its dock, its data family (/api/identity, /api/courses, /api/school,
// /api/day, /api/workspace, /api/classroom over the real lms schema) — is
// the same component that mounts at /learn/classroom. Before this mount,
// the portal's Learn home was a separate panel page and the only way to
// the canvas was a button that navigated OUT of the portal; the canvas
// now lives here.
//
// Deep links: other surfaces (employee Training & Resources, §6.5) link
// to /customer/learn?course=<lms uuid>. The preselect contract is the
// canvas's own (the same one OpenInClassroom performs): resolve the uuid
// to the canvas's numeric course id through /api/identity + /api/courses
// and persist it in localStorage `classroom-<id>-course` BEFORE the
// canvas mounts, because the canvas reads that key during its own init.
// If the course cannot be resolved (not enrolled / not published), the
// canvas still mounts: it presents the published catalog itself.
// ============================================================================

export function PortalClassroom({ courseUuid }: { courseUuid?: string }) {
  const [ready, setReady] = useState(!courseUuid);

  useEffect(() => {
    if (!courseUuid) return;
    let cancelled = false;
    (async () => {
      try {
        const ir = await fetch("/api/identity", { cache: "no-store" }).then((r) => r.json());
        if (ir?.id) {
          const cr = await fetch("/api/courses", { cache: "no-store" }).then((r) => r.json());
          const course = (cr.courses || []).find((c: any) => c.uuid === courseUuid);
          if (course) {
            localStorage.setItem(`classroom-${ir.id}-course`, String(course.id));
          }
        }
      } catch {
        // Preselect is a convenience; the canvas mounts regardless and
        // presents the learner's courses / the catalog itself.
      }
      if (!cancelled) setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [courseUuid]);

  if (!ready) {
    return (
      <div className="portal-classroom-frame">
        <p style={{ padding: "24px", fontSize: "13px", color: "#73818a" }}>
          Opening your classroom…
        </p>
      </div>
    );
  }

  return (
    <div className="portal-classroom-frame">
      <Classroom />
    </div>
  );
}
