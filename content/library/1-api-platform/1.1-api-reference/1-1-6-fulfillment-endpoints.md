---
number: "1.1.6"
title: "Fulfillment Endpoints"
slug: "fulfillment-endpoints"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-6-fulfillment-endpoints.md"
---

# Fulfillment Endpoints

Fulfillment in this codebase is two parallel systems that rarely touch each other. One is the **supplier-orders desk**: every paid shop order fans out into per-supplier rows, and operators (or an API push for Kole) move those rows to shipment. The other is the **ERP fulfillment document model** (`erp_fulfillment_orders` → `erp_shipments` → `erp_tracking_events`) for warehouse-style pick, pack, and ship. An integrator must know which system a route belongs to before writing code. Fulfillment obligations for sellers are stated in the Fulfillment by Pawz Shop — Program Terms (§2.3.47) program terms and the Fulfillment Policy (§2.3.53); this document states the endpoint mechanics.

Access through the developer API is issued by the Company and is limited to manufacturer and supplier accounts, for importing, under the Developer Agreement (§2.7.1). The routes below state their own admin module permissions as implemented; nothing in this document grants broader access.

## The dropship pipeline: paid order → supplier rows

When the Stripe webhook confirms a shop payment, it calls `createSupplierOrders` (`src/lib/supplier-orders.ts`) with the commerce order id and the cart items from the session metadata. That function:

1. Resolves each line's supplier from `erp_products.metadata->>'supplier_id'` (joining through `commerce_catalog_items` → `erp_product_skus` → `erp_products`, with a lateral fallback to the first SKU's `standard_cost` for the cost snapshot). Lines with no supplier, or with `fulfillment_type === 'in_store'`, stay with the salon — they never enter the supplier pipeline.
2. Groups lines by supplier and inserts one row per supplier into `commerce_supplier_orders`: `tenant_id, order_id, supplier_id, items (jsonb — each line with productId, sku, name, quantity, unitPrice, cost), ship_to, customer_email`, default `status = 'to_order'`.
3. Is idempotent: `ON CONFLICT (order_id, supplier_id) DO NOTHING` — a webhook retry (Stripe redelivers events) never creates a duplicate supplier row.

Which supplier lane a line falls into is decided by `commerce_suppliers.method` (verified live): `manual` for PetDropshipper, Groomer Depot, Warren London, Earthbath, Best Friends by Sheri, Iconic Pet, Kitty Mansions, Big Barker — the operator places the order on the supplier's account site (`order_url` points there) and records the result; `api` for CJ Dropshipping and Kole Imports — intended for programmatic push.

The supplier-orders desk is `GET/POST /api/admin/supplier-orders` (`src/app/api/admin/supplier-orders/route.ts`), gated on the `purchasing` admin module. GET lists rows by `?status=` (one of `to_order | ordered | shipped | cancelled`) with per-status counts, joined to `commerce_suppliers` for the supplier's name, `order_url`, and `method` — the operator's work list. POST applies one of three actions to a row (id = the supplier-order uuid):

- `mark_ordered` — body `{ id, action: 'mark_ordered', supplier_order_ref }`. Requires the supplier's order reference (400 without it); stamps `status = 'ordered'`, `supplier_order_ref`, `placed_by` (the admin's email), `placed_at`. For manual suppliers this is the operator confirming the order was placed on the supplier's site. For Kole rows, the row should instead go through the push endpoint below.
- `mark_shipped` — body `{ id, action: 'mark_shipped', tracking_number, carrier? }`. Requires a tracking number (400 without it); stamps `status = 'shipped'`, `tracking_number`, `carrier`, `shipped_at`. Then the desk checks whether every supplier order on the parent commerce order is now `shipped` or `cancelled` — if so, it flips `commerce_orders.fulfillment_status` to `'shipped'` and copies the tracking number and carrier onto the order. Finally it emails the customer the `order_shipped` template (item names, carrier, tracking). A partial shipment leaves the parent order untouched until the last lane ships.
- `cancel` — `status = 'cancelled'`.

A failure mode to plan for: the desk has no line-level reconciliation. If the operator places an order on the supplier's site and closes the tab without clicking `mark_ordered`, the row sits in `to_order` indefinitely. The counts endpoint is the monitoring surface — `to_order` counts that only grow are the backlog signal.

## API push: Kole Imports — `POST /api/admin/suppliers/kole/push-order`

The one working automated supplier push in the repository (`src/app/api/admin/suppliers/kole/push-order/route.ts`, worker `pushKoleSupplierOrder` in `src/lib/suppliers/kole-sync.ts`). It is deliberately hard to misuse:

