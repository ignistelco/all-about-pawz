---
number: "3.9.17"
title: "Tenants, Locations, and Franchise Oversight"
slug: "tenants-locations-and-franchise-oversight"
audience: "admin"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.9-admin-portal/3-9-17-tenants-franchise.md"
---

# Tenants, Locations, and Franchise Oversight

This page covers the tenant switcher in the admin header, how tenant separation works, location records, and what franchise oversight from the admin portal consists of. Every record in the Platform carries a tenant, and every admin view shows only the active tenant's records. Franchises are child tenants of the master tenant. This page summarizes the Franchise Agreement Policy (§2.4.30), which governs the franchisor's and franchisee's rights; where this page and a signed franchise agreement differ, the agreement controls.

## Before you begin

- Required permission: an admin account with access to each tenant you switch into. The switcher lists only the tenants your account may access.
- Permissions are tenant-aware: the permission check prefers your employment record in the active tenant, so the same person may hold different powers in different tenants. See Roles and Permissions (§3.9.4).

## Switching tenant

1. Open the location and tenant control in the admin header. It lists the tenants your account may access, with each tenant's name, type, and whether it is the master tenant.
2. Select the tenant you intend to work in.
3. Wait for the page to reload in full. The reload is deliberate: tenant context is rebuilt completely — locations are re-resolved, permissions are re-read, and every view is re-run against the new tenant's records — so that no data from the previous tenant carries over.

Do not work around the reload, and do not keep two tenants open in two tabs for casual comparison. Each tab is a separate context, and acting in the wrong one is easy.

> [!WARNING]
> Before any consequential action — a seller suspension, a fee change, a refund, an enforcement decision — read the tenant name in the header and confirm it is the tenant you intend. An action recorded against the wrong tenant's seller is not undone by an apology, and the audit log records the tenant with the action, which is how the error is usually discovered: by the party it harmed.

## How tenant separation works

Every admin action resolves the active tenant and restricts its records to that tenant. In practice:

- Sellers, orders, violations, appeals, and wallets are all tenant-scoped. There is no combined cross-tenant view in the admin portal. To compare two tenants, switch between them and compare your own notes.
- The **master tenant** is the Platform operator's own tenant. It holds marketplace-level configuration, the fee schedule, and the policy documents. Franchise and seller tenants sit beneath it.
- The tenant record itself carries the tenant's name, type, parent tenant, legal and tax identity, and the connected account used for its payment rails.

## Locations

Each tenant's location records hold its physical sites, with addresses, operating configuration, and service settings. The admin shell loads the active tenant's locations; the location picker, appointment surfaces, and tax and shipping decisions all resolve against these records.

Location accuracy is operational, not cosmetic. A wrong address misdirects bookings; a missing location breaks the location picker; a wrong tax configuration misstates tax at checkout. See System Settings (§3.9.14) for the locations section of Settings.

## Franchise oversight

Franchise records hold the agreement — its type, status, royalty rate, fee schedule, signed and expiry dates, and the agreement document — and the franchise locations, with business name, owner, status, address, and settings. The franchisor-side view is at `/admin/franchise`, distinct from the franchisee's own portal.

Oversight from the admin portal consists of the following:

1. **Work inside the franchise tenant.** Switch to the franchise tenant to see its sellers, orders, staff, and settings. You administer within that tenant, not above it; the portal provides no combined view across all franchisees.
2. **Take commercial terms from the agreement.** The agreement is the source of truth for royalty rate, fee schedule, territory, and term. The record in the portal carries those values, but the amounts are set by the agreement — they are not values for an administrator to set at the desk. If a franchisee disputes a royalty charge, the agreement document decides the question, not the portal record.
3. **Apply brand standards and audits as policy matters.** Brand standards and audit rights are governed by the Franchise Brand Standards Policy (§2.4.36) and the Franchise Audit and Inspection Policy (§2.4.38), which govern. The admin surfaces show the data; those documents state what the data means and what may be done about it.

Royalty calculation — applying the rate to reported sales — follows the agreement's own definitions, including what counts toward the sales figure. Do not improvise that definition at the desk; if the agreement does not define a point, escalate it rather than deciding it.

> [!WARNING]
> Tenant separation protects a franchisee from the franchisor in the same way it protects tenants from each other. The franchisor's powers over a franchisee are the powers in the signed agreement — audit rights, brand standards, and termination under that agreement — exercised through those mechanisms. They are not a general right to enter the franchisee's tenant to change its prices, take its staff, or override its operations, and the admin portal must not be used as if they were.

## Troubleshooting

- **You changed something and nothing appears to have happened.** Check the active tenant. The change most likely landed in a different tenant from the one you are viewing.
- **A franchisee can see another franchisee's data.** Treat this as a security incident, not a display error. Establish whether the affected views are correctly restricted to the tenant, and whether the person holds employment records in both tenants; see User Management (§3.9.3). Escalate immediately under the CONTACT callout below.
- **The switcher shows tenants you should not be able to access.** Tenant visibility is controlled by the switchable-tenants list, not by the header display. Report it as an access-control defect.

## Related pages

- Roles and Permissions (§3.9.4)
- Admin Access and Login (§3.9.1)
- System Settings (§3.9.14)

> [!CONTACT]
> Tenant access problems and any suspected cross-tenant exposure: support@aapawz.com.
> Franchise agreement disputes and audit or termination matters: legal@aapawz.com.
