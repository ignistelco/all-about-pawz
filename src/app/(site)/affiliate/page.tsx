import type { Metadata } from "next";
import { SITE_URL } from "@/lib/site-url";
import AffiliateLanding from "./affiliate-landing";
import "./affiliate.css";

export const metadata: Metadata = {
  title: "Creators & Affiliates | All About Pawz",
  description:
    "Join the All About Pawz creator and affiliate community. Share pet products your audience loves, track clicks and commissions, and get paid for your impact.",
  alternates: { canonical: `${SITE_URL}/affiliate` },
};

export default function AffiliatePage() {
  return <AffiliateLanding />;
}
