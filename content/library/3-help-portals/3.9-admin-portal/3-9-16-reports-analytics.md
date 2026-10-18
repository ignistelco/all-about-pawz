---
number: "3.9.16"
title: "Reports and Analytics"
slug: "reports-and-analytics"
audience: "admin"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.9-admin-portal/3-9-16-reports-analytics.md"
---

# Reports and Analytics

This page covers the reports surface at `/admin/reports` and the analytics surface at `/admin/analytics`: what each provides, how to read a figure before acting on it, how reports are checked against the dashboard and the payment processor, and the rules for exporting and sharing figures. The dashboard answers whether anything needs attention today; reports answer whether the business is healthy; analytics helps establish why. See Admin Dashboard (§3.9.2).

## Before you begin

- Required permission: the reports module grant for reports, and the analytics module grant for analytics.
- Before you rely on any figure, establish what it counts, over what period, and against what total. A figure without those three facts is not yet a basis for a decision.

## Reports

Reports are the structured, repeatable views: sales by period, orders by status, refunds by reason, seller performance, and inventory positions. They read the same records the operating surfaces read — orders, refunds, sellers, inventory — presented in grouped form: by day, week, month, category, seller, or location.

A report is only as reliable as its totals. A conversion rate without a visible base count is a number without a meaning, and a list of top sellers that does not say whether it ranks by revenue, units, or orders is three different lists under one title. When you read a report, confirm what it groups and what it counts before you act on it. When you request a new report, specify the grouping (per day, per order, per seller), the measure, and the total it is measured against. "Sales report" is not a specification.

## Analytics

Analytics is the exploratory side: funnels, groupings over time, and event streams. Analyses are run by named actions: the console sends the action name with its parameters, such as date ranges and filters, and the corresponding analysis runs. The bookings funnel shown on the dashboard is one such analysis, built from booking funnel event records.

Because the available analyses are defined on the server side, the set of analyses grows with the Platform rather than with the page. If the analysis you need is not offered in the interface, it may still exist unexposed — and if it does not exist, the request to create it should be specific: "bookings funnel grouped by location" can be acted on; "better analytics" cannot.

## Reading a funnel

Funnels count events by stage name. That creates a specific failure to watch for: if the stage names recorded by the Platform change while the funnel's stage definitions do not, one stage silently becomes two — the old name stops growing, the new name starts from zero, and every conversion percentage after that point is wrong. When a funnel stage drops to nothing overnight, check whether the stage names changed before concluding that customer behavior changed. Behavior rarely changes overnight; names do.

## Checking figures against each other

Three comparisons should hold, and each disagreement has a usual explanation:

- **Dashboard revenue for today against a sales report for today.** Both read the order records. Confirm both use the same definition of the day: a report grouped by one time zone and a dashboard grouped by another will disagree at the edges. Settle the time zone before escalating a difference.
- **Platform fee revenue against the payment processor's fee records.** Small timing differences are normal, because processor notifications arrive with delay. A persistent gap is not; reconcile it under Fees and Financial Settings (§3.9.13).
- **Refund reports against the processor's refunds.** Every Platform refund record requires a matching processor refund, and the reverse. Investigate any item that appears on only one side; see Refunds and Returns (§3.9.10).

## Exporting and sharing figures

1. Export the parameters with the numbers: the date range, the filters applied, and when the report was produced. A file of monthly sales without those facts cannot be interpreted later, and an uninterpretable export is a rumor in a spreadsheet.
2. Do not make a decision from another person's screenshot or pasted figures. If a figure matters — a fee disagreement, an action based on seller performance, a figure reported upward — run the report yourself. A screenshot is out of date the moment it is taken and carries none of its parameters.

## What analytics cannot establish

Analytics describes what happened, not why it happened. A funnel shows where buyers stopped; it does not show whether the cause was price, confidence, a broken control, or a carrier outage. A falling rebook rate does not say whether the cause is a policy change or a staffing change. Use analytics to decide where to look, then look: read the reviews, check the support queue, and ask the staff involved. See Support and Notifications (§3.9.18).

## Related pages

- Admin Dashboard (§3.9.2)
- Refunds and Returns (§3.9.10)
- Fees and Financial Settings (§3.9.13)
- Support and Notifications (§3.9.18)

> [!CONTACT]
> Report discrepancies and requests for a new analysis: support@aapawz.com.
