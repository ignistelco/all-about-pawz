// ============================================================================
// Admin Accounting hooks — TanStack Query wrappers for
// /api/admin/{invoices,payments,finance}.
// Types: @/lib/admin/accounting
// ============================================================================

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  Invoice,
  InvoiceListResponse,
  CreateInvoiceFromBookingInput,
  CreateInvoiceStandaloneInput,
  Payment,
  PaymentListResponse,
  FailedPaymentListResponse,
  JournalEntry,
  JournalEntryListResponse,
  Account,
  AccountListResponse,
} from "@/lib/admin/accounting";

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${r.status})`);
  }
  return r.json() as Promise<T>;
}

// ---- Invoices ----

export function useInvoices() {
  return useQuery({
    queryKey: ["admin", "accounting", "invoices"],
    queryFn: async (): Promise<InvoiceListResponse> => {
      try {
        return await api<InvoiceListResponse>("/api/admin/invoices");
      } catch {
        return { invoices: [] };
      }
    },
    staleTime: 30_000,
  });
}

export function useCreateInvoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      input: CreateInvoiceFromBookingInput | CreateInvoiceStandaloneInput,
    ) =>
      api<{ invoice: Invoice }>("/api/admin/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "accounting", "invoices"] });
    },
  });
}

export function useMarkInvoicePaid() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<{ invoice: Invoice }>(
        `/api/admin/invoices/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "mark_paid" }),
        },
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "accounting", "invoices"] });
    },
  });
}

// ---- Payments ----

export function usePayments(limit = 200) {
  return useQuery({
    queryKey: ["admin", "accounting", "payments", limit],
    queryFn: async (): Promise<PaymentListResponse> => {
      try {
        return await api<PaymentListResponse>(
          `/api/admin/payments?limit=${limit}`,
        );
      } catch {
        return { payments: [], total: 0 };
      }
    },
    staleTime: 30_000,
  });
}

export function useFailedPayments(limit = 100) {
  return useQuery({
    queryKey: ["admin", "accounting", "failed-payments", limit],
    queryFn: async (): Promise<FailedPaymentListResponse> => {
      try {
        return await api<FailedPaymentListResponse>(
          `/api/admin/payments/failed?limit=${limit}`,
        );
      } catch {
        return { failed_payments: [], total: 0 };
      }
    },
    staleTime: 30_000,
  });
}

// ---- Journal entries / chart of accounts ----
// NOTE: /api/admin/finance/* is built by Agent B. Hooks target the agreed
// contract: GET journal-entries -> { entries, total },
// GET chart-of-accounts -> { accounts }.

export function useJournalEntries(limit = 200) {
  return useQuery({
    queryKey: ["admin", "accounting", "journal-entries", limit],
    queryFn: async (): Promise<JournalEntryListResponse> => {
      try {
        return await api<JournalEntryListResponse>(
          `/api/admin/finance/journal-entries?limit=${limit}`,
        );
      } catch {
        return { entries: [], total: 0 };
      }
    },
    staleTime: 30_000,
  });
}

export function useChartOfAccounts() {
  return useQuery({
    queryKey: ["admin", "accounting", "chart-of-accounts"],
    queryFn: async (): Promise<AccountListResponse> => {
      try {
        return await api<AccountListResponse>(
          "/api/admin/finance/chart-of-accounts",
        );
      } catch {
        return { accounts: [] };
      }
    },
    staleTime: 60_000,
  });
}
