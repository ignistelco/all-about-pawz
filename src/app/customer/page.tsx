import { redirect } from "next/navigation";

// /customer — the customer portal is route-based now. Send visitors to the
// dashboard; its layout handles the auth gate (unauthenticated →
// /access-customer). Mirrors src/app/admin/page.tsx — the bare root used to
// 404, which read as an instant dead end to anyone following an email,
// bookmark, or typed link.
export default function CustomerIndexPage() {
  redirect("/customer/dashboard");
}
