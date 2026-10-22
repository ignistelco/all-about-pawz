import { redirect } from "next/navigation";

// /classroom — the bare path. The classroom canvas lives at
// /learn/classroom (the customer portal's Learn door opens it there —
// owner's ruling 2026-10-22). This path used to 500; send it to the canvas.
export default function ClassroomBarePath() {
  redirect("/learn/classroom");
}
