// ============================================================================
// Admin Order Management hooks — TanStack Query wrappers for /api/admin/orders.
// Types: @/lib/admin/orders
// ============================================================================

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  AdminOrder,
  OrderListResponse,
  FulfillmentUpdateInput,
  OrderFilters,
} from "@/lib/admin/orders";

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${r.status})`);
  }
  return r.json() as Promise<T>;
}

export function useOrders(filters: OrderFilters = {}) {
  const { status = "", payment = "", search = "", limit = 200 } = filters;
  return useQuery({
    queryKey: ["admin", "orders", status, payment, search, limit],
    queryFn: async (): Promise<OrderListResponse> => {
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (payment) params.set("payment", payment);
      if (search) params.set("search", search);
      params.set("limit", String(limit));
      try {
        const res = await api<{ orders: AdminOrder[]; total?: number }>(
          `/api/admin/orders?${params}`,
        );
        return {
          orders: res.orders ?? [],
          total: res.total ?? res.orders?.length ?? 0,
        };
      } catch {
        return { orders: [], total: 0 };
      }
    },
    staleTime: 15_000,
  });
}

export function useOrder(id: string | null) {
  return useQuery({
    queryKey: ["admin", "orders", "detail", id],
    queryFn: async (): Promise<AdminOrder | null> => {
      if (!id) return null;
      try {
        const res = await api<{ order: AdminOrder }>(
          `/api/admin/orders/${encodeURIComponent(id)}`,
        );
        return res.order;
      } catch {
        return null;
      }
    },
    enabled: !!id,
    staleTime: 15_000,
  });
}

// NOTE: PATCH /api/admin/orders/[id] for fulfillment updates is built by
// Agent B. Contract: PATCH { fulfillmentStatus, trackingNumber?, carrier?, notes? }
// -> { order }.

export function useUpdateFulfillment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: FulfillmentUpdateInput) =>
      api<{ order: AdminOrder }>(
        `/api/admin/orders/${encodeURIComponent(input.orderId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fulfillmentStatus: input.fulfillmentStatus,
            trackingNumber: input.trackingNumber ?? null,
            carrier: input.carrier ?? null,
            notes: input.notes ?? null,
          }),
        },
      ),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["admin", "orders"] });
      if (res.order?.id) {
        qc.invalidateQueries({
          queryKey: ["admin", "orders", "detail", res.order.id],
        });
      }
    },
  });
}
