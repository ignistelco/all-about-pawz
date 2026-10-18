---
number: "3.9.2"
title: "Admin Dashboard"
slug: "admin-dashboard"
audience: "admin"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.9-admin-portal/3-9-2-admin-dashboard.md"
---

# Admin Dashboard

This page describes the admin dashboard at `/admin/dashboard`: the key performance tiles, the bookings funnel, today's appointments, and the supporting widgets. The dashboard is a read-only view of today. You cannot change an order, an appointment, or any other record from this page.

## Before you begin

- You must be signed in as a platform administrator. See Admin Access and Login (§3.9.1).
- No additional permission is required to view the dashboard. Sections appear only where your module permissions allow them; see Roles and Permissions (§3.9.4).

## The key performance tiles

Six tiles appear across the top of the dashboard:

1. **Today's Appointments** — the count of appointments starting today.
2. **Today's Revenue** — amounts captured today, shown to two decimal places.
3. **New Customers (30d)** — customers created in the trailing 30 days.
4. **Low Inventory** — the count of items below their reorder threshold. This tile is a warning, shown in amber.
5. **No-Show Rate (30d)** — the percentage of appointments marked no-show in the trailing 30 days, with the underlying counts shown beneath it. When no appointments fall in the window, the tile reads "No data yet" rather than 0%.
6. **Rebook Rate (30d)** — the percentage of customers with completed or confirmed appointments who rebooked, with the underlying counts shown beneath it.

Read each rate together with its counts. A rate calculated from a small number of appointments or customers does not support the same conclusions as one calculated from a large number.

## The bookings funnel

The funnel shows booking stages over a 30-day window. Each stage shows its count and its conversion percentage relative to the first stage.

- Stage names are displayed in title case. If a stage name looks wrong, check the underlying event names before concluding the funnel is broken.
- An empty stage is shown as empty. A stage with no events usually means event recording has a gap at that stage; it is information, not a figure to estimate around.

## Today's appointments

The appointments panel lists only appointments starting today. Each row shows the customer, pet, breed, service, groomer, status, and price.

To change an appointment status:

1. Open the Appointments surface.
2. Find the appointment and make the change there.

Status changes are not made from the dashboard, so that a display action can never be mistaken for a recorded change.

## The widgets

Three widgets appear below the main panels:

- **Staff schedules** — who is working today and how many appointments each person has. Slot-level detail is not tracked by this widget, so empty slots mean the widget does not record slots, not that no availability exists.
- **Alerts** — inventory alerts and document alerts, each with a message, detail, and count.
- **Grooming records** — recent records from completed appointments.

## When part of the dashboard is empty

Each part of the dashboard loads independently. A failed load leaves that part empty or at its default values without affecting the rest of the page. A partially empty dashboard therefore usually indicates a failing data source, not a quiet business day. Check whether other administrators see the same gap before reporting business conclusions from the page, and escalate a persistent gap under the CONTACT callout below.

## Using the dashboard

Use the dashboard at the start of a shift to answer one question: what does today look like right now? Check that today's appointments are real, that revenue is moving, and whether low inventory or an alert needs attention. For trends and analysis, use Reports and Analytics (§3.9.16). For the records behind the revenue figures, use Orders Management (§3.9.9).

## Related pages

- Reports and Analytics (§3.9.16)
- Orders Management (§3.9.9)

> [!CONTACT]
> Dashboard data problems: support@aapawz.com.
