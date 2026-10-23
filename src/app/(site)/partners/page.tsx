import type { Metadata } from "next";
import { SITE_URL } from "@/lib/site-url";
import PartnerHubLanding from "./partner-hub-landing";
import "./partner-hub.css";

export const metadata: Metadata = {
  title: "Partner with All About Pawz",
  description:
    "Veterinarians, grooming salons and Leashed software partners, pharmacies, sellers and brands — every way to partner with All About Pawz starts here. Every application lands with our partnerships team as a tracked lead.",
  alternates: { canonical: `${SITE_URL}/partners` },
};

export default function PartnersHubPage() {
  return <PartnerHubLanding />;
}
