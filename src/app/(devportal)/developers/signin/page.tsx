"use client";

import { Suspense } from "react";
import SignInForm from "@/components/auth/SignInForm";
import { DesignChrome } from "@/components/site/design-chrome";

/**
 * Developer portal sign-in / sign-up page (mounted at /developers/signin).
 *
 * Portal-specific wiring:
 *   - redirectTo: /developers/dashboard
 *   - callbackPath: /developers/auth/callback (Supabase OAuth return URL)
 *
 * Auth flow is identical to the other portals — see
 * src/components/auth/SignInForm.tsx for the full flow doc.
 */
export default function DeveloperSignInPage() {
  return (
    <DesignChrome>
      <Suspense fallback={null}>
        <SignInForm
          redirectTo="/developers/dashboard"
          callbackPath="/developers/auth/callback"
        />
      </Suspense>
    </DesignChrome>
  );
}
