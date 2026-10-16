-- ============================================================================
-- 20261081 · Seller how-to library seed (§14) — 18 groups, 25 articles
--
-- WHAT WAS TRUE BEFORE THIS FILE (live-verified 2026-10-16):
--   public.seller_doc_articles = 0 rows, 0 published — the Seller U
--   library surface (seller/docs + GET /api/seller/docs) was real but
--   no how-to content had ever been authored.
--   public.seller_doc_domains = 0 rows.
--
-- HOW ARTICLES MAP TO THE 18 §14 GROUPS (the mapping this seed uses):
--   An article's group is its domain_id → public.seller_doc_domains
--   (id, tenant_id, name, slug, sort_order — the seller library's own
--   domain store). The seed creates one seller_doc_domains row per
--   §14 group and points each article at its group row. The seller
--   docs API joins seller_doc_domains for the group heading (fixed in
--   the same branch — it previously joined the Document Center's four
--   generic doc_domains, which are not these groups).
--   "Published" = the article row's status is 'published', scoped to
--   the caller's tenant — every article below is seeded published.
--
-- CONTENT RULE: every article describes only what the portal
-- actually does today (per the §14 census of the built system). Where
-- a flow is platform-mediated (activation, accrual, statements,
-- policy publishing, advertising grants), the article says so. Where
-- a capability does not exist (repricing engine, campaign manager,
-- financing, review replies), the article says that instead of
-- inventing it.
--
-- IDEMPOTENT: domains are inserted only when (tenant_id, slug) is
-- absent; articles only when (tenant_id, slug) is absent. Re-running
-- changes nothing. Tenant is the platform master tenant, the same
-- literal other seed migrations use.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. The 18 §14 groups as seller_doc_domains rows
-- ----------------------------------------------------------------------------
INSERT INTO public.seller_doc_domains (tenant_id, name, slug, sort_order)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, 'Getting Started', 'getting-started', 10
WHERE NOT EXISTS (SELECT 1 FROM public.seller_doc_domains d WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'getting-started');
INSERT INTO public.seller_doc_domains (tenant_id, name, slug, sort_order)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, 'Getting Ready to Sell', 'getting-ready-to-sell', 20
WHERE NOT EXISTS (SELECT 1 FROM public.seller_doc_domains d WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'getting-ready-to-sell');
INSERT INTO public.seller_doc_domains (tenant_id, name, slug, sort_order)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, 'Troubleshooting', 'troubleshooting', 30
WHERE NOT EXISTS (SELECT 1 FROM public.seller_doc_domains d WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'troubleshooting');
INSERT INTO public.seller_doc_domains (tenant_id, name, slug, sort_order)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, 'Order Management', 'order-management', 40
WHERE NOT EXISTS (SELECT 1 FROM public.seller_doc_domains d WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'order-management');
INSERT INTO public.seller_doc_domains (tenant_id, name, slug, sort_order)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, 'Taxes & Payments', 'taxes-and-payments', 50
WHERE NOT EXISTS (SELECT 1 FROM public.seller_doc_domains d WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'taxes-and-payments');
INSERT INTO public.seller_doc_domains (tenant_id, name, slug, sort_order)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, 'Policies & Standards', 'policies-and-standards', 60
WHERE NOT EXISTS (SELECT 1 FROM public.seller_doc_domains d WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'policies-and-standards');
INSERT INTO public.seller_doc_domains (tenant_id, name, slug, sort_order)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, 'Listing Quality', 'listing-quality', 70
WHERE NOT EXISTS (SELECT 1 FROM public.seller_doc_domains d WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'listing-quality');
INSERT INTO public.seller_doc_domains (tenant_id, name, slug, sort_order)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, 'Success Hub', 'success-hub', 80
WHERE NOT EXISTS (SELECT 1 FROM public.seller_doc_domains d WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'success-hub');
INSERT INTO public.seller_doc_domains (tenant_id, name, slug, sort_order)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, 'Incentives', 'incentives', 90
WHERE NOT EXISTS (SELECT 1 FROM public.seller_doc_domains d WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'incentives');
INSERT INTO public.seller_doc_domains (tenant_id, name, slug, sort_order)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, 'Pro Seller', 'pro-seller', 100
WHERE NOT EXISTS (SELECT 1 FROM public.seller_doc_domains d WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'pro-seller');
INSERT INTO public.seller_doc_domains (tenant_id, name, slug, sort_order)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, 'Pricing', 'pricing', 110
WHERE NOT EXISTS (SELECT 1 FROM public.seller_doc_domains d WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'pricing');
INSERT INTO public.seller_doc_domains (tenant_id, name, slug, sort_order)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, 'Promotions', 'promotions', 120
WHERE NOT EXISTS (SELECT 1 FROM public.seller_doc_domains d WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'promotions');
INSERT INTO public.seller_doc_domains (tenant_id, name, slug, sort_order)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, 'Discounts', 'discounts', 130
WHERE NOT EXISTS (SELECT 1 FROM public.seller_doc_domains d WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'discounts');
INSERT INTO public.seller_doc_domains (tenant_id, name, slug, sort_order)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, 'Reviews', 'reviews', 140
WHERE NOT EXISTS (SELECT 1 FROM public.seller_doc_domains d WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'reviews');
INSERT INTO public.seller_doc_domains (tenant_id, name, slug, sort_order)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, 'Search Insights', 'search-insights', 150
WHERE NOT EXISTS (SELECT 1 FROM public.seller_doc_domains d WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'search-insights');
INSERT INTO public.seller_doc_domains (tenant_id, name, slug, sort_order)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, 'Financing', 'financing', 160
WHERE NOT EXISTS (SELECT 1 FROM public.seller_doc_domains d WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'financing');
INSERT INTO public.seller_doc_domains (tenant_id, name, slug, sort_order)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, 'Voice of Seller', 'voice-of-seller', 170
WHERE NOT EXISTS (SELECT 1 FROM public.seller_doc_domains d WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'voice-of-seller');
INSERT INTO public.seller_doc_domains (tenant_id, name, slug, sort_order)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, 'Advertising', 'advertising', 180
WHERE NOT EXISTS (SELECT 1 FROM public.seller_doc_domains d WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'advertising');

