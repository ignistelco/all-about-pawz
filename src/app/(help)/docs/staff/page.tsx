import { redirect } from "next/navigation";

// Step 15: staff operations are not public. The public Staff Operations
// center is retired; staff documentation lives behind the employee and
// admin portals.
export default function StaffHomeRedirect() {
  redirect("/employee");
}
