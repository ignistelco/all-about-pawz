// ============================================================================
// Admin Inventory hooks — TanStack Query wrappers for /api/admin/inventory.
// Types: @/lib/admin/inventory
// The API returns snake_case rows; InstoreInventoryRow/DropshipInventoryRow
// match that shape exactly.
// ============================================================================

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  InventoryTab,
  InventoryListResponse,
  InventoryCounts,
  InstoreInventoryRow,
  StockAdjustmentInput,
} from "@/lib/admin/inventory";

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${r.status})`);
  }
  return r.json() as Promise<T>;
}

const EMPTY: InventoryListResponse = {
  counts: { instore: 0, dropship: 0 } as InventoryCounts,
  rows: [],
};

export function useInventory(
  tab: InventoryTab = "instore",
  q = "",
  page = 0,
) {
  return useQuery({
    queryKey: ["admin", "inventory", tab, q, page],
    queryFn: async (): Promise<InventoryListResponse> => {
      const params = new URLSearchParams({
        tab,
        page: String(page),
      });
      if (q) params.set("q", q);
      try {
        const res = await api<InventoryListResponse>(
          `/api/admin/inventory?${params}`,
        );
        // Enrich instore rows with derived fields the table UI needs.
        if (tab === "instore") {
          res.rows = res.rows.map((row) => {
            const r = row as InstoreInventoryRow;
            const available = r.on_hand - r.reserved;
            return {
              ...r,
              available,
              isLowStock:
                r.reorder_point != null && available <= r.reorder_point,
            };
          });
        }
        return res;
      } catch {
        return EMPTY;
      }
    },
    staleTime: 30_000,
  });
}

export function useLowStockAlerts(limit = 50) {
  const { data, ...rest } = useInventory("instore", "", 0);
  const lowStock = (data?.rows ?? []).filter(
    (r) => (r as InstoreInventoryRow).isLowStock,
  ) as InstoreInventoryRow[];
  return { ...rest, lowStock: lowStock.slice(0, limit) };
}

// NOTE: /api/admin/inventory/adjust is built by Agent B. Contract:
// POST { skuId, quantityChange, reason } -> { ok: true }.

export function useAdjustStock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: StockAdjustmentInput) =>
      api<{ ok: boolean }>("/api/admin/inventory/adjust", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "inventory"] });
    },
  });
}
