import type { Metadata } from "next";
import { SITE_URL } from "@/lib/site-url";
import PetInsuranceLanding from "./pet-insurance-landing";
import "./pet-insurance.css";

export const metadata: Metadata = {
  title: "Pet Insurance | All About Pawz",
  description:
    "Pet insurance can help make eligible veterinary expenses easier to manage. Explore the benefits, understand the tradeoffs, and compare coverage before you need it.",
  alternates: { canonical: `${SITE_URL}/pet-insurance` },
};

export default function PetInsurancePage() {
  return <PetInsuranceLanding />;
}