-- ----------------------------------------------------------------------------
-- 2. Articles (status 'published'), grouped via domain_id
-- ----------------------------------------------------------------------------
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'How selling on All About Pawz works', 'how-selling-on-all-about-pawz-works', $aapawz_docs$All About Pawz is a platform-run marketplace: you apply, the platform reviews and activates your seller account, and only then does the full Seller Center open. Activation is a platform decision — finishing onboarding does not activate your account by itself.

Your account status controls what you can reach. While your application is in review (applied), you can use onboarding, messages, your account pages, and this library. When you are approved, the marketplace sections open: catalog, inventory, orders, returns, shipping, payments, pricing, promotions, analytics, and governance. If an account is suspended, access narrows to the dashboard, governance, messages, account, and docs so you can see and answer your record. A closed account keeps account, messages, and docs only.

Sections you cannot use yet are shown locked in the sidebar with the reason, rather than hidden — if a section is locked, the lock note tells you which state or grant opens it.$aapawz_docs$, 'published', 10, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'getting-started'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'how-selling-on-all-about-pawz-works');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Your first steps after approval', 'your-first-steps-after-approval', $aapawz_docs$Once your account is approved, work through these in order — each one is a real surface in this portal, and each writes to your real seller record.

1. Account → Profile, Company Info, and Contact: confirm your display name, legal name, phone, and website. Email, status, and commission are platform-controlled and read-only here.
2. Governance → Policies: read and accept every published policy. Accepting records your acceptance at the policy's current version. If the list is empty, the platform has not published a policy for you yet — there is nothing to accept.
3. Catalog → Add a listing: create your first product (Catalog → Listings → New), or bring products in bulk from Catalog → Imports.
4. Shipping → Delivery Promises: save your handling and transit times so customers see a promise you can keep.
5. Payments → Overview: check your wallet and fee standing. Earnings build up as your orders are delivered — see Taxes & Payments in this library for how accrual works.

