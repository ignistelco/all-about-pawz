---
number: "1.1.22"
title: "OpenAPI Spec"
slug: "openapi-spec"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-22-openapi-spec.md"
---

# OpenAPI Spec

This document covers how to fetch the Platform's OpenAPI document, what it contains, how to read an RPC signature from it, and how to use it for client generation, drift detection, RPC discovery, and column verification. The OpenAPI document is generated from the database schema by PostgREST. It is the authoritative, always-current endpoint list. This reference (Overview (§1.1.1) through Request and Response Examples (§1.1.21)) describes the platform-relevant subset; the spec describes everything, including the hundreds of CRM, ERP, and accounting tables the reference pages omit.

## Fetching it

```
KEY=<service-role-key>
curl -sS \
  -H "apikey: $KEY" \
  -H "Authorization: Bearer $KEY" \
  -H "Accept: application/openapi+json" \
  "https://qdgfkxbkqcnuhckhvhzd.supabase.co/rest/v1/" \
  -o openapi.json
```

The `Accept: application/openapi+json` header selects the OpenAPI rendering instead of the default JSON service index. Without it you get the table list, not the spec. The service-role key (or any key with schema access) is required — the spec endpoint is not public.

## What is in it (October 14, 2026 snapshot)

| Section | Count |
|---|---|
| Paths | 767 |
| Table definitions | 694 |
| RPC paths (`/rpc/*`) | 72 |
| Document size | about 4.0 MB |

Each table path exposes `get`, `post`, `patch`, and `delete` operations. Each RPC path exposes `get` and/or `post`; POST bodies are described as an `args` object whose properties are the function arguments with Postgres types and `required` arrays. Table definitions list every column with its type and format (`uuid`, `text`, `numeric`, `timestamptz`, `jsonb`, and others).

A prior snapshot recorded 766 paths, 693 definitions, and 72 RPCs — off by one on paths and definitions, exact on RPCs. That drift is the schema moving. Snapshot numbers are baselines, not constants.

## Reading an RPC signature from the spec

An RPC entry looks like this — this is `search_enterprise_products` as fetched:

```json
"post": {
  "parameters": [
    {
      "in": "body",
      "name": "args",
      "required": true,
      "schema": {
        "properties": {
          "p_tenant_id":    { "format": "uuid",    "type": "string" },
          "result_limit":   { "format": "integer", "type": "integer" },
          "result_offset":  { "format": "integer", "type": "integer" },
          "search_query":   { "format": "text",    "type": "string" }
        },
        "required": ["search_query"],
        "type": "object"
      }
    }
  ]
}
```

Read the `required` array before calling any RPC — the signatures are the contract, and several RPCs in this platform have surprising optional and required splits (for example `get_bulk_availability` requires only `product_ids`; `apply_stock_movement` requires `p_tenant_id`, `p_inventory_item_id`, `p_date`, `p_type`, `p_quantity`). Do not rely on the reference pages' prose for argument lists; check the spec.

## Using it

- **Client generation.** Feed `openapi.json` to any OpenAPI generator (openapi-generator, hey-api) for typed clients. Regenerate after schema changes — the spec moves with the database.
- **Drift detection.** Diff today's spec against yesterday's. New paths are additive (safe); removed paths or changed `required` arrays are breaking (see Changelog (§1.1.23)). A workable procedure:

```
# paths added or removed since yesterday
jq -r '.paths | keys[]' openapi-today.json | sort > p-today.txt
jq -r '.paths | keys[]' openapi-yesterday.json | sort > p-yesterday.txt
comm -3 p-yesterday.txt p-today.txt

# RPC argument changes (the breaking kind)
jq -r '.paths | to_entries[] | select(.key | startswith("/rpc/")) | .key' openapi-today.json \
  | while read r; do
      diff <(jq -S ".paths[\"$r\"].post.parameters[0].schema" openapi-yesterday.json) \
           <(jq -S ".paths[\"$r\"].post.parameters[0].schema" openapi-today.json) \
        && true || echo "CHANGED: $r"
    done
```

The first command catches added and removed endpoints; the second catches the subtler break — an RPC whose `required` array gained an argument returns `400` for every existing caller.

- **RPC discovery.** `paths` keys starting with `/rpc/` are the callable function surface — the only sanctioned way to execute server-side logic.
- **Column verification.** When a reference page's prose and your code disagree on a column name, the `definitions` section settles it — it is generated from the actual table, not from documentation.
- **Table inventory.** The 694 definitions are the fastest way to answer "does this table exist?" — for example confirming that `match_triage_docs` is not a callable RPC, or that the legacy flat tables are absent from the exposed schema.

## Limitations

- Postgres enums appear as plain `string` — the spec does not carry the allowed values. The observed vocabularies are documented in Data Types and Enums (§1.1.16).
- RLS policies are not in the spec. A path existing does not mean your credential can read it — see Authentication Endpoints (§1.1.2).
- Descriptions are sparse: most paths carry no human description. This reference (§1.1) is the human description over the mechanical spec.
- The spec reflects the schema at fetch time. There is no spec versioning independent of the database — snapshot it into version control when you cut a client release.
- Dead or retired tables that still exist in the database still appear in the spec. A path's presence is not an endorsement — check the retired-surface list in Changelog (§1.1.23) before building on an unfamiliar table.

## When the spec misleads

The spec is authoritative about shape, not about behavior. Three ways it can steer you wrong if you read it naively:

1. **Exposed is not accessible.** PostgREST exposes every table and function the role can see, but RLS decides what your credential can touch. `GET /rest/v1/seller_payouts` is in the spec; with the anon key it returns `[]` or `403` depending on the policy. The spec has no RLS section — treat "path exists" as necessary, never sufficient (see Authentication Endpoints (§1.1.2)).
2. **The spec is OpenAPI 2.0 (Swagger), not 3.x.** PostgREST renders `swagger: "2.0"` with RPC bodies as `parameters: [{in: "body", name: "args", schema: …}]`. Modern generators that assume 3.x (`requestBody`) misread RPCs — check the generator's Swagger 2.0 support or pre-convert with `swagger2openapi` before feeding it.
3. **Schema cache staleness.** PostgREST caches the schema at startup (or per the configured reload cadence). If a migration just landed and the spec does not show the new column, the cache has not reloaded — the failure mode is `42703` (undefined column) on a column you can see in the SQL editor. Supabase reloads the schema cache on a schedule; if you are scripting against a fresh migration, re-fetch the spec and compare before assuming your query is wrong.

The spec also settles arguments the reference pages cannot: whether `match_triage_docs` is a callable RPC (it is not — no such path in the 72), whether a table actually exists (check `definitions`), and what an RPC requires before you call it (the `required` array under each `/rpc/` path's `args` schema).
