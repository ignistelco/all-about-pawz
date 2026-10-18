---
number: "2.9.21"
title: "TCPA / SMS Consent"
slug: "tcpa-sms-consent"
audience: "admin"
template: "A"
content_type: "policy"
seller_policy: null
origin: "rebuild"
source: "2-legal-policies/2.9-regulatory/2-9-21-tcpa-sms-consent.md"
---

# TCPA / SMS Consent

**Effective Date:** October 15, 2026
**Version:** 1.0
**Applies to:** The Company, and all Sellers who send text messages through the Platform.

## Article 1 — Introduction and Scope

**1.1** This document states the Company's compliance position on consent for text messaging under the Telephone Consumer Protection Act. It states the law that governs text programs, the duty the Company bears under that law, the consent, revocation, and sending controls the Company maintains, the records the Company keeps, and the role responsible for each control. It is addressed to regulators and to internal readers.

**1.2** The instrument that states the terms of each text program to its recipients is the Text Message Program Terms (§2.1.10). This document is the regulatory basis beneath that instrument: it states the consent tier each message category requires, and the conditions a program shall satisfy before a message is sent. In any conflict between this document and the Text Message Program Terms (§2.1.10) on a term owed to a recipient, the Text Message Program Terms (§2.1.10) controls.

**1.3** This document does not create a private right of action beyond a right conferred by the law it cites, as Article 7 provides. The Telephone Consumer Protection Act confers a private right of action of its own; Article 7 preserves that right and creates no additional right. If a provision of this document conflicts with the Terms of Use (§2.1.1), this document controls for the subject it governs.

## Article 2 — Definitions

**2.1** The definitions in the Terms of Use (§2.1.1) are incorporated into this document by reference and apply to this document. This article defines only the additional terms used in this document, in alphabetical order.

**2.2** **Consent Record** — the record of a consent captured under clause 5.1, stating the telephone number, the time of capture, the source of the capture, the version of the disclosure text presented, the sender identity disclosed, and the frequency disclosed.

**2.3** **Informational Message** — a text message whose purpose is to report on a transaction or an appointment, including an order update, a shipping notification, and an appointment reminder, and that contains no promotional content.

**2.4** **Marketing Message** — a text message whose purpose is to encourage the purchase of Products or Services. A message that combines an informational purpose with promotional content is a Marketing Message.

**2.5** **Program** — a text messaging program identified by a registered sender identity, approved message templates, and a stated frequency, as the Text Message Program Terms (§2.1.10) records.

**2.6** **Suppression List** — the record of telephone numbers to which a Marketing Message shall not be sent, maintained under clause 5.3.

## Article 3 — The Regulatory Framework

**3.1** The Telephone Consumer Protection Act (47 U.S.C. § 227) and the rules of the Federal Communications Commission (47 C.F.R. § 64.1200) state the federal standard:

(a) A Marketing Message sent by an automatic telephone dialing system or with prerecorded voice requires the recipient's prior express written consent: an agreement, which an electronic signature satisfies, that states clearly and conspicuously that the recipient authorizes Marketing Messages, identifies the sender, states that automated means are used where applicable, states the frequency or that frequency varies, and states that consent is not a condition of purchase. Consent that omits an element of this clause is not valid consent for a Marketing Message.

(b) An Informational Message requires the recipient's prior express consent, which the recipient's provision of the telephone number in connection with the transaction satisfies, without the written-agreement formalities of paragraph (a). The informational category is narrow: a message that adds promotional content to an order update is a Marketing Message and requires the consent in paragraph (a).

(c) Each marketing Program shall provide a clear opt-out mechanism, on the reply-STOP convention, and an opt-out request shall be honored promptly. The statutory outer limit is ten (10) business days; the Company's standard in clause 5.3 is same-day honoring.

**3.2** The consent requirement in clause 3.1 is not displaced by the vacatur of the Federal Communications Commission's one-to-one consent rule by the Eleventh Circuit in January 2025 (*Insurance Marketing Coalition v. FCC*). The prior-express-written-consent requirement, with clear disclosure of the sender that messages, remains in force. A consent flow under this document identifies the sender precisely and does not rest on the vacated rule.

**3.3** State telemarketing-text laws, including the laws of Florida, Oklahoma, and Washington, impose additional duties, including sending-hour restrictions stricter than the federal standard and private rights of action with per-violation statutory damages. The Company applies the strictest applicable state rule to each recipient, determined by the recipient's area code and known address.

**3.4** A violation of the Telephone Consumer Protection Act carries statutory damages of five hundred dollars ($500) for each message, increased to one thousand five hundred dollars ($1,500) for each message sent willfully or knowingly. In proceedings under the Act, the sender bears the burden of proving consent. The proof is the Consent Record; a send without a Consent Record is a send the Company cannot defend.