After that, keep an eye on Governance → Audit Log: it is the running record of actions on your seller account.$aapawz_docs$, 'published', 20, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'getting-started'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'your-first-steps-after-approval');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Business verification: what to file in onboarding step 4', 'business-verification-what-to-file', $aapawz_docs$Step 4 of onboarding is the verification filing the platform reviews before your store can sell. One step carries the whole packet:

Seller type. Choose the classification that matches your business — manufacturer brand, supplier, reseller, or drop shipper. It is recorded on your seller account and shapes your review, your category permissions, and which modules you can use (for example, API access is for manufacturer brand and supplier accounts).

Legal identity and tax ID. Enter your legal business name exactly as registered and your tax ID. Only the last four digits of the tax ID are stored.

Documents. Four documents are listed: tax ID document and government identification (required), plus a resale tax certificate and business registration if you hold them. Choosing a file uploads it to private storage and records its real storage path on your verification file — the review team works from the file itself.

Brands. List the brand names you own or are authorized to sell. A name that matches the platform's brand registry becomes a pending brand authorization; the platform decides who may sell a brand, and listing under a brand opens only when that authorization is approved. Names that are not in the registry yet stay in your packet for the platform team to register.

Saving the step files a verification task for the platform's review. Approval is the platform's decision — you will see the outcome on your account and in your notifications.$aapawz_docs$, 'published', 10, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'getting-ready-to-sell'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'business-verification-what-to-file');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Bank, tax, and policy steps before your first sale', 'bank-tax-and-policy-steps', $aapawz_docs$Three more onboarding steps complete your selling setup:

Bank info (step 3). Enter the bank account for your payout record. Only the last four digits are stored; saving makes that account your default payment method on file.

Tax classifications (step 9). Your tax identity is stamped from the last four digits of your tax ID. If you attach tax documents with the step, they are filed as a tax verification task for platform review.

Policy acceptance. Policies live under Governance → Policies, not in the wizard. The platform publishes policies; you accept each one there, and your acceptance is recorded against the version you accepted. If no policies are published yet, the page is honestly empty — check back, because selling under an unaccepted current policy is not possible once one is published for your account.

Keep these current after onboarding: bank and contact changes go through Account, and address or tax-ID changes are filed from Account → Company Info as re-verification filings the platform reviews.$aapawz_docs$, 'published', 20, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'getting-ready-to-sell'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'bank-tax-and-policy-steps');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Why a page is empty — and when that is expected', 'why-a-page-is-empty', $aapawz_docs$Most Seller Center pages render your real records and nothing else, so an empty page usually means the underlying record does not exist yet — not that the page is broken. A few examples:

- Payments → Wallet is empty until earnings have accrued from a delivered order.
- Governance → Violations is empty while you have no violations on record.
- Catalog → Quality has no fix queue while you have no governed listings to score.
- This library's search only finds published articles; if a search returns nothing, try a shorter term or clear it to browse everything.

If a whole section is locked in the sidebar, the lock note names the reason — an account state (applied, suspended, closed) or a missing capability grant such as advertising. Locked sections open when that state changes; they are never opened from inside the portal by the seller.

When something looks wrong rather than empty — a record you know exists is missing, or an action fails — file it from Messages → Support. Support files a real ticket into the platform's support desk, and the conversation stays on that ticket.$aapawz_docs$, 'published', 10, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'troubleshooting'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'why-a-page-is-empty');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Working an order: acknowledge, ship, update tracking, cancel', 'working-an-order-four-actions', $aapawz_docs$Open any order from Orders → Inbox to work it. Four actions are available on the order detail page, and each writes to the order immediately:

Acknowledge — marks the order acknowledged, telling the platform (and the customer record) that you have taken the order in hand. Unshipped orders can also be acknowledged in bulk from Orders → Unshipped.

Ship — marks the order shipped. Carrier and tracking number are both required; an order cannot be marked shipped without them.

Update tracking — available on shipped orders only, to correct the carrier or tracking number after shipping.

