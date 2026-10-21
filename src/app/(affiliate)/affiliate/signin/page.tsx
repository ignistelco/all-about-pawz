"use client";

import { Suspense } from "react";
import SignInForm from "@/components/auth/SignInForm";
import { DesignChrome } from "@/components/site/design-chrome";

/**
 * Affiliate portal sign-in / sign-up (mounted at /affiliate/signin).
 * Lands approved affiliates in their dashboard; the dashboard itself
 * shows the application state for anyone whose application is pending.
 */
export default function AffiliateSignInPage() {
  return (
    <DesignChrome>
      <Suspense fallback={null}>
        <SignInForm
          redirectTo="/affiliate/dashboard"
          callbackPath="/affiliate/auth/callback"
        />
      </Suspense>
    </DesignChrome>
  );
}