## Article 4 — Duties of the Company and Sellers

**4.1** The Company shall not send a Marketing Message to a telephone number unless a Consent Record for that number, for the sending Program, exists and the number is not on the Suppression List. No Marketing Message is sent before the controls in Article 5 are in operation for the Program.

**4.2** A Seller that sends text messages through Platform tooling sends under the Company's Consent Records and Suppression List; the Seller does not maintain a parallel consent record. A Seller shall not import a third-party telephone list into Platform messaging, shall not send a text message to a Buyer outside a consented Program, and shall not send a Marketing Message through an external service to a number obtained through the Platform. Telephone numbers obtained through the Platform are subject to the data-use duties in the Data Privacy Posture (§2.9.18) statement in addition to this document.

**4.3** A support or conversational message — a reply in a conversation the Buyer initiated through the support channel — is sent on the basis of that initiation. Such a message shall contain no promotional content, and a Buyer who directs the Company to stop texting, in any words, is suppressed from further outbound text messages immediately, whether or not a support matter remains open.

## Article 5 — Controls the Company Maintains

**5.1 Consent capture.** Each marketing consent is captured as a Consent Record before the first Marketing Message is sent to the number. The Consent Record is not edited; a later consent supersedes an earlier record by a new record. A consent capture separates marketing consent from transactional necessity: the marketing election is presented on its own, is not selected by default, and carries the full disclosure clause 3.1(a) requires. A pre-selected consent election does not satisfy this control.

**5.2 Program identification.** Each Program carries a registered sender identity, approved message templates, and a stated frequency, recorded as the Text Message Program Terms (§2.1.10) provides. A message that does not conform to the Program's approved templates is not sent. This control holds each Program within its consent tier and prevents an Informational Message from acquiring promotional content in composition.

**5.3 Revocation and suppression.** The keywords STOP, QUIT, CANCEL, END, and UNSUBSCRIBE, and each equivalent keyword applicable state law recognizes, suppress the number across every marketing Program immediately on receipt. Suppression is by number, not by Program: a revocation given to one Program suppresses every marketing Program. An Informational Message concerning a live transaction continues only where the recipient holds a live transaction and has not revoked consent for transactional messages. The Suppression List is checked before each send; a revocation received minutes before a scheduled send suppresses that send.

**5.4 Sending hours.** A Marketing Message is sent only between 8:00 a.m. and 9:00 p.m. in the recipient's local time, or within a stricter window where the law of the recipient's state provides one. The sending control determines the recipient's time zone from the area code and the known address before the send, and applies the most restrictive determination where the time zone is ambiguous.

## Article 6 — Records and Responsible Roles

**6.1** The Company keeps: (a) each Consent Record; (b) the Suppression List and each suppression event, with its time and source; (c) each Program's sender identity, templates, and stated frequency, with each revision; and (d) each send record sufficient to match a sent message to the Consent Record and the suppression check that authorized it. Each record is retained as the Regulatory Record Retention (§2.9.28) statement provides; Consent Records are retained for five (5) years under that schedule.

**6.2** The marketing function is responsible for consent capture and Program identification. The messaging operations function is responsible for suppression and sending-hour controls. The Legal function is responsible for the statement of the law in Article 3. Questions about a text program from a recipient are addressed to support@aapawz.com; legal notices concerning a text program are addressed to legal@aapawz.com.

## Article 7 — Liability

**7.1 No private right beyond the statute.** This document states the Company's compliance position. It does not create a private right of action, a claim, or a remedy beyond a right, claim, or remedy conferred by the law this document cites. The private right of action the Telephone Consumer Protection Act confers, and the statutory damages stated in clause 3.4, are as that Act provides.

**7.2 Statutory liability preserved.** Nothing in this document limits liability imposed on the Company, a Seller, or any other person by applicable law, and nothing in this document limits a regulator's authority to enforce that law.

**7.3 Exclusion of certain damages.** To the fullest extent permitted by law, and except for statutory damages imposed by applicable law, the Company is not liable for indirect, incidental, special, punitive, or consequential damages, or for lost profits, lost revenue, or loss of goodwill, arising out of or relating to this document.

## Article 8 — Indemnification

**8.1 Position.** This document does not create an indemnification obligation. Indemnification obligations, where they exist, arise under the governing document for the relationship — for a Seller, the Selling Terms of Service (§2.3.1) — and are governed by that document.

**8.2 Regulatory costs.** Where a Seller's breach of a governing document or violation of law in the subject area of this document — including a send to a number obtained through the Platform without consent — causes the Company to incur statutory damages, a penalty, or another cost that the governing document allocates to the Seller, the Seller shall bear that cost as the governing document provides.

**8.3 Survival.** This article survives the replacement or withdrawal of this document, for conduct that occurred while this document was in effect.