Cancel — cancels the order and stamps the cancellation on the order record.

For shipping several orders at once, Orders → Bulk Ship buys real labels through the platform's carrier setup (Shippo or USPS) and records the tracking, carrier, and label on each order. Simulated labels are rejected — if a label purchase fails, the order is not marked shipped.$aapawz_docs$, 'published', 10, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'order-management'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'working-an-order-four-actions');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Finding your orders: inbox, unshipped, late, cancelled', 'finding-your-orders', $aapawz_docs$The Orders section is one order list seen four ways:

Inbox — every order attributed to your seller account, newest first. This is your home view for order work.

Unshipped — the orders still waiting to ship, with bulk acknowledge and bulk ship shortcuts.

Late — orders flagged late on your fulfillment record. Work this view first: late shipments feed your performance record (Performance → Late Shipment).

Cancelled — orders in a cancelled state, including ones you cancelled from the order detail page.

Orders appear in these views when they are attributed to your seller account. If an order a customer mentions does not appear here at all, raise it through Messages → Support with the customer's order details — attribution questions are a platform-side check.$aapawz_docs$, 'published', 20, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'order-management'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'finding-your-orders');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'How you get paid: wallet, accrual, statements, and payouts', 'how-you-get-paid', $aapawz_docs$Seller money moves through four records, all visible under Payments:

Wallet (Payments → Wallet) — your current seller balance record.

Accrual — earnings are calculated by the platform's accrual process from orders that are paid, delivered, and attributed to your seller account. Accrual writes your wallet balance, a payout record, and the underlying ledger entries. It is run by the platform, not by a button in this portal.

Statements (Payments → Statements) — the platform generates periodic statements from your accrued earnings. A statement appears here once it has been generated for a period; an empty list means no statement has been generated yet.

Payouts (Payments → Payouts) — each payout record carries a status (for example pending, approved, or held) decided on the platform's payments desk. Seller Center records and shows payouts; it does not itself transfer funds to your bank. Keep your bank details current in onboarding step 3 / Account so the record the platform works from is right.

If a delivered order has not appeared in your earnings, the usual reason is attribution or timing in the accrual run — ask through Messages → Support with the order number.$aapawz_docs$, 'published', 10, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'taxes-and-payments'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'how-you-get-paid');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Fees and tax documents', 'fees-and-tax-documents', $aapawz_docs$Fees (Payments → Fees) shows the fee schedules the platform has published for your tenant and account. Rates render from those published schedules — there is no generic rate card in the portal. If the page is empty, no fee schedule has been published for you yet; the schedule that applies to your sales is the one the platform publishes, and onboarding step 8 (Referral Fee Schedule) explains the schedule presented during signup.

Tax documents (Payments → Tax Docs) holds the tax documents the platform issues to you, such as year-end forms. Documents appear here when the platform issues them; an empty page means none have been issued yet — sellers cannot generate them from the portal.

Your tax identity on file is the last four digits of your tax ID (Account and onboarding step 9). If those four digits are wrong, re-file from Account → Company Info or onboarding step 9 so the platform can re-verify.$aapawz_docs$, 'published', 20, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'taxes-and-payments'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'fees-and-tax-documents');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Policies and acceptance: how the policy system works', 'policies-and-acceptance', $aapawz_docs$Governance → Policies is where platform policies reach you. The page lists the policies the platform has published for sellers. Nothing appears there until a policy is published — an empty list is the platform having nothing current for you to accept, not an error.

Accepting a policy records an acceptance against that policy's current version, with a timestamp, in your account's policy record (also visible under Account → Policy Acceptances). When a policy is updated to a new version, the new version is what you will be asked to accept.

Policies are platform-written: sellers do not draft, edit, or retire them from this portal. Questions about a policy's terms go through Messages → Support, or raise them in the seller forum if you want other sellers' experience first.$aapawz_docs$, 'published', 10, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'policies-and-standards'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'policies-and-acceptance');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Violations, appeals, and your audit log', 'violations-appeals-and-audit-log', $aapawz_docs$Governance is your record of standing with the platform:

