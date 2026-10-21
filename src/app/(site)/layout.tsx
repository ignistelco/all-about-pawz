import { DesignChrome } from "@/components/site/design-chrome"

// Fully static shell — the DESIGN chrome (aapawz-landing repo) with the
// real session/cart/search/AI wiring. No database in the render path of
// any public page. Pawzsly (AI) stays mounted once in the root layout so
// it persists across the public site and the customer portal.
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return <DesignChrome>{children}</DesignChrome>
}