## Article 9 — Enforcement and Appeals

**9.1 Regulatory cooperation.** The Company shall cooperate with a lawful inquiry, examination, or order of the Federal Communications Commission, a state attorney general, or other regulator with authority over the subject of this document, and shall produce the records Article 6 requires within the period the lawful request specifies or, where no period is specified, promptly. Legal process and regulator correspondence concerning this document are addressed to legal@aapawz.com.

**9.2 Internal escalation.** A send without a matching Consent Record, a send to a suppressed number, or a send outside the hours in clause 5.4 shall be escalated on the day of discovery to the messaging operations function and to the Legal function at legal@aapawz.com, and shall be recorded as a compliance incident under the Regulatory Change Management (§2.9.29) statement. Severity is assessed for each message sent, not for the campaign as a whole.

**9.3 Measures.** Sending a text message without the consent tier Article 3 requires results in immediate suspension of the Program or of the Seller's messaging access, as the governing document provides. Importing an external telephone list into Platform messaging, sending to a number that has revoked consent, or sending a Marketing Message before the Article 5 controls are in operation for the Program is addressed as a deliberate bypass of the consent system, without a cure period. A gap in Consent Records found on review is remediated by re-permissioning: the affected numbers are suppressed until fresh, compliant consent is captured, and no further Marketing Message is sent to an affected number in the interim.

**9.4 Appeal.** A Seller or other participant may appeal a measure the Company takes under this article by written notice to legal@aapawz.com within thirty (30) days of the measure, stating the grounds and attaching the records relied on. The appeal is decided by a person who did not make the original decision. The Company's decision on appeal is final. A measure remains in effect during an appeal unless the Company directs otherwise in writing.

**9.5 No waiver by delay.** The Company's delay in acting on a violation is not a waiver of the violation or of any later violation of the same kind.

## Article 10 — Term and Termination

**10.1 Currency.** This document takes effect on the Effective Date stated in the caption and remains in effect until amended or replaced under Article 12. The Company shall review this document at least annually, and promptly upon a change in the Telephone Consumer Protection Act, in the rules of the Federal Communications Commission, or in a state telemarketing-text law affecting the Platform, under the Regulatory Change Management (§2.9.29) statement.

**10.2 Effect of replacement.** Amendment or replacement does not affect a duty that accrued before the amendment or replacement, a Consent Record or suppression retained under the Regulatory Record Retention (§2.9.28) statement, or liability imposed by applicable law.

**10.3 Survival.** The Definitions, Records, Liability, Indemnification, Dispute Resolution, and General Provisions articles survive the replacement or withdrawal of this document.

## Article 11 — Dispute Resolution

**11.1** Any dispute arising out of or relating to this document, or to the relationship it governs, is governed by the Dispute Resolution Policy (§2.1.36), which is incorporated into this document by reference.

## Article 12 — General Provisions

**12.1 Amendments.** The Company may amend this document by posting the amended document in the Document Center. An amendment takes effect on the date stated in the amended document; where an amendment responds to a change in law, the amendment takes effect no later than the date the law requires compliance. The Company shall give notice of a material amendment to Sellers at the email address in the Account, and an amendment to the Text Message Program Terms (§2.1.10) is made as that document provides.

**12.2 Notices.** Legal notices under this document shall be sent to legal@aapawz.com. Operational notices and all other communications shall be sent to support@aapawz.com. A notice to the Company is effective when the Company acknowledges receipt or, for email, one business day after sending, whichever is earlier.

**12.3 Governing law.** This document is governed by the laws of the State of Tennessee, without regard to its conflict-of-laws rules. Subject to the Dispute Resolution Policy (§2.1.36), any proceeding arising out of this document shall be brought in the state or federal courts located in Shelby County, Tennessee, and the parties consent to personal jurisdiction there. The governing law clause in this article does not displace a duty imposed by the telemarketing-text law of a recipient's state.

**12.4 Severability.** If any provision of this document is held unenforceable, the provision shall be enforced to the fullest extent permitted, and the remaining provisions continue in full effect.

**12.5 Entire statement.** This document, together with the documents it incorporates by reference, is the Company's entire statement of its compliance position for the subject it governs and supersedes every prior statement on that subject. The Text Message Program Terms (§2.1.10) remains the operative statement of program terms to recipients.

**12.6 Assignment.** The Company may assign this document to an affiliate or in connection with a sale of all or part of its business, on notice through the Document Center. No other assignment of a duty stated in this document is effective.

**12.7 Waiver.** A waiver of any provision of this document is effective only in writing and only for the instance stated. No waiver is a waiver of any other provision or instance.

**12.8 Interpretation.** Headings are for convenience only. "Including" means "including without limitation." This document shall not be construed against a party as its drafter. The English-language text controls over any translation.
