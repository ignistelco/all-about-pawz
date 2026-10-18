---
number: "3.9.14"
title: "System Settings"
slug: "system-settings"
audience: "admin"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.9-admin-portal/3-9-14-system-settings.md"
---

# System Settings

This page covers the settings surface at `/admin/settings` and its sections — locations, email, shipping, printing, backups, and users — and the discipline for changing any of them. Settings are read by the Platform while it runs, so a change takes effect across the Platform as soon as it is read, with no deployment, no partial rollout, and, for most settings, no confirmation prompt. A good value and a bad value propagate at the same speed.

## Before you begin

- Required permission: the administration module grant, at write level for changes.
- Settings that implement a decided policy — pricing inputs, fee-related values, and anything else that touches money — are changed only on the authority of the document or decision that sets them. If you cannot name that authority, do not change the setting.

## The discipline for every settings change

1. Read and record the current value before you change it. Settings changes are recorded in the audit log, but having the previous value in your own notes is the fastest way back if the change misbehaves.
2. Change one setting at a time. If two settings change together and the result is unexpected, you cannot tell which change caused it.
3. Verify the effect. After a synchronization or pricing setting, watch the next cycle. After a display setting, load the affected page.
4. Confirm the audit log entry matches what you intended. See Audit Logs (§3.9.15).

> [!WARNING]
> Most settings changes take effect immediately, for every user, with no staging step. A wrong value in a pricing, discount, or shipping setting changes what buyers are charged and what the Company earns from the moment it is saved, and charges made under the wrong value cannot be corrected by restoring the setting afterward — each affected order must be dealt with on its own record.

Current settings include display and operating values such as products per page, subscription discount rates, and synchronization timing and retry behavior. Treat each as Platform behavior, not as a local preference.

## Locations

`/admin/settings/locations` holds the physical sites: salons, warehouses, and pickup points. The location and tenant switcher in the admin shell reads these records; see Tenants, Locations, and Franchise Oversight (§3.9.17).

Location records carry the address, operating settings, and service configuration for the site. Appointments, staff schedules, and services resolve against the active location, so a location record with a wrong address is not a cosmetic error: it can misdirect bookings and produce a wrong tax jurisdiction. Treat location data as operating infrastructure. When a new site opens, the location record is part of the opening checklist, not an afterthought.

## Email

`/admin/settings/email` manages email templates and delivery configuration. The Platform sends transactional email — order confirmations, shipping notifications, appointment reminders, password resets, and enforcement notices.

1. Before editing a live template, keep a copy of the current version.
2. Edit, preview the result, and only then activate it.
3. Test the variables in the template. A wrong variable renders as a blank or an error in a message the customer receives.

Enforcement and legal notices are templates too — the suspension notice, the appeal decision, and similar messages. If an enforcement step assumes a notice is sent, confirm the template exists and is active. A status changed while its notice template is inactive is an enforcement action the affected party never hears about, and it generates disputes. See Policy Enforcement (§3.9.6).

## Shipping

`/admin/settings/shipping` holds carriers, methods, rate tables, and the values that feed the shipping calculation at checkout. Shipping is built into the displayed price, so these settings affect both what the buyer sees and the Company's margin.

If shipping looks wrong at checkout — too high, too low, or missing — check in this order:

1. The item's weight data. Missing weights break the shipping calculation for that item.
2. The rate tier configuration.
3. Whether a shipping surcharge is currently active.

Do not correct checkout shipping by editing individual prices. Correct the weight data or the tier configuration, so the correction applies consistently.

## Printing

`/admin/settings/printing` holds receipt and label printing configuration for the point-of-sale and fulfillment surfaces: printer assignments, receipt templates, and label formats. Send a test print after any change, and keep a spare printer configured, not merely available — a register that cannot print receipts during a busy period is an immediate operational failure.

## Backups

`/admin/settings/backups` holds backup configuration and status. Verify that backups are actually being produced. A backup configuration that has not produced a restorable backup in weeks is not a backup. Periodically verify a restore: a backup job reporting success and a backup that can be restored are two different claims, and only the second one protects the business.

## Users

`/admin/settings/users` is covered in full in User Management (§3.9.3). It sits under Settings because provisioning is Platform configuration rather than daily operations.

## Related pages

- User Management (§3.9.3)
- Audit Logs (§3.9.15)
- Tenants, Locations, and Franchise Oversight (§3.9.17)

> [!CONTACT]
> Settings problems and backup or restore concerns: support@aapawz.com.
