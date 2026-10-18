---
number: "2.9.22"
title: "CAN-SPAM Commercial Email"
slug: "can-spam-commercial-email"
audience: "admin"
template: "A"
content_type: "policy"
seller_policy: null
origin: "rebuild"
source: "2-legal-policies/2.9-regulatory/2-9-22-can-spam-commercial-email.md"
---

# CAN-SPAM Commercial Email

**Effective Date:** October 15, 2026
**Version:** 1.0
**Applies to:** The Company, and all Sellers who send commercial email through the Platform.

## Article 1 — Introduction and Scope

**1.1** This document states the Company's compliance position on commercial email under the CAN-SPAM Act. It states the law that governs commercial email, the duty the Company bears under that law, the template, suppression, and sending controls the Company maintains, the records the Company keeps, and the role responsible for each control. It is addressed to regulators and to internal readers.

**1.2** The instrument that states the Company's communication commitments to Users is the Marketing Communications Policy (§2.1.11). This document is the regulatory basis beneath that instrument for email: it states the elements each commercial message shall carry, whose opt-out governs a message sent on another's behalf, and the condition a sending facility shall satisfy before commercial content is sent through it. Transactional and relationship messages are outside the scope of this document except as the primary-purpose rule in clause 3.3 provides.

**1.3** This document does not create a private right of action beyond a right conferred by the law it cites, as Article 7 provides. If a provision of this document conflicts with the Terms of Use (§2.1.1), this document controls for the subject it governs.

## Article 2 — Definitions

**2.1** The definitions in the Terms of Use (§2.1.1) are incorporated into this document by reference and apply to this document. This article defines only the additional terms used in this document, in alphabetical order.

**2.2** **Commercial Email** — an email message whose primary purpose is the commercial advertisement or promotion of a product or service, as the CAN-SPAM Act defines the category.

**2.3** **Sender** — the person or business on whose behalf a Commercial Email is sent and whose product or service the message promotes, as the CAN-SPAM Act determines sender identity.

**2.4** **Suppression List** — the record of email addresses to which a Commercial Email shall not be sent, maintained under clause 5.2.

**2.5** **Transactional Message** — an email message whose primary purpose is transactional or relates to an existing relationship, including an order confirmation, a shipping notice, and an account-security alert.

## Article 3 — The Regulatory Framework

**3.1** The CAN-SPAM Act (15 U.S.C. §§ 7701–7713) and the Federal Trade Commission's rule under it require each Commercial Email to carry each of the following:

(a) **Accurate header information.** The From, To, and Reply-To fields and the routing information shall not be materially false or misleading, and the From identity shall identify the actual Sender.

(b) **A non-deceptive subject line.** The subject line shall not mislead the recipient about the contents or subject matter of the message. A subject line that describes a transactional message on a promotional message fails this requirement.

(c) **Identification as an advertisement**, where applicable, in a clear and conspicuous manner, so that the recipient may tell the message is an advertisement without opening it.

(d) **A valid physical postal address** of the Sender — a street address, or a registered post office box or commercial mail receiving agency address — stated in each message.

(e) **A clear and conspicuous opt-out mechanism** — a functional return email address or an internet-based one-click mechanism — that remains operable for at least thirty (30) days after the message is sent. A mechanism that does not function is equivalent to no mechanism.

(f) **Honoring of opt-outs.** An opt-out is honored within ten (10) business days, without a fee, without requiring the recipient to visit more than one page, and without requiring information beyond the recipient's email address. The Company's standard in clause 5.2 is honoring within twenty-four (24) hours; the statutory period is a ceiling, not a service standard.

**3.2** The opt-out duty attaches to the Sender on whose behalf the message was sent. Where the Company sends a campaign on a Seller's behalf, the Company maintains the Suppression List and applies it to that Seller's campaigns; the Seller shall not restore an address the Company has suppressed, and the Company shall not disregard a suppression that belongs to the Seller's program.

**3.3** A Transactional Message is not Commercial Email and does not require the elements in clause 3.1. A message with dual purposes is classified by its primary purpose, assessed on the message the recipient receives: a confirmation whose principal content is a promotion is Commercial Email, with the full clause 3.1 apparatus. Promotional content is not routed through a transactional template to avoid that classification.

**3.4** State commercial-email and anti-spam provisions supplement the federal standard, and the private right of action varies by state. The baseline in clause 3.1 satisfies the federal standard; campaign practices are reviewed against state law in the review cycle the Regulatory Change Management (§2.9.29) statement governs.

