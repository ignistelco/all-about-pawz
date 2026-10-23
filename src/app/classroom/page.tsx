import { permanentRedirect } from "next/navigation";

// /classroom — the bare path. The classroom canvas lives at
// /learn/classroom (the customer portal's Learn door opens it there —
// owner's ruling 2026-10-22). This path used to 500; as a legacy alias
// it sends ONE permanent redirect (308) to the canvas, the canonical
// home — never a 307, never a chain.
export default function ClassroomBarePath() {
  permanentRedirect("/learn/classroom");
}
