import CabinetGate from "@/components/telemedicine/CabinetGate";

// ============================================================================
// /customer/health/telemedicine/cabinet — the pet owner's door into the
// FILE CABINET: the documents of their own telemedicine visits, behind
// the cabinet's own gate (separate privilege + 4-digit PIN +
// authenticator on high-risk acts — Sunny, 2026-10-14). Enforced by
// /api/customer/telemedicine/cabinet/**; an owner sees only files of
// consults that are theirs (the party predicate is in SQL).
// ============================================================================

export default function CustomerTelemedCabinetPage() {
  return (
    <div className="mx-auto w-full max-w-3xl p-4 md:p-6">
      <CabinetGate apiBase="/api/customer/telemedicine/cabinet" />
    </div>
  )
}
