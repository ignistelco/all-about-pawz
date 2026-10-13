import { redirect } from "next/navigation";

// /employee — the employee portal is route-based. Send visitors to the
// dashboard; its layout handles the auth gate. (Mirrors src/app/admin/page.tsx;
// without this page the /groomer → /employee redirect lands on a 404.)
export default function EmployeeIndexPage() {
  redirect("/employee/dashboard");
}
