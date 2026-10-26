# TEACHING.md — the API Anything sessions still owed

PetDropshipper and PETKIT have no usable order API, so the pipe
places their orders through **taught operations**: a human drives
each supplier's real website once, in a browser, signed in with the
platform's supplier account, while API Anything learns the site's
own requests. After teaching, the pipe calls those operations like
an API. **Nothing in this list can be faked or done headlessly** —
it needs a person at a browser with the supplier credentials. Until
a site is taught, its push functions throw
`ApiAnythingNotTaughtError` and place nothing.

Run everything from a host with the CLI installed (see README —
durable clone at `~/workspace/api-anything`). Teaching happens
against the LIVE supplier sites, with the platform's real supplier
accounts, during a session where placing one small real test order
is acceptable (step 3 fires exactly one).

## Per site

Sites: `petdropshipper` (https://petdropshipper.com) and `petkit`
(https://petkit.com). Repeat the whole list for each.

### 1. Sign-in / session import

```
api-anything login petdropshipper            # or: petkit
```

Sign in with the platform's supplier account (reseller/wholesale
account, NOT a personal one). If the account uses the everyday
browser's session instead, import its cookies per
`api-anything login --help`. The session lands in
`~/.api-anything`; specs must contain credential **references only**,
never values (API Anything enforces this — a spec with a credential
in it fails its vet).

### 2. Teach `order-status` FIRST (reads are safe)

On the supplier's account/order-history page, find an existing order
and open its detail/status view. Teach an operation named exactly
**`order-status`** that, given EITHER input, returns the order's
state:

| Input | Meaning |
|---|---|
| `ref` | the supplier's own order id |
| `orderRef` | OUR platform order id, as recorded on the supplier order at creation (step 3) — lookup by it must work, it is the pipe's reconcile door |

| Output field (`data`) | Type | Notes |
|---|---|---|
| `found` | boolean | false when no such order |
| `supplierOrderId` | string | the supplier's order id |
| `status` | string | supplier's status text (e.g. `processing`, `shipped`, `delivered`) |
| `trackingNumber` | string, optional | when shipped |
| `carrier` | string, optional | when shipped |

```
api-anything add <site> order-status --trigger <order-detail-url-template> --example ref=<an existing order id>
```

Verify: `api-anything call <site> order-status ref=<id>` returns
`"ok":true` with the fields above.

### 3. Teach `create-order` (the write — one supervised real order)

Drive the supplier's normal order flow ONCE by hand for a small
real order, with these platform conventions, and teach the captured
create request as an operation named exactly **`create-order`**:

- The operation takes ONE input: **`payload`** — the object defined
  by `CREATE_ORDER_PAYLOAD_SCHEMA` in `../core.ts`:
  `{ orderRef, shipTo: { name, address1, address2?, city, state,
  zip, country, phone?, email? }, lines: [{ productId, supplierSku,
  quantity, options? }], notes? }`.
- `orderRef` (our platform order id) MUST be recorded on the
  supplier order wherever the site allows it (order notes /
  reference / PO field) — step 2's by-`orderRef` lookup depends on
  it, and it is the supplier-side idempotency anchor.
- `lines[].supplierSku` is the supplier's own sku/variant for the
  product; `options` carries variant choices the site requires.
- Ship-to fields map 1:1 from `payload.shipTo`; the buyer/account
  stays the platform's supplier account; payment is the account's
  stored method / balance — the flow must complete the purchase,
  not stop at a cart.

| Output field (`data`) | Type | Notes |
|---|---|---|
| `supplierOrderId` | string, REQUIRED | the created order's id — a response without it is treated as "not marked placed" by the pipe |
| `status` | string, optional | supplier's initial status text |

```
api-anything add <site> create-order --trigger <checkout-submit-url-template> --example payload='<json>' --write
```

Verify with ONE more small order driven through the CLI itself:
`api-anything call <site> create-order --json '{"payload": {…}}'
--allow-writes` returns `"ok":true` and a real `supplierOrderId`,
and the order is visible in the supplier account. (API Anything
never performs a write to learn or heal one, and sends a write once
per call — the same discipline the pipe assumes.)

### 4. Hand-off checklist per site

- [ ] `api-anything ops <site>` lists `create-order` and `order-status`.
- [ ] `order-status` verified by `ref` AND by `orderRef`.
- [ ] `create-order` verified end-to-end via the CLI (one real order).
- [ ] Session noted as expiring: when calls start returning
      `class: "auth"`, re-run step 1 on this host — the pipe records
      the failure on the attempt, it does not improvise a login.
- [ ] Tell the coordinator the site is taught; arming it live is
      then one app_settings row (`dropship_pipe.<supplier>_live =
      'true'`) plus running the pipe from this host (README).
