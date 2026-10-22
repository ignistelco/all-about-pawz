"use client";

// ---------------------------------------------------------------------------
// All About Pawz — Microsoft Clarity (session recordings + heatmaps).
//
// Clarity RECORDS full visitor sessions, so it is loaded ONLY after the
// visitor grants the "Performance & Analytics" cookie category — recording
// without consent is a GDPR violation. The official Clarity snippet is
// injected once consent is granted, and Clarity's own consent signal
// (`clarity('consent')`) is raised immediately after so recordings are
// marked consented in the Clarity dashboard.
//
// Install: the project ID is hardcoded above (the snippet form). The
// component renders nothing until analytics consent is granted, then
// injects the official snippet exactly once.
// ---------------------------------------------------------------------------

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useAnalyticsConsent } from "@/components/analytics/use-analytics-consent";
import { isPortalPath } from "@/lib/portal-paths";

// Project ID installed inline (owner directive, Oct 22 2026) — Clarity is a
// header snippet, not an env product; the ID is public (it ships in the page
// source of every site running Clarity). The env-var indirection silently
// no-op'd in production for the life of the site; do not reintroduce it.
const CLARITY_ID = "yjiq7rfw69";

declare global {
  interface Window {
    clarity?: (...args: unknown[]) => void;
  }
}

export function Clarity() {
  const granted = useAnalyticsConsent();
  const pathname = usePathname();

  useEffect(() => {
    if (!granted || !CLARITY_ID || window.clarity) return;
    // Session recordings are for the public site only — never start on a
    // portal view (admin / groomer / customer tools hold private data).
    if (isPortalPath(pathname)) return;
    try {
      // Microsoft's official install snippet, inlined:
      // https://learn.microsoft.com/en-us/clarity/clarity-setup
      (function (c: Window, l: Document, a: string, r: string, i: string) {
        const existing = c[a] as unknown as { q?: unknown[] } | undefined;
        if (existing && typeof existing === "object") {
          existing.q = existing.q || [];
        } else {
          (c as unknown as Record<string, unknown>)[a] = { q: [] };
        }
        const t = l.createElement(r) as HTMLScriptElement;
        t.async = true;
        t.src = "https://www.clarity.ms/tag/" + i;
        const y = l.getElementsByTagName(r)[0];
        y.parentNode?.insertBefore(t, y);
      })(window, document, "clarity", "script", CLARITY_ID);
      // Clarity's documented consent signal — recordings are consented.
      (window as unknown as { clarity?: (...a: unknown[]) => void }).clarity?.("consent");
    } catch {
      /* never fatal */
    }
  }, [granted, pathname]);

  return null;
}
