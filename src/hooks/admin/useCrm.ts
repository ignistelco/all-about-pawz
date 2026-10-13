// ============================================================================
// Admin CRM hooks — TanStack Query wrappers for /api/admin/crm/*.
// Types: @/lib/admin/crm
// Every hook exposes { data, isLoading, isError, error, refetch } via useQuery.
// Mutations invalidate the relevant list queries on success.
// ============================================================================

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  Customer,
  CustomerListResponse,
  CreateCustomerInput,
  Pet,
  PetListResponse,
  CreatePetInput,
  Appointment,
  AppointmentListResponse,
  CreateAppointmentInput,
  CrmMessage,
  MessageListResponse,
  SendMessageInput,
  CrmNote,
  NoteListResponse,
  CreateNoteInput,
} from "@/lib/admin/crm";

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${r.status})`);
  }
  return r.json() as Promise<T>;
}

// ---- Customers ----

export function useCustomers(limit = 200, search = "") {
  return useQuery({
    queryKey: ["admin", "crm", "customers", limit, search],
    queryFn: async (): Promise<CustomerListResponse> => {
      const qs = search
        ? `?search=${encodeURIComponent(search)}&limit=${limit}`
        : `?limit=${limit}`;
      try {
        return await api<CustomerListResponse>(`/api/admin/crm/customers${qs}`);
      } catch {
        return { customers: [], total: 0 };
      }
    },
    staleTime: 30_000,
  });
}

export function useCustomer(id: string | null) {
  return useQuery({
    queryKey: ["admin", "crm", "customer", id],
    queryFn: async (): Promise<Customer | null> => {
      if (!id) return null;
      try {
        const res = await api<{ customer: Customer }>(
          `/api/admin/crm/customers/${encodeURIComponent(id)}`,
        );
        return res.customer;
      } catch {
        return null;
      }
    },
    enabled: !!id,
    staleTime: 30_000,
  });
}

export function useCreateCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCustomerInput) =>
      api<{ customer: Customer }>("/api/admin/crm/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "crm", "customers"] });
    },
  });
}

// ---- Pets ----

export function usePets(customerId?: string, search = "", limit = 200) {
  return useQuery({
    queryKey: ["admin", "crm", "pets", customerId ?? "", search, limit],
    queryFn: async (): Promise<PetListResponse> => {
      const params = new URLSearchParams();
      if (customerId) params.set("customerId", customerId);
      if (search) params.set("search", search);
      params.set("limit", String(limit));
      try {
        return await api<PetListResponse>(`/api/admin/crm/pets?${params}`);
      } catch {
        return { pets: [], total: 0 };
      }
    },
    staleTime: 30_000,
  });
}

export function useCreatePet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreatePetInput) =>
      api<{ pet: Pet }>("/api/admin/crm/pets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "crm", "pets"] });
      qc.invalidateQueries({ queryKey: ["admin", "crm", "customers"] });
    },
  });
}

// ---- Appointments ----
// NOTE: /api/admin/crm/appointments is built by Agent B. Hooks target the
// agreed contract: GET -> { appointments, total }, POST -> { appointment }.

export function useAppointments(filters?: {
  status?: string;
  staffId?: string;
  from?: string;
  to?: string;
  limit?: number;
}) {
  const f = filters ?? {};
  return useQuery({
    queryKey: ["admin", "crm", "appointments", f],
    queryFn: async (): Promise<AppointmentListResponse> => {
      const params = new URLSearchParams();
      if (f.status) params.set("status", f.status);
      if (f.staffId) params.set("staffId", f.staffId);
      if (f.from) params.set("from", f.from);
      if (f.to) params.set("to", f.to);
      params.set("limit", String(f.limit ?? 200));
      try {
        return await api<AppointmentListResponse>(
          `/api/admin/crm/appointments?${params}`,
        );
      } catch {
        return { appointments: [], total: 0 };
      }
    },
    staleTime: 15_000,
  });
}

export function useCreateAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateAppointmentInput) =>
      api<{ appointment: Appointment }>("/api/admin/crm/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "crm", "appointments"] });
    },
  });
}

export function useUpdateAppointmentStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api<{ appointment: Appointment }>(
        `/api/admin/crm/appointments/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        },
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "crm", "appointments"] });
    },
  });
}

// ---- Messages ----

export function useMessages(customerId: string | null, limit = 100) {
  return useQuery({
    queryKey: ["admin", "crm", "messages", customerId, limit],
    queryFn: async (): Promise<MessageListResponse> => {
      if (!customerId) return { messages: [], total: 0 };
      try {
        return await api<MessageListResponse>(
          `/api/admin/crm/messages?customerId=${encodeURIComponent(customerId)}&limit=${limit}`,
        );
      } catch {
        return { messages: [], total: 0 };
      }
    },
    enabled: !!customerId,
    staleTime: 15_000,
  });
}

export function useSendMessage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SendMessageInput) =>
      api<{ message: CrmMessage }>("/api/admin/crm/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
    onSuccess: (_res, input) => {
      qc.invalidateQueries({
        queryKey: ["admin", "crm", "messages", input.customerId],
      });
    },
  });
}

// ---- Notes ----

export function useNotes(customerId: string | null, limit = 100) {
  return useQuery({
    queryKey: ["admin", "crm", "notes", customerId, limit],
    queryFn: async (): Promise<NoteListResponse> => {
      if (!customerId) return { notes: [], total: 0 };
      try {
        return await api<NoteListResponse>(
          `/api/admin/crm/notes?customerId=${encodeURIComponent(customerId)}&limit=${limit}`,
        );
      } catch {
        return { notes: [], total: 0 };
      }
    },
    enabled: !!customerId,
    staleTime: 30_000,
  });
}

export function useCreateNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateNoteInput) =>
      api<{ note: CrmNote }>("/api/admin/crm/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
    onSuccess: (_res, input) => {
      qc.invalidateQueries({
        queryKey: ["admin", "crm", "notes", input.customerId],
      });
    },
  });
}
