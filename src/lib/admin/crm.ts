// ============================================================================
// Admin CRM types — mirrors the /api/admin/crm/* response shapes (camelCase).
// Source tables: crm_customers, crm_pets, crm_customer_pets, crm_appointments,
//   crm_messages, crm_notes, crm_tags.
// ============================================================================

export type LifecycleStage =
  | "new_lead"
  | "new_customer"
  | "active"
  | "vip"
  | "returning"
  | "lapsed"
  | "at_risk"
  | "lost";

export type LifecycleStatus = "healthy" | "needs_attention" | "at_risk";

export interface CustomerPet {
  id: string;
  name: string;
  species: string | null;
  breed: string | null;
  sex: string | null;
  isPrimary: boolean;
}

export interface Customer {
  id: string;
  firstName: string | null;
  lastName: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  lifecycleStage: string;
  lifecycleStatus: string;
  customerType: string;
  customerSince: string | null;
  lastActivityAt: string | null;
  lastVisitAt: string | null;
  nextAppointmentAt: string | null;
  lifetimeValue: number;
  outstandingBalance: number;
  isActive: boolean;
  petCount: number;
  pets: CustomerPet[];
  tags: string[];
  createdAt: string | null;
}

export interface CreateCustomerInput {
  email: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  lifecycleStage?: LifecycleStage;
  customerType?: string;
}

export interface Pet {
  id: string;
  name: string;
  species: string;
  breed: string | null;
  sex: string | null;
  color: string | null;
  weight: number | null;
  weightUnit: string;
  dateOfBirth: string | null;
  approximateAgeYears: number | null;
  medicalAlert: boolean;
  nervous: boolean;
  aggressive: boolean;
  firstVisit: boolean;
  senior: boolean;
  puppy: boolean;
  handlingNotes: string | null;
  behavioralNotes: string | null;
  medicalNotes: string | null;
  serviceNotes: string | null;
  primaryCustomerId: string | null;
  sourcePetId: string | null;
  status: string;
  createdAt: string | null;
}

export interface CreatePetInput {
  name: string;
  species?: string;
  breed?: string | null;
  sex?: string | null;
  color?: string | null;
  weight?: number | null;
  dateOfBirth?: string | null;
  primaryCustomerId?: string | null;
  handlingNotes?: string | null;
  medicalNotes?: string | null;
}

export type AppointmentStatus =
  | "scheduled"
  | "confirmed"
  | "checked_in"
  | "in_service"
  | "completed"
  | "cancelled"
  | "no_show"
  | "on_hold";

export interface Appointment {
  id: string;
  customerId: string | null;
  customerName: string | null;
  petId: string | null;
  petName: string | null;
  serviceId: string | null;
  serviceName: string | null;
  staffId: string | null;
  staffName: string | null;
  startAt: string | null;
  endAt: string | null;
  status: string;
  notes: string | null;
  price: number | null;
  createdAt: string | null;
}

export interface CreateAppointmentInput {
  customerId: string;
  petId?: string | null;
  serviceId?: string | null;
  staffId?: string | null;
  startAt: string;
  endAt?: string | null;
  notes?: string | null;
}

export type MessageChannel = "sms" | "email" | "push" | "other";
export type MessageDirection = "inbound" | "outbound";

export interface CrmMessage {
  id: string;
  channel: string;
  direction: string;
  status: string;
  subject: string | null;
  body: string;
  createdAt: string | null;
}

export interface SendMessageInput {
  customerId: string;
  channel: MessageChannel;
  subject?: string | null;
  body: string;
}

export interface CrmNote {
  id: string;
  customerId: string;
  petId: string | null;
  noteType: string;
  body: string;
  isPinned: boolean;
  createdAt: string | null;
}

export interface CreateNoteInput {
  customerId: string;
  petId?: string | null;
  noteType?: string;
  body: string;
  isPinned?: boolean;
}

// ---- List response envelopes (match the API JSON shapes) ----

export interface CustomerListResponse {
  customers: Customer[];
  total: number;
}

export interface PetListResponse {
  pets: Pet[];
  total: number;
}

export interface AppointmentListResponse {
  appointments: Appointment[];
  total: number;
}

export interface MessageListResponse {
  messages: CrmMessage[];
  total: number;
}

export interface NoteListResponse {
  notes: CrmNote[];
  total: number;
}