## Article 4 — Duties of the Company and Sellers

**4.1** The Company shall not send a Commercial Email through a sending facility unless the controls in Article 5 are in operation for that facility. A facility that cannot process an opt-out shall not carry commercial content; until the Article 5 controls exist for a facility, that facility carries Transactional Messages only.

**4.2** A Seller's commercial campaigns are sent through Platform tooling or not at all. A Seller shall not export Buyer email addresses for an external campaign, and shall not send Commercial Email to an address obtained through the Platform through an external service. The export of an address is a violation of the data-use duties in the Data Privacy Posture (§2.9.18) statement independent of this document, and the suppression in clause 3.2 follows the address, not the sending facility.

## Article 5 — Controls the Company Maintains

**5.1 Template control.** Each commercial template carries, as structural elements the editor cannot remove: the postal address block clause 3.1(d) requires; the one-click unsubscribe facility clause 3.1(e) requires, together with the List-Unsubscribe header in both its mailto and https forms, so that mailbox providers present a native unsubscribe; and the advertisement identification clause 3.1(c) requires where applicable. The sending facility validates each element at send time; a campaign missing an element is not sent. Compliance is a property of the facility, not a matter of the sender's recollection.

**5.2 Suppression.** A single Platform Suppression List records each opt-out: the address, the time, the source campaign or facility, and the scope, whether program-specific or Platform-wide. An opt-out suppresses the address within the period clause 3.1(f) states, and the Company's standard is twenty-four (24) hours. The list is checked at the time of each commercial send against the live list. An address leaves the list only on the address holder's affirmative opt-in; an address is not restored at a Seller's request.

**5.3 Sender identity.** A Seller campaign sent through Platform tooling is sent from the Company's authenticated sending identity, with SPF, DKIM, and DMARC aligned, and with the Seller identified in the content of the message. On those facts the Company is the Sender of record for header purposes and the Company's Suppression List governs. A message sent from an unauthenticated external service is not a message sent through the Platform, whatever its content states.

**5.4 List hygiene.** A hard bounce suppresses the address from every further commercial send. A spam complaint suppresses the address immediately and is investigated, including whether consent for the send was valid and whether an opt-out was honored. A purchased, rented, or scraped address list is prohibited; no commercial send is made to such a list, and a vendor's representation that a list is opt-in is not a substitute for the recipients' own consent.

## Article 6 — Records and Responsible Roles

**6.1** The Company keeps: (a) the Suppression List and each suppression event, retained as clause 6.2 provides; (b) each commercial template as approved, with the validation result for each send; and (c) bounce and complaint records and the investigation of each complaint. Each record is retained as the Regulatory Record Retention (§2.9.28) statement provides.

**6.2** A suppression record is retained for as long as the address remains in the Company's systems, because the suppression has effect for as long as a send to the address remains possible. The marketing function is responsible for template control and list hygiene. The messaging operations function is responsible for suppression and sender identity. The Legal function is responsible for the statement of the law in Article 3. Questions about a commercial message from a recipient are addressed to support@aapawz.com; legal notices concerning commercial email are addressed to legal@aapawz.com.

## Article 7 — Liability

**7.1 No private right.** This document states the Company's compliance position. It does not create a private right of action, a claim, or a remedy beyond a right, claim, or remedy conferred by the law this document cites. A person's rights under that law are as that law provides.

**7.2 Statutory liability preserved.** Nothing in this document limits liability imposed on the Company, a Seller, or any other person by applicable law, including the per-violation penalties the CAN-SPAM Act provides as adjusted, and nothing in this document limits a regulator's authority to enforce that law.

**7.3 Exclusion of certain damages.** To the fullest extent permitted by law, and except for a penalty imposed by applicable law, the Company is not liable for indirect, incidental, special, punitive, or consequential damages, or for lost profits, lost revenue, or loss of goodwill, arising out of or relating to this document.

## Article 8 — Indemnification

**8.1 Position.** This document does not create an indemnification obligation. Indemnification obligations, where they exist, arise under the governing document for the relationship — for a Seller, the Selling Terms of Service (§2.3.1) — and are governed by that document.

**8.2 Regulatory costs.** Where a Seller's breach of a governing document or violation of law in the subject area of this document — including a deceptive subject line, a send to a suppressed address, or a send to an exported address — causes the Company to incur a penalty or another cost that the governing document allocates to the Seller, the Seller shall bear that cost as the governing document provides.

**8.3 Survival.** This article survives the replacement or withdrawal of this document, for conduct that occurred while this document was in effect.

