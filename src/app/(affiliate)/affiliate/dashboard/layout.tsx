import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DesignChrome } from "@/components/site/design-chrome";
import { getCurrentUser } from "@/lib/auth/server";

export const metadata: Metadata = {
  title: "Affiliate Portal · All About Pawz",
  description: "Your All About Pawz affiliate dashboard: links, earnings, payouts.",
};

export const dynamic = "force-dynamic";

/**
 * Affiliate dashboard gate — signed-out visitors go to the affiliate
 * sign-in, which returns them here. Application/approval state is data,
 * rendered by the dashboard itself from the affiliate profile.
 */
export default async function AffiliateDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/affiliate/signin?next=/affiliate/dashboard");
  }
  return (
    <DesignChrome>
      <link rel="stylesheet" href="/fonts/fonts.css" />
      {children}
    </DesignChrome>
  );
}