Violations (Governance → Violations) — violations are recorded by the platform's Trust & Safety side and shown here read-only, with your account standing derived from them. Sellers cannot edit or clear a violation record.

Appeals (Governance → Appeals) — if you believe a violation is wrong, file an appeal from the appeals page. An appeal is recorded as pending for platform decision. You may have one open appeal per violation, so make the first one complete: what happened, and what you have changed.

Audit Log (Governance → Audit Log) — the trail of governance and account actions on your seller record: approvals, suspensions, violation decisions, appeal outcomes, listing reviews, and changes you make yourself in Account. If you need to reconstruct what happened to your account and when, this is the page.$aapawz_docs$, 'published', 20, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'policies-and-standards'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'violations-appeals-and-audit-log');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Reading your listing quality', 'reading-your-listing-quality', $aapawz_docs$Catalog → Quality shows how your listings measure up, from the records the platform holds:

- A health score for your catalog, when one has been recorded.
- The latest listing-quality measure from your performance snapshots.
- A fix queue built from checks over your listings, their media, and recorded insights — for example listings missing the information a complete listing carries.

Work the fix queue in order, then edit the listing from Catalog → Listings. The queue reflects your governed listings; a brand-new seller with no governed listings yet sees an honest empty state here.

If a listing is suppressed, it appears under Catalog → Suppression with the platform's reason. Suppression is a platform act — you cannot lift it from the portal. Your recourse is to fix the cause and, where you dispute it, file an appeal under Governance → Appeals.$aapawz_docs$, 'published', 10, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'listing-quality'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'reading-your-listing-quality');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Using the Success Hub', 'using-the-success-hub', $aapawz_docs$The Success Hub (under Analytics, and linked from the Success section) collects the platform's playbooks for growing on All About Pawz — restocking, pricing plays, featured placement, and program explainers.

Read a playbook's status before acting on it. Some playbooks are live guidance you can apply with the tools that exist today (listings, pricing, promotions, reports). A playbook marked "Not launched yet" describes a program the platform has not opened — its button is disabled on purpose, and there is no enrollment hidden elsewhere in the portal. When a program opens, its playbook becomes the place that launches it.

For the measurable side of growth, pair the playbooks with Analytics → Reports, which computes from your real orders, inventory, payouts, returns, and catalog records.$aapawz_docs$, 'published', 10, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'success-hub'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'using-the-success-hub');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Incentives and sales rewards', 'incentives-and-sales-rewards', $aapawz_docs$Seller incentives on this platform are published, not promised. Two places show what actually applies to you:

Payments → Fees — incentive and program rates, when the platform publishes them, appear here as fee schedule rows for your tenant and account.

Advertising → Sales Rewards — this page brings together the advertising-type fee schedules published for you and the count of your promotions. If it is empty, no rewards schedule has been published for your account.

There is no separate rewards wallet or claim action in Seller Center. If a program was described to you off-platform and nothing shows in either place, ask the platform team through Messages → Support to publish the schedule — once published, it renders here from the real record.$aapawz_docs$, 'published', 10, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'incentives'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'incentives-and-sales-rewards');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Pro Seller: what Pro status is and where it shows', 'pro-seller-status', $aapawz_docs$Pro status is a capability grant on your seller account, recorded by the platform (with a tier and a start date) — it is not something you switch on from the portal.

Where it matters:
- Category permissions (Catalog → Categories) can mark a category as requiring Pro. You may list in a Pro category only while your Pro grant is active.
- Your standing shows on your account record; Account → Subscriptions is where your program standing is presented.

Where you see it: your shell and account pages read the same capability record the category gate enforces, so what the portal shows is what the gate will apply. If you believe your Pro standing is wrong, raise it through Messages → Support — grant changes are platform-side.$aapawz_docs$, 'published', 10, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'pro-seller'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'pro-seller-status');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Setting and changing prices', 'setting-and-changing-prices', $aapawz_docs$A listing's price is a price record attached to the listing — changing a price writes a new current price for that listing.

