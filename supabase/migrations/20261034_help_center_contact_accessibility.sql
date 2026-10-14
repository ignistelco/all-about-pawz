-- 20261034 — Help Center catalog: Contact Us + Website Accessibility articles.
--
-- Sunny's ruling (2026-10-13): Accessibility and Contact Us stop living as
-- standalone pages / a policy-catalog detour and become cataloged content
-- INSIDE the Help Center (doc domain 3 "Help Centers" → section 3.1 "Public
-- Website Help", whose tree already carries 3.1.4 Accessibility and
-- 3.1.6 Contact). The standalone /contact and /accessibility URLs redirect
-- to these articles (next.config.ts).
--
-- Content is REAL only: the accessibility text is the store's existing
-- accessibility commitment (LEGAL_DOCUMENTS "Accessibility — Accessibility
-- commitment and assistance information") carried with the store's real
-- assistance contacts; the contact text is the /contact page's own
-- essentials block (address, phone, email, hours). No invented claims.
-- The contact article's message form is the site's existing ContactForm
-- (POST /api/cms/messages), rendered by the Help Center under this article.

-- Website Accessibility — section 3.1.4 "Accessibility" (ea0a1b0b-…)
insert into public.doc_articles
  (tenant_id, section_id, number, title, slug, audience_slug, content_type,
   status, body, keywords, sort, published_at)
select
  'b2a3b20c-9816-5518-92db-f9395c063acd',
  'ea0a1b0b-28ea-4545-8a57-8adaf2e2d882',
  '3.1.4',
  'Website Accessibility',
  'website-accessibility',
  'buyer',
  'article',
  'published',
  $body$All About Pawz is committed to making our website and our salon easy for every pet parent to use. This page is our accessibility commitment, and it explains how to get assistance if anything on this site is hard to use.

## If you need help using this website

If you have difficulty viewing or navigating any part of aapawz.com, or notice any content, feature, or functionality that you believe is not fully accessible, please contact us and we will help you get the same information, or complete the same task, another way — by phone or in person at the salon.

- **Phone:** 901-722-1114
- **Email:** help@aapawz.com
- **Visit:** 699 Waring Rd, Memphis, TN 38122

## Booking another way

You never have to book online. Call us at **901-722-1114** or visit the salon and our team will book your appointment, answer questions about services and prices, and help with orders in person.$body$,
  'accessibility, website accessibility, assistance, help using the website',
  10,
  now()
where not exists (
  select 1 from public.doc_articles
  where tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'
    and slug = 'website-accessibility'
);

-- Contact Us — section 3.1.6 "Contact" (029c8dfe-…)
insert into public.doc_articles
  (tenant_id, section_id, number, title, slug, audience_slug, content_type,
   status, body, keywords, sort, published_at)
select
  'b2a3b20c-9816-5518-92db-f9395c063acd',
  '029c8dfe-382c-4cec-a2e2-e68f1e2e64b9',
  '3.1.6',
  'Contact Us',
  'contact-us',
  'buyer',
  'article',
  'published',
  $body$Questions about a service, a coat type, or which package suits your pup best? Reach out — a real member of our team answers every message, and we typically reply within one business day.

## Visit us

699 Waring Rd
Memphis, TN 38122

## Call us

901-722-1114

## Email us

booking@aapawz.com

## Hours

- **Tuesday – Saturday:** 9am – 6pm
- **Sunday:** 10am – 4pm
- **Monday:** Closed

## Send us a message

Use the form below and we'll be in touch personally.$body$,
  'contact, phone, email, address, hours, directions, message',
  10,
  now()
where not exists (
  select 1 from public.doc_articles
  where tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'
    and slug = 'contact-us'
);
