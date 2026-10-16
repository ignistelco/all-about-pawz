"use client";

import { useState } from "react";
import { GraduationCap } from "lucide-react";

// ============================================================================
// OpenInClassroom — the ONE door into the mounted classroom canvas
// (/learn/classroom). Given a course's lms uuid, it resolves the
// canvas's numeric course id through the real API family
// (/api/identity + /api/courses), preselects that course the way the
// canvas itself persists it (localStorage `classroom-${id}-course`),
// and navigates. Used by the customer Learn enrolled-course view, the
// Learn catalog enroll action, and the employee Training & Resources
// launch rows — every audience enters through the same door.
// ============================================================================

export function OpenInClassroom({
  courseUuid,
  label = "Open in classroom",
  className,
}: {
  courseUuid: string;
  label?: string;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function open() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const ir = await fetch("/api/identity", { cache: "no-store" }).then((r) => r.json());
      if (!ir?.id) {
        // Not signed in (or session not recognized): the canvas itself
        // renders its sign-in state.
        window.location.href = "/learn/classroom";
        return;
      }
      const cr = await fetch("/api/courses", { cache: "no-store" }).then((r) => r.json());
      const course = (cr.courses || []).find((c: any) => c.uuid === courseUuid);
      if (!course) {
        setError("This course isn't on your enrolled list yet.");
        setBusy(false);
        return;
      }
      localStorage.setItem(`classroom-${ir.id}-course`, String(course.id));
      window.location.href = "/learn/classroom";
    } catch {
      setError("Couldn't open the classroom — try again.");
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={open}
        disabled={busy}
        className={
          className ||
          "inline-flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-[0.08em] text-primary transition-colors hover:text-foreground disabled:opacity-50"
        }
      >
        <GraduationCap className="size-3.5" />
        {busy ? "Opening…" : label}
      </button>
      {error && <span className="text-[11px] font-medium text-destructive">{error}</span>}
    </span>
  );
}
