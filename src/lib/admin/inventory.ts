// ============================================================================
// Admin Inventory types — mirrors the /api/admin/inventory response shape.
// Source tables: erp_products, erp_product_skus, erp_inventory_balances, vendors.
// The API returns snake_case rows; these types match that shape exactly.
// ============================================================================

export type InventoryTab = "instore" | "dropship";

export interface InventoryCounts {
  instore: number;
  dropship: number;
}

export interface InstoreInventoryRow {
  product_id: string;
  sku_id: string;
  sku: string;
  name: string;
  brand: string | null;
  unit_price: number;
  on_hand: number;
  reserved: number;
  available: number;
  reorder_point: number | null;
  isLowStock: boolean;
}

export interface DropshipInventoryRow {
  product_id: string;
  sku: string;
  name: string;
  brand: string | null;
  unit_price: number;
  cost: number | null;
  supplier: string | null;
  type: string | null;
}

export interface InventoryListResponse {
  counts: InventoryCounts;
  rows: Array<InstoreInventoryRow | DropshipInventoryRow>;
}

export interface StockLevel {
  skuId: string;
  sku: string;
  productName: string;
  onHand: number;
  reserved: number;
  available: number;
  reorderPoint: number | null;
  needsReorder: boolean;
}

export interface Warehouse {
  id: string;
  name: string;
  code: string;
  address: string | null;
  isActive: boolean;
}

export interface StockAdjustmentInput {
  skuId: string;
  quantityChange: number;
  reason: string;
  warehouseId?: string | null;
}
