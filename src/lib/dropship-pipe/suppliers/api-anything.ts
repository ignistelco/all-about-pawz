// ---------------------------------------------------------------------------
// dropship-pipe/suppliers/api-anything.ts — the API Anything adapter:
// the transport for suppliers with no usable order API
// (PetDropshipper, PETKIT). Their sites are TAUGHT once (a human
// browser session with the supplier account — see TEACHING.md) into
// saved operations, and this adapter calls those operations exactly
// like an API:
//
//   api-anything call <site> <operation> [--json <args>] [--allow-writes]
//
// Operation contract (what TEACHING.md teaches):
//   • create-order  (WRITE — always called with --allow-writes)
//       args: { payload: MappedOrderPayload }  (core.ts schema)
//       data: { supplierOrderId: string, status?: string }
//   • order-status  (read)
//       args: { ref: <supplier order id> }
//       data: { status: string, trackingNumber?: string,
//               carrier?: string }
//
// HONESTY RULES: a site that has not been taught, a session that has
// expired, or the CLI being absent all surface as typed errors the
// pipe records on the attempt — this adapter NEVER fabricates a
// supplier response. Nothing here is faked: until the two sites are
// taught, every call for them fails with ApiAnythingNotTaughtError
// naming the missing step.
// ---------------------------------------------------------------------------

import { execFile } from "node:child_process"
import type { MappedOrderPayload } from "../core"

export const CREATE_ORDER_OP = "create-order"
export const ORDER_STATUS_OP = "order-status"

export class ApiAnythingError extends Error {
  readonly resultClass: string | null
  constructor(message: string, resultClass?: string | null) {
    super(message)
    this.name = "ApiAnythingError"
    this.resultClass = resultClass ?? null
  }
}

/** The CLI is not on this host, or the site has never been taught —
 *  a SETUP gap, not a supplier rejection. The pipe records it as a
 *  failed attempt (nothing was sent), never as a placed order. */
export class ApiAnythingNotTaughtError extends ApiAnythingError {
  constructor(message: string) {
    super(message, "not_taught")
    this.name = "ApiAnythingNotTaughtError"
  }
}

interface CallResult {
  ok: boolean
  class: string
  data?: unknown
  tier?: number
  reason?: string
  next?: string
}

function cliBin(): string {
  return process.env.API_ANYTHING_BIN?.trim() || "api-anything"
}

/**
 * Call one taught operation. Resolves with the operation's `data` on
 * ok; throws ApiAnythingError (or the NotTaught subclass) otherwise.
 * Writes REQUIRE opts.allowWrites — mirrored from API Anything's own
 * rule (its AGENTS.md: "Require allowWrites at every entry point").
 */
export async function callTaughtOperation(
  site: string,
  operation: string,
  args: Record<string, unknown>,
  opts: { allowWrites?: boolean; timeoutMs?: number } = {},
): Promise<unknown> {
  const argv = ["call", site, operation, "--json", JSON.stringify(args)]
  if (opts.allowWrites) argv.push("--allow-writes")
  const stdout = await new Promise<string>((resolve, reject) => {
    execFile(
      cliBin(),
      argv,
      {
        timeout: opts.timeoutMs ?? 90_000,
        maxBuffer: 8 * 1024 * 1024,
        env: {
          ...process.env,
          // This VM's egress runs through a proxy plain Node fetch
          // ignores unless told; harmless where no proxy is set.
          NODE_USE_ENV_PROXY: process.env.NODE_USE_ENV_PROXY || "1",
        },
      },
      (err, out, stderr) => {
        if (err && !out) {
          const code = (err as NodeJS.ErrnoException).code
          if (code === "ENOENT") {
            reject(
              new ApiAnythingNotTaughtError(
                `api-anything CLI not found on this host ('${cliBin()}') — taught-operation suppliers can only run where the CLI + taught specs + supplier session live (see dropship-pipe README)`,
              ),
            )
            return
          }
          reject(new ApiAnythingError(`api-anything call failed: ${stderr?.trim() || err.message}`))
          return
        }
        resolve(out || "")
      },
    )
  })
  let result: CallResult
  try {
    result = JSON.parse(stdout) as CallResult
  } catch {
    throw new ApiAnythingError(`api-anything returned non-JSON output for ${site}/${operation}: ${stdout.slice(0, 200)}`)
  }
  if (!result.ok) {
    const reason = result.reason || result.next || `class=${result.class}`
    if (result.class === "input" && /unknown|no such|not found/i.test(reason)) {
      throw new ApiAnythingNotTaughtError(
        `site '${site}' has no taught operation '${operation}' (${reason}) — teach it per dropship-pipe/TEACHING.md`,
      )
    }
    throw new ApiAnythingError(`api-anything ${site}/${operation} → ${result.class}: ${reason}`, result.class)
  }
  return result.data
}

// ---------------------------------------------------------------------------
// The two operations, typed against the TEACHING.md contract.
// ---------------------------------------------------------------------------

export interface TaughtOrderPlaced {
  supplierOrderRef: string
  status?: string
}

export async function placeTaughtOrder(site: string, payload: MappedOrderPayload): Promise<TaughtOrderPlaced> {
  const data = (await callTaughtOperation(site, CREATE_ORDER_OP, { payload }, { allowWrites: true })) as
    | Record<string, unknown>
    | null
  const ref = data?.supplierOrderId != null ? String(data.supplierOrderId) : ""
  if (!ref) {
    throw new ApiAnythingError(
      `taught create-order on '${site}' answered ok but returned no supplierOrderId — the order is NOT marked placed; verify on the supplier site before retrying`,
    )
  }
  return { supplierOrderRef: ref, ...(data?.status ? { status: String(data.status) } : {}) }
}

export interface TaughtOrderStatus {
  found: boolean
  status?: string
  supplierOrderRef?: string
  trackingNumber?: string
  carrier?: string
}

function shapeStatus(data: Record<string, unknown> | null): TaughtOrderStatus {
  if (!data || data.found === false || data.status === "not_found") return { found: false }
  return {
    found: true,
    ...(data.status ? { status: String(data.status) } : {}),
    ...(data.supplierOrderId != null ? { supplierOrderRef: String(data.supplierOrderId) } : {}),
    ...(data.trackingNumber ? { trackingNumber: String(data.trackingNumber) } : {}),
    ...(data.carrier ? { carrier: String(data.carrier) } : {}),
  }
}

export async function lookupTaughtOrderStatus(site: string, supplierOrderRef: string): Promise<TaughtOrderStatus> {
  const data = (await callTaughtOperation(site, ORDER_STATUS_OP, { ref: supplierOrderRef })) as
    | Record<string, unknown>
    | null
  return shapeStatus(data)
}

/** Reconcile door: resolve one of OUR orders (by the orderRef the
 *  create flow recorded on it) to the supplier's state — the lookup
 *  an unknown-outcome placement is settled by, so it never has to be
 *  re-fired to find out whether it landed. */
export async function lookupTaughtOrderByOrderRef(site: string, orderRef: string): Promise<TaughtOrderStatus> {
  const data = (await callTaughtOperation(site, ORDER_STATUS_OP, { orderRef })) as
    | Record<string, unknown>
    | null
  return shapeStatus(data)
}
