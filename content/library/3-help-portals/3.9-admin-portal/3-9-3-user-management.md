---
number: "3.9.3"
title: "User Management"
slug: "user-management"
audience: "admin"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.9-admin-portal/3-9-3-user-management.md"
---

# User Management

This page covers the two records that control who can use the admin portal — the login roster and the employment record — and how to provision a new administrator, remove access when a person leaves, and correct a mismatched login. Access decisions act on a person's ability to work and on the integrity of the audit record, so follow the order of steps given here.

## The two records

- **The login roster** ties a sign-in identity to the portal: the account, the email, and the portal role. The portal looks up this record when it resolves module permissions.
- **The employment record** holds the person's name, email, role, active status, and tenant assignment. The permission check for each admin action requires an active employment record matching the signed-in email.

A person may exist in one record without the other. Most access failures occur in that gap. Deactivating the employment record closes access to admin actions on the person's next request, even if the person can still sign in and the portal still displays sections to them.

## Before you begin

- Required permission: user-management permission, held by the owner or an administrator granted that scope.
- You need the new administrator's correct work email. The permission check matches on the email address; a misspelled email is the most common provisioning error.

## Provisioning a new administrator

1. Create the employment record: name, email, role, and active tenant. Choose the role deliberately. The owner role bypasses every permission check, so grant it only where no lesser role is sufficient.
2. Hand the person their sign-in entry privately, and tell them to sign in with that exact email, by Google sign-in or by email and password.
3. Assign the person's module grants in both permission systems. See Roles and Permissions (§3.9.4).
4. Confirm with the person that they can open the sections their work requires and complete an action in one of them. A person who can see sections but whose every action is refused usually has an email mismatch between the two records or a missing grant.

The Users surface at `/admin/settings/users` lists the roster and exposes role and permission assignment. It does not manage sign-in credentials, multi-factor settings, or provider account recovery; a person locked out of their sign-in provider must use that provider's recovery process.

## Removing access when a person leaves

Do these steps in this order:

1. Deactivate the employment record. This is the step that closes access to admin actions, effective on the person's next request.
2. Remove or restrict the person's module grants, so that a later reactivation does not silently restore the previous access.
3. Remove the login roster record.

> [!WARNING]
> Do not remove the login roster record first. If the employment record remains active, an existing session can continue to perform admin actions until the session expires. Deactivation of the employment record is the step that ends access, and it must come first.

## Correcting a mismatched login

If the right person has signed in with the wrong account — for example, a personal account instead of a work account — use the unlink function alongside the user records to detach the sign-in identity from the portal and employment records without deleting either record. Do not delete and recreate the records; deletion destroys the audit history tied to the original record.

## Role notes

- **Owner** — bypasses every permission check in both systems. An owner cannot be restricted by grants. Keep the number of owners as small as the operation allows, and review owner actions in the audit log with particular care; see Audit Logs (§3.9.15).
- **Platform administrator** — must hold per-module grants for work beyond the base sections.
- **Groomer, reception, and other employee roles** — these roles belong to the employee portal and are routed away from the admin portal. If an employee needs something done in the admin portal, an administrator does it; do not grant employee roles admin modules to work around a missing employee-portal feature.
- **Seller-side admin roles** — these belong to the seller portal; see Admin Access and Login (§3.9.1).

## Edge cases

- **One email, records in two tenants.** The permission check prefers the employment record in the currently active tenant. A person with different roles in different tenants has different powers depending on the active tenant. Confirm the active tenant before investigating a permissions report.
- **Duplicate records differing only by letter case.** Email matching is not case-sensitive, so records that differ only by case refer to one person while appearing twice in the list. Merge them to keep grant assignment clear.

## Related pages

- Admin Access and Login (§3.9.1)
- Roles and Permissions (§3.9.4)
- Audit Logs (§3.9.15)

> [!CONTACT]
> Access problems you cannot resolve from the records: support@aapawz.com.
