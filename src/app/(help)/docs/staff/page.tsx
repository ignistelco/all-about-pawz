import { permanentRedirect } from "next/navigation";
// Owner routing doctrine 2026-10-22: a true move forwards PERMANENTLY (308), never 307.

// Step 15: staff operations are not public. The public Staff Operations
// center is retired; staff documentation lives behind the employee and
// admin portals.
export default function StaffHomeRedirect() {
  permanentRedirect("/employee");
}
