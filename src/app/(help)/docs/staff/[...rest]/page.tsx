import { redirect } from "next/navigation";

// Step 15: staff operations are not public. Every legacy public staff
// address forwards to the employee portal.
export default function StaffRestRedirect() {
  redirect("/employee");
}
