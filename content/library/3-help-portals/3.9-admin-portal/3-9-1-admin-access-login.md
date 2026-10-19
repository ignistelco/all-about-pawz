---
number: "3.9.1"
title: "Admin Access and Login"
slug: "admin-access-and-login"
audience: "admin"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.9-admin-portal/3-9-1-admin-access-login.md"
---

# Admin Access and Login

This page covers how administrators sign in to the admin portal, how access is granted, what happens after sign-in, and how to resolve the common sign-in failures. Admin access is granted to provisioned personnel only; there is no self-service sign-up for the admin portal.

## Before you begin

- You must have an active staff record created by the owner or by an administrator who holds user-management permission. Access is granted person by person.
- Your sign-in email must match the email on your staff record exactly. Matching is not case-sensitive, but a different address is treated as a different person.
- Required permission to grant or change admin access: user-management permission. If you do not hold it, ask an administrator who does.

## Signing in

Where the platform's sign-in door lives is deliberately left out of every page, this one included: a publicized login address invites attacks. The entry is handed to you privately when your access is provisioned, by the owner or the administrator who creates your staff record.

1. Open the sign-in entry provisioned to you.
2. Sign in with Google, or enter your admin email and password and select **SIGN IN**.
3. Wait for the portal to confirm your session and resolve your role. Your authority comes from your staff record, not from the sign-in page; the page establishes who you are, and the record establishes what you may do.

If your session expires while you work, the portal returns you to the sign-in screen at the next session check. Work in an unsaved form may be lost. Sign in again to continue; your module permissions and tenant context are re-fetched on sign-in. If you are starting a long review session, sign in immediately before you begin.

## Role routing after sign-in

Only platform administrators remain in the admin portal. Other roles are routed to the portal that matches their role:

- Groomers are routed to the employee dashboard.
- Customers are routed to the customer dashboard.
- A person who holds an admin role inside a seller organization, or a reception membership, is routed to the seller dashboard. A seller-side admin role is not platform admin access, and it does not grant entry to the admin portal.

## If you see "not an administrator"

This message means your identity was confirmed but no admin record exists for you, your staff record is inactive, or the email on the record does not match the email you signed in with. There is no self-service remedy.

1. Confirm you signed in with the email on your staff record.
2. If the email is correct, ask the owner or an administrator with user-management permission to check your staff record.

> [!WARNING]
> Never sign in with another administrator's credentials to work around an access failure. Every action in the audit log is attributed to the signed-in identity, so a shared sign-in makes your actions appear as another person's and destroys the reliability of the record.

## Signing out

1. Select sign-out in the portal header.
2. Confirm you have returned to the sign-in screen. Sign-out ends the session; it does not merely hide it.

On a shared computer, always sign out when you leave. The portal may display the last signed-in identity to the next person who opens the browser.

## Troubleshooting

- **The portal shows a loading frame and never finishes.** The session check is failing, usually because of a network problem or a blocked or corrupted session cookie. Refresh the page. If the problem continues, treat it as an infrastructure problem, not a permissions problem, and escalate under the CONTACT callout below.
- **You were returned to the sign-in page while working.** Your session expired. Sign in again.
- **A colleague can see a section you cannot.** Module permissions differ between administrators by design. See Roles and Permissions (§3.9.4).
- **Everyone can suddenly see every section.** Treat this as a symptom of a failing permissions check, not as a change in anyone's grants, and escalate it. See Roles and Permissions (§3.9.4).

## Related pages

- Roles and Permissions (§3.9.4)
- User Management (§3.9.3)
- Audit Logs (§3.9.15)

> [!CONTACT]
> Access and sign-in problems: support@aapawz.com.
