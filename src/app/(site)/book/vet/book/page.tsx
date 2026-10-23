import type { Metadata } from "next"
import { SITE_URL } from "@/lib/site-url"
import { VetBookStepper } from "./vet-book-stepper"
import "./vetbook.css"

// Direct conversion of book-veterinary-care.html (owner mockup,
// 2026-10-20) at the public vet booking face: the mockup's markup,
// classes and CSS (vetbook.css, scoped .cv-vetbook) and its intake
// stepper logic (vet-book-stepper.tsx) carried over as-is. Mockup
// header/footer are replaced by the repo DesignChrome.
export const metadata: Metadata = {
  title: "Book Veterinary Care — All About Pawz",
  description: "Describe what's going on and a licensed partner veterinarian will follow up. Tele-vet consults from All About Pawz.",
  alternates: { canonical: `${SITE_URL}/book/vet` },
}

export default function BookVetPage() {
  return (
    <div className="cv-vetbook">
      {/* The mockup's sans stack names Inter first; it loads from the
          SELF-HOSTED stylesheet (defect census Class F: no Google Fonts
          fetch at build or render time), weights 400-700 — covering the
          400/700 the mockup CSS uses. */}
      <link rel="stylesheet" href="/fonts/fonts.css" />
      <VetBookStepper />
    </div>
  )
}
