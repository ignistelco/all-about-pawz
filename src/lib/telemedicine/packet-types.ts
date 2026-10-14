import type {
  ConsultRecord,
  PrescriptionRecord,
} from "@/lib/telemedicine/customer"

// Shared shape for the §19.6 record packet (kept type-only so the packet
// builder never pulls the data layer into a client bundle).
export interface ConsultPacket {
  consult: ConsultRecord
  soap: {
    subjective: string | null
    objective: string | null
    assessment: string | null
    plan: string | null
    finalizedAt: string | null
  }
  prescriptions: PrescriptionRecord[]
}
