# Dropship Pipe — the Supplier Orders desk, automated

When a customer pays for a house-shop order, the Stripe webhook already
splits it into `commerce_supplier_orders` rows — one per dropship
supplier, status `to_order` (`createSupplierOrders` in
`src/lib/supplier-orders.ts`, provenance = `erp_products.metadata`
`supplier_id` / `fulfillment_type`). Staff have always worked those
rows by hand at the Supplier Orders desk: check the lines and the
address, then fire the supplier's push (`pushCjSupplierOrder`,
`pushKoleSupplierOrder`, …), which is deliberately human-confirmed.

**This pipe is that desk, automated — built on the same spine, not a
parallel system.** It claims `to_order` rows for the suppliers it
manages, runs the AI mapping step (the checking/shaping work a human
did), and fires the *same* push functions with `placed_by =
'dropship-pipe'`. Everything the desk did stays true: refused
addresses never push, a line with no supplier variant id refuses the
whole order, and a row is marked `ordered` only with a real supplier
order id back.

## Suppliers

| Supplier (internal only) | supplier_id | Transport | Push fired |
|---|---|---|---|
| CJ Dropshipping | `cj-dropshipping` | CJ API 2.0 (`src/lib/suppliers/cj.ts`) | existing `pushCjSupplierOrder` |
| Pet Drop Shipper | `3ca6dd5a-3291-4c95-916f-acff25b77b2e` | API Anything taught ops | `pushPetdropshipperSupplierOrder` (new, same shape) |
| PETKIT | `petkit` | API Anything taught ops | `pushPetkitSupplierOrder` (new, same shape) |

Kole Imports and the manual suppliers are **not** pipe-managed; their
rows stay on the desk untouched. Seller-fulfilled orders never enter
this pipe — supplier-order rows only exist for house dropship lines.

## The pass (`pipe.ts`, cron `*/15`)

1. **Claim** — `FOR UPDATE SKIP LOCKED` over eligible `to_order`
   rows; each is backed by its attempt-ledger row
   (`dropship_pipe_attempts`, attempt key `dropship-place:<supplier
   order id>`). Place-bound claims flip to `placing` before anything
   fires.
2. **Pre-flight** (pure, `core.ts`) — supplier managed, still
   `to_order`, lines sane, ship-to parses with a real US ZIP. Fail =
   `blocked`, with the reasons on the attempt.
3. **AI mapping** (`ai-map.ts`) — through the platform's one AI
   transport (`src/lib/ai/gateway.ts`, free-model rotation as-is).
   For taught-operation suppliers the model maps each line to the
   supplier's own sku/options; ship-to is assembled in code from the
   parsed address, never model-written. CJ's payload is fully
   determined by catalog facts (`cj_vid`), so its mapping is a
   deterministic assembly. Either way the payload must pass
   `core.validateMappedPayload` (schema + every line covered once,
   quantities matching) or the attempt fails — a malformed mapping
   never guesses into a live order. Validated line mappings are
   cached per (supplier, product) in `dropship_pipe_mappings`;
   fully-cached orders skip the model.
4. **Live switch** — placement fires only when
   `app_settings dropship_pipe.<supplier>_live` holds the jsonb
   string `'true'` (`cj`, `petdropshipper`, `petkit`). Otherwise the
   attempt records `dry_run` **with the would-be payload** and the
   row stays `to_order`.
5. **Place + classify** — the push's outcome lands on the ledger:
   `placed` (supplier ref recorded), `failed` (provably never sent:
   config, validation, pre-send refusal — retryable after the wait),
   or `unknown_outcome` (may have landed). Unknowns are **reconciled
   from the supplier's own status** on later passes (CJ: order-list
   lookup by our order number `AAP-<order id>`; taught suppliers:
   `order-status` by our orderRef) and **never re-fired**.
6. **Tracking** — pipe-placed `ordered` rows without tracking get
   the supplier's existing tracking sync (`syncCjSupplierOrderTracking`
   / the taught equivalents), which owns the desk's shipped effects
   (row → shipped, parent order flip, customer email).

Trigger surface: `GET /api/cron/dropship-pipe` (CRON_SECRET-gated),
scheduled every 15 minutes in `vercel.json`. **Cron-only for v1** —
no invocation from the order-finalized path; the 15-minute claim is
the trigger, which keeps the webhook worker exactly as it is.

Pre-cutover: the runner probes for `dropship_pipe_attempts`
(migration record `20261201_dropship_pipe.sql`, repo-only until the
coordinator applies it live) and no-ops without it.

## API Anything — install record

For suppliers without a usable order API, order placement runs
through [API Anything](https://github.com/goodnight000/api-anything):
a site is taught once from a real browser session; after that its
operations are callable over CLI/MCP/TS like an API.

- Durable clone: `~/workspace/api-anything` (2026-10-25).
- Install (its `INSTALL.md`): `npm ci --no-audit --no-fund`,
  `npm pack`, `npm install -g <tarball>` → `api-anything` on PATH
  (`/usr/bin/api-anything`, v0.1.0). The global install lives outside
  the workspace; if the VM is replaced, re-run those three commands
  from the durable clone.
- Verified from this VM:
  `api-anything call hacker-news search query=test` →
  `{"ok":true,"class":"ok","tier":1,"data":[…]}` — requires
  `NODE_USE_ENV_PROXY=1` so Node's fetch honors the egress proxy
  (the adapter sets it on every spawn; harmless elsewhere).
- Call shape the adapter (`suppliers/api-anything.ts`) uses:
  `api-anything call <site> <operation> --json <args-object>
  [--allow-writes]` → stdout JSON `{ok, class, data, tier, ms,
  next?}`. Writes always carry `--allow-writes` (API Anything's own
  rule). Sessions/specs live in `~/.api-anything`
  (`API_ANYTHING_HOME` overrides; the binary is overridable via
  `API_ANYTHING_BIN`).
- **Deployment constraint, stated plainly:** taught-operation
  suppliers can only run where the CLI, the taught specs, and the
  supplier session live (the host that ran the teaching session).
  The Vercel cron host has none of those, so until the pipe runs on
  such a host, PetDropshipper/PETKIT passes dry-run or fail with
  `ApiAnythingNotTaughtError` recorded — never a fake success. CJ
  (real API) runs anywhere.

## Arming each supplier live

1. Apply migration `20261201` live (coordinator) — arms the ledger.
2. CJ: `CJ_API_KEY` + `CJ_LOGISTIC_NAME` in env (the desk's existing
   config), then set `app_settings dropship_pipe.cj_live = 'true'`
   (jsonb string).
3. PetDropshipper / PETKIT: complete TEACHING.md on a host with the
   CLI (teach `create-order` + `order-status`, import the supplier
   session), run the pipe from that host, then set
   `dropship_pipe.petdropshipper_live` / `dropship_pipe.petkit_live`
   to `'true'`.
