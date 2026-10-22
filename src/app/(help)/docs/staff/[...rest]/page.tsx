import { permanentRedirect } from "next/navigation";
// Owner routing doctrine 2026-10-22: a true move forwards PERMANENTLY (308), never 307.

// Step 15: staff operations are not public. Every legacy public staff
// address forwards to the employee portal.
export default function StaffRestRedirect() {
  permanentRedirect("/employee");
}
