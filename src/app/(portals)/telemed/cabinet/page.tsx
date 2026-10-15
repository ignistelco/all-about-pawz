import CabinetGate from "@/components/telemedicine/CabinetGate";

// ============================================================================
// /telemed/cabinet — the veterinarian's door into the FILE CABINET
// (Sunny, 2026-10-14: the consult documents live in OUR storage, behind
// a separate privilege + a 4-digit PIN + an authenticator on high-risk
// acts — portal access is not file access). The gate itself is enforced
// by /api/telemed/cabinet/**; this page renders its states honestly.
// ============================================================================

export default function TelemedCabinetPage() {
  return (
    <div className="mx-auto w-full max-w-3xl p-4 md:p-6">
      <CabinetGate apiBase="/api/telemed/cabinet" />
    </div>
  )
}
