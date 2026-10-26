// ---------------------------------------------------------------------------
// dropship-pipe/suppliers/petdropshipper.ts — Pet Drop Shipper
// (INTERNAL ONLY name; commerce_suppliers id
// 3ca6dd5a-3291-4c95-916f-acff25b77b2e, https://petdropshipper.com).
//
// PetDropshipper has no usable order API, so placement runs through
// API Anything taught operations on their own site (see
// ../TEACHING.md for the exact flows to teach). These are the
// supplier's push functions in the desk's established shape — until
// the site is taught, both throw ApiAnythingNotTaughtError and place
// NOTHING. There is no fallback and no fake success.
// ---------------------------------------------------------------------------

import { pipeSupplierDef, PETDROPSHIPPER_SUPPLIER_ID, type MappedOrderPayload } from "../core"
import {
  pushTaughtSupplierOrder,
  syncTaughtSupplierOrderTracking,
  type TaughtPushResult,
  type TaughtTrackingResult,
} from "./taught-push"

const DEF = pipeSupplierDef(PETDROPSHIPPER_SUPPLIER_ID)!

export async function pushPetdropshipperSupplierOrder(
  supplierOrderId: string,
  tenantId: string,
  placedBy: string,
  payload: MappedOrderPayload,
): Promise<TaughtPushResult> {
  return pushTaughtSupplierOrder(DEF, supplierOrderId, tenantId, placedBy, payload)
}

export async function syncPetdropshipperSupplierOrderTracking(
  supplierOrderId: string,
  tenantId: string,
): Promise<TaughtTrackingResult> {
  return syncTaughtSupplierOrderTracking(DEF, supplierOrderId, tenantId)
}