To change prices one by one, edit the listing from Catalog → Listings.

To change many at once, use Pricing → Bulk Editor: it loads your listings, you edit the prices that change, and saving writes each changed price to its listing. This is the fastest accurate way to reprice a catalog before a sale event.

Pricing → Overview brings the picture together: your pricing strategies and automatic-pricing rules on file, your promotions, and your product count, each read from its real store.

Check your work on the listing itself or in the bulk editor after saving — the storefront sells at the listing's current price record.$aapawz_docs$, 'published', 10, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'pricing'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'setting-and-changing-prices');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Automatic pricing rules: what they do today', 'automatic-pricing-rules-today', $aapawz_docs$Pricing → Rules lets you create and delete automatic pricing (repricer) rules for your account, and the rules you create are stored on your record.

Be exact about what that means today: no repricing engine runs those rules yet. A stored rule does not change any price by itself, and your prices will not move until you change them. Rules are worth recording if you want your intended strategy on file for when the engine opens — but for any price that must change now, use Pricing → Bulk Editor or edit the listing, and verify the new price on the listing.

The separate AutoPrice playbook in the Success Hub is marked "Not launched yet" for the same reason.$aapawz_docs$, 'published', 20, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'pricing'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'automatic-pricing-rules-today');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Promotions on the platform today', 'promotions-on-the-platform-today', $aapawz_docs$Promotions in Seller Center (Promotions → Pricing, and Pricing → Promotions) list the platform's promotion records. Promotions are created and published by the platform — there is no seller-side promotion builder in the portal today, and the list does not pretend the promotions shown were created by you.

What you can do here:
- See the promotions currently published, including sale events your products may sell under.
- Combine promotions with your own pricing work: your lever is the listing price, set in Pricing → Bulk Editor or on the listing.
- Record your interest in deals and promotion placement in onboarding step 5 (changeable later in Account → Markets & Favorites) so the platform knows which events you want in.

If you want a promotion run for your products, propose it through Messages → Support — if the platform publishes it, it appears in this list.$aapawz_docs$, 'published', 10, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'promotions'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'promotions-on-the-platform-today');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Planning around sale events', 'planning-around-sale-events', $aapawz_docs$When the platform publishes a sale event or promotion that covers your products, the sequence that works is:

1. Check the promotion in Promotions → Pricing so you know the event and its window.
2. Set your event prices ahead of time in Pricing → Bulk Editor, and confirm them on the listings.
3. Make sure stock and shipping promises are realistic for event volume: review Inventory and Shipping → Delivery Promises.
4. After the event, read the result in Analytics → Reports (orders and sales compute from your real order records) and restore regular prices in the bulk editor.

Your featured-placement preferences (Account → Markets & Favorites) include a deals and promotions interest — keeping it current tells the platform you want consideration for future events. It records a preference; placement itself is decided by the platform on merit, ratings, and fulfillment performance.$aapawz_docs$, 'published', 20, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'promotions'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'planning-around-sale-events');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Discounts, coupons, and sale pricing', 'discounts-coupons-and-sale-pricing', $aapawz_docs$Discounts in this portal are views over the same platform promotion records you see under Promotions. Pricing → Discounts and Promotions → Discounts present the discount and deal records the platform has published; coupon-style offers are platform-issued.

Three honest rules of the road:
- Sellers do not mint coupons or discount codes from Seller Center today.
- Your discount lever is your listing price — lower it for an event with Pricing → Bulk Editor, and raise it back after.
- A discount you cannot find in these views has not been published, whatever was discussed off-platform. Ask the platform team through Messages → Support to publish it, and it will render here from the real record.$aapawz_docs$, 'published', 10, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'discounts'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'discounts-coupons-and-sale-pricing');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Reviews and customer feedback', 'reviews-and-customer-feedback', $aapawz_docs$Customers review products on the storefront product pages. Those reviews belong to the product record and are part of how shoppers judge a listing.

Inside Seller Center there is no review inbox and no reply tool today — you cannot answer a review from the portal, and any page suggesting otherwise would be pretending. What the portal does show is the effect of feedback on your standing: Performance → Negative Feedback tracks the negative-feedback measure the platform computes for your account, when it has been computed.

