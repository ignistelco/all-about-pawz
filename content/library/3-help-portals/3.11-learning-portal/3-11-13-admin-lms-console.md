---
number: "3.11.13"
title: "Admin LMS Console"
slug: "admin-lms-console"
audience: "admin"
template: "B"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "3-help-portals/3.11-learning-portal/3-11-13-admin-lms-console.md"
---

# Admin LMS Console

This page covers the admin LMS console at `/admin/lms-dashboard`: its layout, its thirteen domains and what each one manages, the standalone pages that present the same surfaces, and how an administrator works a surface that returns no records.

## Layout

The console presents thirteen domains in a left navigation, grouped by category, with the active tab's surface in the panel beside it. The console has 38 tabs in total. Each tab is a working surface that reads learner, course, and program records through the admin routes for the learning system.

The same surfaces are also presented as thirteen standalone pages under `/admin/lms-*` — for AI instruction, AI teaching, assessment, the platform bridge, communication, compliance, curriculum, the dashboard, enrollment, media, progress, skills, and support — so an administrator can send an instructor a direct address for a single surface, such as the grading queue, without sending the whole console.

## The thirteen domains

**Academy Overview.** The dashboard: enrollments, activity, and the key measures for the academy at a glance.

**Curriculum.** Pathways, Courses, Lessons & Content Blocks, and Publishing & Versions. This is the content domain: define pathways, build courses from content blocks, and version and publish curriculum, so a curriculum change moves through preparation, review, and publication instead of being edited directly in a content file.

**Media & Delivery.** Media Library, Delivery Modes, and Live & Community: the assets the academy uses and how programs are delivered, including the Hybrid Salon Lab format described in Program Detail Pages (§3.11.3).

**Enrollment.** Cohorts, Enrollments, Pacing Schedules, and Learner Records. This domain turns the waitlist in Enrollment and Waitlist (§3.11.4) into classes: a cohort carries a start date, a seat count, and assigned instructors; enrollments place learners in cohorts; pacing schedules set the expected rate of progress; learner records hold the result.

**AI & Progress.** AI Teaching Sessions, the AI Consent Gate, the Human Escalation Queue, AI Assessment & Remediation, Learner Progress, and the Clock-Hour Ledger, which is marked for audit. Two surfaces in this domain deserve particular care:

- The **AI Consent Gate** records that a learner has consented expressly to instruction by Professor. Consent is a recorded step, not a line in general terms. See Learner Account and Sign-In (§3.11.14).
- The **Clock-Hour Ledger** is the compliance-grade record of instructional hours — the record an accreditor asks for.

**Assessment & Credentials.** Grading Queue, Quiz Bank, Quiz Reporting, Rubrics, Artifact Submissions, Skills Registry, Credentials & Diplomas, and Badges: the full path from assessment to credential, including the artifact submissions that carry capstone portfolios and the credential issuance described in Certifications and Credentials (§3.11.9).

**Support & Comms.** Support Referrals, Safety Incidents, Workforce Outcomes, Learner Feedback, Announcements, and the Notification Log. Safety incidents have their own tab, consistent with the safety-gate approach that runs through the curriculum; workforce outcomes record where graduates go.

**Compliance & Bridge.** The Audit Ledger, which is marked as a permanent record, Funder Reports, and the Platform Bridge, which connects learning records with the customer, commerce, and other portal records.

**AI Instructor.** AI Instructor Config, AI Content Studio, the retrieval corpus Professor teaches from, and the Roleplay Studio: the configuration surfaces for Professor itself.

## Working a surface

1. Open the console and select the domain, then the tab for the record you need.
2. If the surface returns no records, read the empty message on the surface before you conclude that a record is missing. The compliance surface, for example, states plainly when a module has no data to show.
3. Record changes through the surface itself, so the change carries the publisher, the time, and any change note with it. Do not work around a surface by editing records elsewhere.
4. For a learner-facing problem — access, a disputed result, a record that appears wrong — work from the learner record outward: enrollment, progress, attempts, then the support record.

## Access and escalation

Console access is admin access; apply the sign-in and permission care described for admin surfaces generally, and never work under another administrator's sign-in, because actions in the console are attributed to the signed-in identity. Escalate a learner-data concern, a consent record that appears incorrect, or a clock-hour record that does not reconcile, to the Legal function at the address below; those records carry obligations beyond the console.

> [!CONTACT]
> Questions about the admin LMS console: support@aapawz.com.
> Legal notices and learner-data concerns: legal@aapawz.com.
