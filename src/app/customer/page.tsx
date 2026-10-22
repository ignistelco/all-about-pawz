import { redirect } from "next/navigation";

// Prerender scope (owner doctrine, 2026-10-22): authenticated interiors
// are never statically prerendered — the build generates the public
// site only. This root only bounces into the session-gated portal.
export const dynamic = "force-dynamic";

// /customer — the customer portal is route-based now. Send visitors to the
// dashboard; its layout handles the auth gate (unauthenticated →
// /access-customer). Mirrors src/app/admin/page.tsx — the bare root used to
// 404, which read as an instant dead end to anyone following an email,
// bookmark, or typed link.
export default function CustomerIndexPage() {
  redirect("/customer/dashboard");
}