The practical loop available to you: keep listing information accurate (Catalog → Quality's fix queue), ship what you promised (Shipping → Delivery Promises), and handle problems early through your orders. If a review contains something that violates platform policy, report it through Messages → Support with the product and the review text.$aapawz_docs$, 'published', 10, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'reviews'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'reviews-and-customer-feedback');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Search insights: what is (and isn''t) measured', 'search-insights-what-is-measured', $aapawz_docs$Shop search on All About Pawz runs through the storefront's external search service, and search performance is not recorded into the seller analytics store. Analytics → Search Insights therefore shows an honest empty state rather than invented numbers: there are no impressions, click-through, or keyword rankings for your listings in this portal today.

What still decides whether shoppers find you is the listing itself: an accurate product title that names what the item is, the right category (Catalog → Categories shows the categories you are permitted to sell in), and complete listing information (Catalog → Quality flags gaps). Treat those as your search tools until the platform connects a search measurement source — when it does, this page is where the facts will land.$aapawz_docs$, 'published', 10, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'search-insights'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'search-insights-what-is-measured');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Financing: what exists today', 'financing-what-exists-today', $aapawz_docs$Seller Center offers no financing product today: no working-capital advances, no credit lines, and no application for either anywhere in the portal. Any page or playbook implying a financing offer should be read as not launched.

Your money flow on the platform is the payments system described in Taxes & Payments: earnings accrue from paid, delivered, attributed orders into your wallet record, statements are generated by the platform, and payout records carry the platform's decision. Plan cash flow around that cycle — accrual follows delivery, and statement and payout timing are platform-run.

If financing is announced for sellers in the future, it will appear as a real surface with real records, not as a form over an empty store.$aapawz_docs$, 'published', 10, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'financing'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'financing-what-exists-today');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Voice of Seller: the feedback channels that exist', 'voice-of-seller-channels-that-exist', $aapawz_docs$There is no separate Voice of Seller form in this library yet. The feedback channels that genuinely reach the platform today are:

The seller forum (Messages → Forum) — tenant-shared discussion with other sellers: questions, experience, and product feedback the community and the platform team can see. Start a thread from Forum → New.

Seller Support (Messages → Support) — files a real ticket into the platform's support desk. Use it when your feedback needs an owner and an answer: a policy that does not work, a page that misleads, a program you need. The conversation stays on the ticket.

Messages → Inbox — direct platform messages to your seller account; replies write back onto the same thread.

Say which surface you are talking about and what you tried to do — feedback with a page name and a concrete example is the kind that changes the platform.$aapawz_docs$, 'published', 10, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'voice-of-seller'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'voice-of-seller-channels-that-exist');
INSERT INTO public.seller_doc_articles (tenant_id, domain_id, title, slug, body, status, sort_order, updated_at)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, d.id, 'Advertising: the capability grant is the connection', 'advertising-the-capability-grant', $aapawz_docs$Advertising on All About Pawz is granted, not connected. There is no third-party ad account to link: Advertising → Connect reads the advertising capability on your seller account, and that grant IS your connection state.

If you do not hold the grant, Advertising stays locked with that reason, and there is no enrollment form in the portal that changes it — grants are platform decisions. Ask for the grant through Messages → Support if advertising was part of your agreement.

If you hold the grant, Advertising → Business is your advertising home. Be clear-eyed about scope today: there is no campaign builder or campaign manager in Seller Center — no surface exists to create, budget, or manage a campaign, and the Create Campaign quick actions lead back to the advertising home. Advertising → SEM shows sponsored-search measures for your account when the platform has computed them; when it has not, the page is honestly empty.$aapawz_docs$, 'published', 10, now()
FROM public.seller_doc_domains d
WHERE d.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND d.slug = 'advertising'
  AND NOT EXISTS (SELECT 1 FROM public.seller_doc_articles a WHERE a.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid AND a.slug = 'advertising-the-capability-grant');
