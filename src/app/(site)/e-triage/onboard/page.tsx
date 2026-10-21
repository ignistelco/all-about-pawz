import type { Metadata } from "next"
import "./etriage-onboard.css"
import { ETriageOnboard } from "./etriage-onboard"

// ---------------------------------------------------------------------------
// /e-triage/onboard — direct conversion of the owner's e-triage.html mockup
// (2026-10-20). The stepper component ports the mockup's screens and flow
// 1:1 and wires its disposition step to the real triage pipeline
// (POST /api/pawzly/chat, context "triage" → clinical.triage_sessions).
// Chrome comes from DesignChrome via the (site) layout.
// ---------------------------------------------------------------------------

export const metadata: Metadata = {
  title: "e-Triage — All About Pawz",
}

export default function ETriageOnboardPage() {
  return <ETriageOnboard />
}
