---
number: "3.9.4"
title: "Roles and Permissions"
slug: "roles-and-permissions"
audience: "admin"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.9-admin-portal/3-9-4-roles-permissions.md"
---

# Roles and Permissions

This page explains the admin permission model. Two separate grant systems operate at once: one controls which sections a person can see, and the other controls which actions a person can perform. Most permission problems are a mismatch between the two, so this page states how each works, how they differ, and how to assign and remove grants correctly.

## The two systems

**Navigation grants — what a person can see.** These grants control the portal display: the section list, the header shortcuts, and the grouped areas of the portal. A section is shown when the person holds a grant for its module at any level other than none. Areas of the portal group related modules — for example, the dashboard belongs to the customer-relationship area; orders and order details belong to the orders area; sellers, listings, catalog review, and fees belong to the sellers area; trust and safety is its own area; and settings belong to the administration area. A grouped area appears if any module within it is granted.

**Action grants — what a person can do.** These grants control the actions behind the display. Every admin action is checked before it runs: the caller's signed-in email is matched to an active employment record, the grant for the relevant module is read, and its level is compared against the level the action requires. Access levels rank in order: none, read, write, full. The owner role is allowed every action without a grant lookup.

The grantable modules are: accounting, administration, AI operations, analytics, appointments, content management, communications, customers, deposits, documents, gift cards and credits, inventory, invoices, learning management, marketing, orders, payments, policies, products and services, purchasing, refunds and disputes, reports, sellers, shipping, staff and groomer management, support, and trust and safety.

## The gap between the two systems

Because the two systems are separate, both of these states are possible:

- **A person can see a section but every action in it is refused.** The navigation grant is present; the action grant is missing, or the employment record is inactive. Correct the action grants.
- **A person cannot see a section but could perform its actions if they reached them.** The action grant is present; the navigation grant is missing. Hiding a section is not a security boundary. The action check is the boundary, so never rely on a hidden section to keep a person out of its data.

When you assign permissions, assign them in both systems, or record why you assigned in only one.

## Before you begin

- Required permission: user-management permission.
- You need the person's employment record to be active and their sign-in email to match it; action checks fail without that match regardless of grants.

## Assigning or changing grants

1. Open the person's record in the Users surface and open the permission editor.
2. Set the navigation grants for the sections the person's work requires.
3. Set the action grants for the same modules, at the lowest level the work requires: read for viewing, write for ordinary changes, full only where the role demands it.
4. Save. Grant changes take effect on the person's next action; there is no waiting period. If the person reports unchanged permissions, have them refresh the page — a stale page is not a stale grant.
5. To remove access to a module, delete the grant rather than recording a level of none. Deletion is the clean denial in both systems.

## If the permission display fails

If the navigation permission check cannot be completed — because of a network error or because the person has no portal record — the portal displays all sections rather than locking the administrator out. The action check does not do this: it refuses the action when it cannot verify permission. The consequence is limited to visibility. A person may see a section, such as payouts, during such a failure, but cannot perform actions in it without a valid grant.

> [!NOTICE]
> If every administrator suddenly sees every section, treat it as a sign that the permission check is failing, not as a change in anyone's grants, and escalate it under the CONTACT callout below.

## The owner bypass

The owner role bypasses every check in both systems. Three consequences follow:

- Keep the number of owners as small as the operation allows. Each additional owner is a person the permission system cannot restrict.
- An owner cannot be limited by grants. Assigning an owner only certain modules has no effect. A person who needs restricted access must not hold the owner role.
- Review owner actions in the audit log with particular care, because the log is the only control that applies. See Audit Logs (§3.9.15).

## Troubleshooting

- **A new hire sees nothing.** The person may have no portal record yet, or may hold no grants. Check the roster first.
- **A new hire sees everything.** The permission check is failing, or the person's sign-in email does not match the employment record. Check the email match before treating the event as a security incident.
- **A person could perform an action yesterday and cannot today.** A grant was edited or the employment record was deactivated. Check the audit log before re-granting.
- **The module you need is not offered in the editor.** The module exists but the editor does not list it yet. The grant can be recorded directly until the editor is updated; record the grant and report the editor gap.

## Related pages

- Admin Access and Login (§3.9.1)
- User Management (§3.9.3)
- Audit Logs (§3.9.15)

> [!CONTACT]
> Permission failures and suspected over-exposure of sections: support@aapawz.com.