## Article 9 — Enforcement and Appeals

**9.1 Regulatory cooperation.** The Company shall cooperate with a lawful inquiry, examination, or order of the Federal Trade Commission, a state attorney general, or other regulator with authority over the subject of this document, and shall produce the records Article 6 requires within the period the lawful request specifies or, where no period is specified, promptly. Legal process and regulator correspondence concerning this document are addressed to legal@aapawz.com.

**9.2 Internal escalation.** A commercial send made without an element clause 3.1 requires, or to an address on the Suppression List, shall be escalated on the day of discovery to the messaging operations function and to the Legal function at legal@aapawz.com, and shall be recorded as a compliance incident under the Regulatory Change Management (§2.9.29) statement.

**9.3 Measures.** Sending Commercial Email without an element clause 3.1 requires results in suspension of the campaign and the further measures the governing document provides. Exporting Buyer email addresses for an external campaign is addressed as data misuse under the Data Privacy Posture (§2.9.18) statement, with suspension of data access up to and including termination, independent of the analysis under this document. Sending Commercial Email through an external service to an address obtained through the Platform, to avoid the Suppression List, is addressed under both this document and the Data Privacy Posture (§2.9.18) statement.

**9.4 Appeal.** A Seller or other participant may appeal a measure the Company takes under this article by written notice to legal@aapawz.com within thirty (30) days of the measure, stating the grounds and attaching the records relied on. The appeal is decided by a person who did not make the original decision. The Company's decision on appeal is final. A measure remains in effect during an appeal unless the Company directs otherwise in writing.

**9.5 No waiver by delay.** The Company's delay in acting on a violation is not a waiver of the violation or of any later violation of the same kind.

## Article 10 — Term and Termination

**10.1 Currency.** This document takes effect on the Effective Date stated in the caption and remains in effect until amended or replaced under Article 12. The Company shall review this document at least annually, and promptly upon an amendment of the CAN-SPAM Act or its implementing rule, under the Regulatory Change Management (§2.9.29) statement.

**10.2 Effect of replacement.** Amendment or replacement does not affect a duty that accrued before the amendment or replacement, a suppression or another record retained under the Regulatory Record Retention (§2.9.28) statement, or liability imposed by applicable law.

**10.3 Survival.** The Definitions, Records, Liability, Indemnification, Dispute Resolution, and General Provisions articles survive the replacement or withdrawal of this document.

## Article 11 — Dispute Resolution

**11.1** Any dispute arising out of or relating to this document, or to the relationship it governs, is governed by the Dispute Resolution Policy (§2.1.36), which is incorporated into this document by reference.

## Article 12 — General Provisions

**12.1 Amendments.** The Company may amend this document by posting the amended document in the Document Center. An amendment takes effect on the date stated in the amended document; where an amendment responds to a change in law, the amendment takes effect no later than the date the law requires compliance. The Company shall give notice of a material amendment to Sellers at the email address in the Account, and an amendment to the Marketing Communications Policy (§2.1.11) is made as that document provides.

**12.2 Notices.** Legal notices under this document shall be sent to legal@aapawz.com. Operational notices and all other communications shall be sent to support@aapawz.com. A notice to the Company is effective when the Company acknowledges receipt or, for email, one business day after sending, whichever is earlier.

**12.3 Governing law.** This document is governed by the laws of the State of Tennessee, without regard to its conflict-of-laws rules. Subject to the Dispute Resolution Policy (§2.1.36), any proceeding arising out of this document shall be brought in the state or federal courts located in Shelby County, Tennessee, and the parties consent to personal jurisdiction there.

**12.4 Severability.** If any provision of this document is held unenforceable, the provision shall be enforced to the fullest extent permitted, and the remaining provisions continue in full effect.

**12.5 Entire statement.** This document, together with the documents it incorporates by reference, is the Company's entire statement of its compliance position for the subject it governs and supersedes every prior statement on that subject. The Marketing Communications Policy (§2.1.11) remains the operative statement of the Company's communication commitments to Users.

**12.6 Assignment.** The Company may assign this document to an affiliate or in connection with a sale of all or part of its business, on notice through the Document Center. No other assignment of a duty stated in this document is effective.

**12.7 Waiver.** A waiver of any provision of this document is effective only in writing and only for the instance stated. No waiver is a waiver of any other provision or instance.

**12.8 Interpretation.** Headings are for convenience only. "Including" means "including without limitation." This document shall not be construed against a party as its drafter. The English-language text controls over any translation.
