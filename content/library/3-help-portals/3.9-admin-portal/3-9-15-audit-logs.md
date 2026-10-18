---
number: "3.9.15"
title: "Audit Logs"
slug: "audit-logs"
audience: "admin"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.9-admin-portal/3-9-15-audit-logs.md"
---

# Audit Logs

This page covers the audit log at `/admin/audit`: what it records, how to read it, how to investigate an event with it, and the limits of the current view. The audit log is the Platform's record of who did what. When something is questioned — a seller suspended without stated cause, a fee changed without notice, a refund nobody can explain — the log is where the answer is established, and it is the record an outside reviewer will ask for first.

## Before you begin

- Required permission: the administration module grant, at read level. Audit visibility is itself permissioned. If you cannot open the audit page, your administration grant is missing; see Roles and Permissions (§3.9.4).

## Reading the log

The audit page returns the 50 most recent entries for the current tenant, newest first. Each entry shows its identifier, time, action, the acting role, the type and identifier of the record acted on, and supporting detail recorded with the event. Entries are displayed in the form: the action, the record type and a shortened identifier, and the recorded detail — or, where there is no target record, the action and the acting role.

The view has no paging. Fifty entries in an active operation may cover only hours. For an investigation reaching beyond the visible entries, the underlying records must be queried directly with a filter on the record in question.

## What is recorded

Entries are written by real events. There are no sample or test entries: an empty list means nothing recorded has happened yet in this tenant, and that is the correct answer, not a malfunction. Known sources of entries include:

- **Settings changes** made in the settings surfaces; see System Settings (§3.9.14).
- **Payment events** processed from the payment processor that move money.
- **Permission changes** — grants assigned and revoked; see Roles and Permissions (§3.9.4).
- **Seller status transitions** — recorded with the state before and the state after, the acting administrator, and the network address. The before-and-after pair is the important part: "status changed to suspended" is an event, while "status changed from approved to suspended" is evidence.

> [!WARNING]
> Never create an audit entry by performing a test action in production. Every entry records a real event, so a test suspension of a real seller is a real suspension. Verify logging behavior in a non-production tenant, or by reviewing the recording process, never by acting on a live record.

## Investigating with the log

1. Fix on the record in question — the seller, order, or setting — and follow every entry that names it. The log is chronological; the record is the thread that connects the entries.
2. Read the before-and-after values, not only the action names. An entry with values shows what changed; an entry without them shows only that someone was there.
3. Check the actor and the network address. The actor identifies the staff record responsible. An action from an unusual address is a question to ask, not an accusation — people travel — but it is always worth the question.
4. Look for what is missing. A record that changed with no corresponding entry is the most important finding in any investigation. It means the change came through a path that does not record an entry, or from outside the admin portal entirely. Both possibilities must be established and corrected.

## Limits to know

- **Coverage is not complete.** Seller status transitions record entries. Establish whether any state-changing action you rely on records an entry with the same before-and-after discipline. An action that records no entry happened without proof, and the correction is to make the action record one — not to rely on administrators remembering to write things down.
- **Recorded detail varies.** Some entries carry full context — old value, new value, reason. Others carry little or nothing, and tell you only that something happened. When you review the log, treat a detail-free entry as an incomplete record and press for the standard form: action, record, before, after, actor, network address.

## Retention

Audit entries are the record for enforcement, financial, and permission actions, and they are retained in accordance with the Company's regulatory retention requirements.

> [!WARNING]
> Never delete or purge audit entries to tidy the log. There is no housekeeping task for this record, and removing entries outside the retention requirements is destruction of the evidence on which enforcement and financial decisions stand. If storage grows, entries are archived under the retention requirements, not removed on judgment at the desk. Questions about retention periods go to legal@aapawz.com.

## Related pages

- Roles and Permissions (§3.9.4)
- Sellers Management (§3.9.12)
- System Settings (§3.9.14)

> [!CONTACT]
> Audit log access and gaps in coverage: support@aapawz.com.
> Retention requirements and requests for records under legal process: legal@aapawz.com.
