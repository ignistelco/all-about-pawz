// ---------------------------------------------------------------------------
// dropship-pipe/suppliers/petkit.ts — PETKIT (INTERNAL ONLY name;
// commerce_suppliers id 'petkit', https://petkit.com).
//
// PETKIT has no usable order API for this account, so placement runs
// through API Anything taught operations on their own site (see
// ../TEACHING.md for the exact flows to teach). These are the
// supplier's push functions in the desk's established shape — until
// the site is taught, both throw ApiAnythingNotTaughtError and place
// NOTHING. There is no fallback and no fake success.
// ---------------------------------------------------------------------------

import { pipeSupplierDef, PETKIT_SUPPLIER_ID, type MappedOrderPayload } from "../core"
import {
  pushTaughtSupplierOrder,
  syncTaughtSupplierOrderTracking,
  type TaughtPushResult,
  type TaughtTrackingResult,
} from "./taught-push"

const DEF = pipeSupplierDef(PETKIT_SUPPLIER_ID)!

export async function pushPetkitSupplierOrder(
  supplierOrderId: string,
  tenantId: string,
  placedBy: string,
  payload: MappedOrderPayload,
): Promise<TaughtPushResult> {
  return pushTaughtSupplierOrder(DEF, supplierOrderId, tenantId, placedBy, payload)
}

export async function syncPetkitSupplierOrderTracking(
  supplierOrderId: string,
  tenantId: string,
): Promise<TaughtTrackingResult> {
  return syncTaughtSupplierOrderTracking(DEF, supplierOrderId, tenantId)
}
