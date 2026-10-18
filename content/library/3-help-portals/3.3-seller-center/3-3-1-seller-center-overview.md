---
number: "3.3.1"
title: "Seller Center Overview"
slug: "seller-center-overview"
audience: "seller"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.3-seller-center/3-3-1-seller-center-overview.md"
---

# Seller Center Overview

This page explains how you enter Seller Center, how the portal identifies your seller account, and where each area of the portal is found. Seller Center is where you manage your listings, orders, shipping, returns, payments, and account settings for selling on All About Pawz.

## Entering Seller Center

Seller Center is not open to the public, and there is no self-service sign-up on the storefront. A platform administrator creates your seller account first; you cannot create one yourself.

1. Go to the seller sign-in page at `/access-seller`.
2. Enter the email address and password for your seller account. The sign-in form offers the email and password path only.
3. If the email address has no seller account, the page tells you that no seller account was found for that address and that seller accounts are created by an administrator.

Your seller sign-in is separate from your storefront customer sign-in. Every seller page checks your seller session, and a customer session does not carry over into Seller Center.

## How the portal identifies you

After you sign in, the portal matches the email address you signed in with against your seller record. That match controls everything you see:

- If the two email addresses match, the portal shows your listings, orders, and account data.
- If they do not match, pages come back empty, with no error message. An empty dashboard with no error is most often an email mismatch. Contact your administrator with both email addresses so the record can be corrected.

Your seller record holds your legal name, display name, public page address, email, phone, website, seller type, commission rate, and approval status. Your display name and page address are the identity buyers see on the storefront, where your products are shown as "Sold by {your seller name}."

## What is inside

All seller areas sit under `/seller/`:

| Area | Route | What it is for |
|---|---|---|
| Dashboard | `/seller/dashboard` | Your daily landing page; it leads to the `/seller` overview |
| Onboarding | `/seller/onboarding/*` | The eight-step application, covered in Seller Onboarding in Eight Steps (§3.3.2) |
| Catalog | `/seller/catalog/*` | Listings, variants, media, quality, suppression, imports, bundles, and categories |
| Products | `/seller/products` | An alternate product management view |
| Inventory | `/seller/inventory/*` | Stock, movements, replenishment, low stock, and Fulfillment by Pawz Shop inbound shipments |
| Orders | `/seller/orders/*` | Order inbox, unshipped, late, and cancelled orders, bulk acknowledge and ship, and pause operations |
| Payments | `/seller/payments/*` | Payment overview, wallet, payouts, methods, fees, statements, and tax documents |
| Pricing | `/seller/pricing/*` | Bulk price editor, AutoPrice, buy box, discounts, and promotions |
| Shipping | `/seller/shipping/*` | Shipping templates, labels, carriers, delivery promises, return address, and exceptions |
| Returns | `/seller/returns/*` | Returns overview, requests, rules, refunds, disputes, and insights |
| Performance | `/seller/performance/*` | Performance overview, late shipment, item-not-received rate, negative feedback, return rate, carrier, and regional views |
| Communication | `/seller/communication/*` | Inbox, notifications, forum, and support |
| Advertising | `/seller/advertising` | Paid placement tools |
| Analytics | `/seller/analytics/*` | Sales, traffic, conversion, search insights, reports, and the success hub |
| Governance | `/seller/governance/*` | Policies, violations, appeals, and the audit log |
| Account | `/seller/account/*` | Profile, company information, contact, users, security, notifications, policy acceptances, and health and compliance |
| Settings | `/seller/settings` | Shop-level settings |
| Docs | `/seller/docs` | Documentation inside the portal |

## The agreement behind the portal

Everything in Seller Center operates under the Selling Terms of Service (§2.3.1), including the term under which the Company collects buyer payments as your limited payment collection agent. The performance standards measured in the Performance area are stated in the Service Level Requirements (§2.3.2), and enforcement for sellers is stated in the Seller Enforcement Policy (§2.3.3). This page summarizes the Selling Terms of Service (§2.3.1), which governs.

> [!CONTACT]
> Questions about access to Seller Center or your seller account: support@aapawz.com.
> Legal notices: legal@aapawz.com.
