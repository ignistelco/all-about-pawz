import "server-only"
import type { ConsultPacket } from "@/lib/telemedicine/packet-types"

// §19.6 — the consult record packet: one self-contained HTML document built
// ONLY from the customer's own real records (the consult row, its finalized
// SOAP note, its prescriptions, the pet's name). Used for both the download
// (an attachment the customer keeps) and the share-by-email body. Nothing
// is summarized by a model and nothing is invented: a section with no data
// says so, and SOAP appears only once the vet has finalized it.

export function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—"
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
}

export function feeLabel(cents: number, currency: string): string {
  return `${currency === "USD" ? "$" : ""}${(cents / 100).toFixed(2)}${
    currency === "USD" ? "" : ` ${esc(currency)}`
  }`
}

export function buildRecordPacketHtml(packet: ConsultPacket): string {
  const { consult, soap, prescriptions } = packet
  const vet = consult.vetName
    ? `Dr. ${esc(consult.vetName)}`
    : "Awaiting a vet match (open request)"
  const soapBlock = soap.finalizedAt
    ? `<h2>Vet's notes (SOAP)</h2>
       <p><strong>Subjective:</strong> ${esc(soap.subjective) || "—"}</p>
       <p><strong>Objective:</strong> ${esc(soap.objective) || "—"}</p>
       <p><strong>Assessment:</strong> ${esc(soap.assessment) || "—"}</p>
       <p><strong>Plan:</strong> ${esc(soap.plan) || "—"}</p>
       <p class="muted">Finalized ${esc(fmtDate(soap.finalizedAt))}</p>`
    : `<h2>Vet's notes (SOAP)</h2>
       <p class="muted">The vet's finalized notes aren't on this record yet.</p>`
  // §2.1 handoff: when this consult grew out of a Pawzsly tele-triage
  // session, the intake the owner shared there rides the record — this
  // packet is where the vet reads it. Triage hands off, it doesn't
  // diagnose: the symptoms are the owner's, the clinical call is the
  // vet's, and the packet says so.
  const intakeBlock = consult.triageIntake
    ? `<h2>Intake — from Pawzsly tele-triage</h2>
       <p>${esc(consult.triageIntake.symptomsText)}</p>
       ${
         consult.triageIntake.redFlags.length
           ? `<p><strong>Red flags noted:</strong> ${esc(consult.triageIntake.redFlags.join(", "))}</p>`
           : ""
       }
       ${
         consult.triageIntake.aiRecommendation
           ? `<p><strong>AI triage note:</strong> ${esc(consult.triageIntake.aiRecommendation)}</p>`
           : ""
       }
       <p class="muted">Collected by Pawzsly AI tele-triage and handed off at intake${
         consult.triageIntake.aiUrgency
           ? ` · AI urgency at intake: ${esc(consult.triageIntake.aiUrgency)}`
           : ""
       }. Pawzsly doesn't diagnose — the veterinarian makes the clinical call.</p>`
    : ""
  const rxBlock =
    prescriptions.length === 0
      ? `<h2>Prescriptions</h2><p class="muted">No prescriptions were written under this consult.</p>`
      : `<h2>Prescriptions</h2>` +
        prescriptions
          .map(
            (rx) => `<div class="rx">
              <p><strong>${esc(rx.medicationName)}${rx.strength ? ` ${esc(rx.strength)}` : ""}</strong>
              — Qty ${rx.quantity} · ${rx.daysSupply}-day supply · Refills allowed: ${rx.refillsAllowed}</p>
              <p>Directions: ${esc(rx.sigInstructions)}</p>
              <p class="muted">Status: ${esc(rx.status)}${
                rx.pharmacyPartner
                  ? ` · Pharmacy: ${esc(rx.pharmacyPartner)}`
                  : ""
              }${rx.trackingNumber ? ` · Tracking: ${esc(rx.trackingNumber)}` : ""}</p>
            </div>`,
          )
          .join("")
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>Telemedicine Consult Record — ${esc(consult.petName || "Pet")}</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; color: #1c1917; margin: 40px; line-height: 1.5; }
  h1 { font-size: 22px; margin-bottom: 2px; } h2 { font-size: 16px; margin-top: 28px; }
  .muted { color: #78716c; font-size: 13px; } .rx { border-top: 1px solid #e7e5e4; padding-top: 10px; margin-top: 10px; }
  table { border-collapse: collapse; } td { padding: 3px 14px 3px 0; vertical-align: top; }
  td.k { color: #78716c; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; }
</style></head><body>
<h1>Telemedicine Consult Record</h1>
<p class="muted">All About Pawz · 699 Waring Rd, Memphis, TN 38122 · 901-722-1114</p>
<table>
  <tr><td class="k">Pet</td><td>${esc(consult.petName || "—")}</td></tr>
  <tr><td class="k">Veterinarian</td><td>${vet}</td></tr>
  <tr><td class="k">Status</td><td>${esc(consult.status)}</td></tr>
  <tr><td class="k">Requested for</td><td>${esc(fmtDate(consult.scheduledAt))}</td></tr>
  <tr><td class="k">Filed</td><td>${esc(fmtDate(consult.createdAt))}</td></tr>
  <tr><td class="k">Pet's state</td><td>${esc(consult.patientState)}</td></tr>
  <tr><td class="k">Reason</td><td>${esc(consult.chiefComplaint) || "—"}</td></tr>
  <tr><td class="k">Consult fee on record</td><td>${esc(feeLabel(consult.grossConsultFeeCents, consult.currency))}</td></tr>
</table>
${intakeBlock}
${soapBlock}
${rxBlock}
<p class="muted" style="margin-top:32px">This record was generated from your All About Pawz account on ${esc(fmtDate(new Date().toISOString()))}. It contains only the consult data on file — contact the salon if anything looks incomplete.</p>
</body></html>`
}