- 503 unless `KOLE_ACCOUNT_ID` / `KOLE_API_KEY` are configured (`koleConfigured()`); the row is never marked ordered without a real push.
- 400 on a bad `supplierOrderId`; 404 if the row is missing; 400 if the row's supplier is not Kole; **409** if the row's status is not `to_order` — the push refuses to run twice.
- It rebuilds the ship-to from the parent `commerce_orders.shipping_address` (parsed by `parseShipTo` in `src/lib/orders/lifecycle.ts`, which handles both JSON and the plain-string forms checkout stores) and **refuses to push** a guessed address when no ZIP parses.
- Quantity math: platform quantities are packs; Kole orders by piece. `pieces = packs × pack_qty` read from the catalog item's `metadata->>'pack_qty'`; a SKU with no pack_qty is sent as-is with a warning attached to the result.
- The payload goes to the Kole Orders API (`createKoleOrder` in `src/lib/suppliers/kole.ts`) with `po_number = <commerce order id>`. If Kole accepts but returns no order id, the row gets a `notes` entry recording the raw response and the call throws — no false `ordered` state; verify in the Kole portal before pushing again.
- On success the row is marked `ordered` with the returned reference, and the result (`{ ok: true, ...result }`) carries the per-line pieces warnings.

CJ Dropshipping is `method: 'api'` in `commerce_suppliers`, but no CJ order-submission code exists in this checkout of the repository — only `cj-import.ts`-style feed import and freight-quote endpoints. A CJ push would follow the Kole shape (guard on `to_order`, rebuild ship-to, record the reference), but until that code is written, CJ rows move through the desk manually.

## The ERP fulfillment documents: `erp_fulfillment_orders`

The live schema (`public.erp_fulfillment_orders`, verified against the schema description) is a warehouse document:

```
id, tenant_id, fulfillment_number (text, required),
order_id → erp_orders (uuid, required),
warehouse_id → erp_warehouses,
method: enum(ship, local_pickup, curbside, local_delivery, digital, third_party),
status: enum(pending, released, picking, picked, packing, packed, staged,
             ready, dispatched, shipped, delivered, picked_up, cancelled, closed),
priority (int), rush (bool),
released_at, packed_at, staged_at, dispatched_at, completed_at,
created_by, created_at, updated_at
```

`GET/POST /api/admin/orders/fulfillment` (`src/app/api/admin/orders/fulfillment/route.ts`) is generic CRUD over this table — searchable on `status` and `order_id`, tenant-scoped. The operational action is `advance_fulfillment_stage` on `POST /api/admin/orders/actions`: it walks `pending → picking → packing → packed → shipped → delivered`, stamping `stage` and the matching `<stage>_at` timestamp, and normalizes the legacy `UNFULFILLED` value to `pending` first. When no fulfillment row exists for the id, it advances `commerce_orders.fulfillment_status` instead of failing — that is the path most shop orders actually take, since the webhook never creates an `erp_fulfillment_orders` row.

Document numbers are minted with the RPC: `POST /rest/v1/rpc/erp_next_document_number` (see Payments Endpoints (§1.1.8) for the general pattern). Related tables: `erp_fulfillment_lines` (per-line detail), `erp_pick_tasks` / `erp_pick_task_lines` / `erp_pick_waves` (picking).

## Shipments and labels

`erp_shipments` and `erp_tracking_events` exist in the schema (shipment with `tracking_number`, `tracking_url`, `label_url`, `shipped_at`, `delivered_at`; append-only tracking events with `event_code`, `location_text`, `event_at`, `raw_payload`), but no code in this repository writes to them — warehouse shipments are not the path shop orders take.

The path shop orders do take is the Shippo label action (`shipping_label` / `print_postage_label` on `POST /api/admin/orders/actions`), built on `shippoBuyLabel` in `src/lib/shippo.ts`:

- Refuses with `400 no_shipping_address` when the order has no parseable ship-to (ZIP required, never guessed).
- Refuses with `409 order_already_labeled` when the order already carries a tracking number, unless the payload says `replace: true` — buying a second label would silently orphan the first one already paid for.
- `503 shippo_not_configured` when no Shippo key is present; `422 return_address_not_set` when the tenant has no return address.
- On success it stamps `commerce_orders.tracking_number`, `carrier`, and `metadata.label_purchased_at / label_provider / label_test_mode` (the update result is **checked** — an older version wrote to a column that did not exist, swallowed the failure, and lost paid-for labels), inserts a `commerce_shipping_labels` row (`carrier`, `tracking_number`, `label_uri`, `postage_amount`), and logs a `label_purchased` order event via `logOrderEvent`. If the label was bought but the order update fails, the response is a 500 carrying the tracking number with instructions not to buy another one.

## What is automated, and what is not

Automated today: paid order → inventory decrement (webhook) → per-supplier row fan-out (webhook, idempotent) → general ledger + receipt + CRM. Not automated: the supplier handoff for every manual-lane supplier (PetDropshipper included) — the desk row is the work item and a human clicks `mark_ordered`; tracking sync-back for manual lanes — the operator pastes the tracking number in `mark_shipped`; the Kole push still needs credentials configured and is invoked from the desk, not from a scheduled job. `supplier_fulfillments` (a push-payload log table) and `erp_order_fulfillment_queue` exist in the schema but had zero rows and no writers in this repository — do not integrate against them until they do something.

Related: Inventory Endpoints (§1.1.4), Orders Endpoints (§1.1.5), Returns Endpoints (§1.1.7), Webhook Event Schemas (§1.1.15), Idempotency Keys (§1.1.20).
