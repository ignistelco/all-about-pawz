import type { Metadata } from "next"
import { SITE_URL } from "@/lib/site-url"
import { SupportFindHelp } from "@/components/site/islands/support-find-help"
import "@/app/support.css"

// ---------------------------------------------------------------------------
// /support — Support & Find Help (Step 17 exact conversion of the owner
// mockup support-find-help.html, 2026-10-20). The (site) layout wraps
// this page in the ONE global chrome (DesignChrome: design header + teal
// newsletter band + global footer); the page renders only the mockup's
// body content via the SupportFindHelp island — same structure, classes,
// CSS (src/app/support.css), and copy. The mockup's own header/footer
// are not ported.
// ---------------------------------------------------------------------------

export const metadata: Metadata = {
  title: "Support & Find Help | All About Pawz",
  description:
    "Find answers, manage your account, open a support case, or get connected with the right All About Pawz team.",
  alternates: { canonical: `${SITE_URL}/support` },
}

export default function SupportPage() {
  return <SupportFindHelp />
}
