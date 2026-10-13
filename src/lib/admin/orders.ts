// ============================================================================
// Admin Order Management types — mirrors the /api/admin/orders response shape.
// Source tables: commerce_orders, commerce_order_items, crm_customers.
// ============================================================================

export type OrderStatus =
  | "pending"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "refunded";

export type PaymentStatus = "paid" | "unpaid" | "partial" | "refunded";

export interface OrderItem {
  id: string;
  productName: string;
  sku: string | null;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  imageUrl: string | null;
}

export interface ShippingAddress {
  name: string | null;
  street1: string | null;
  street2: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  country: string | null;
}

export interface AdminOrder {
  id: string;
  email: string | null;
  customerId: string | null;
  customerFirstName: string | null;
  customerLastName: string | null;
  status: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  fulfillmentMethod: string | null;
  subtotal: number;
  totalAmount: number;
  deliveryMethod: string | null;
  shippingAddress: ShippingAddress | string | null;
  trackingNumber: string | null;
  carrier: string | null;
  trackingStatus: string | null;
  notes: string | null;
  couponId: string | null;
  stripeCheckoutId: string | null;
  stripePaymentIntentId: string | null;
  itemCount: number;
  items: OrderItem[];
  createdAt: string | null;
  updatedAt: string | null;
}

export interface OrderListResponse {
  orders: AdminOrder[];
  total: number;
}

export interface FulfillmentUpdateInput {
  orderId: string;
  fulfillmentStatus: OrderStatus;
  trackingNumber?: string | null;
  carrier?: string | null;
  notes?: string | null;
}

export interface OrderFilters {
  status?: string;
  payment?: string;
  search?: string;
  limit?: number;
}
