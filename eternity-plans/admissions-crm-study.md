# Eternity Admissions: competitor study (16 Dec 2026)

Scope: admissions CRM for Indian colleges and universities. Method: a few web searches per vendor. Most pages are vendor marketing, so every claim is "vendor says". Where a vendor page was not read in full, the note says "from search summary". Cells marked "?" mean we found nothing either way. No vendor was tested hands-on.

## 1. Summary

- India vendors (Meritto, LeadSquared, ExtraaEdge) are strong on lead capture, counsellor follow-up, lead scoring, form builders and reports. They are CRMs first.
- Camu and Digii do admissions inside an ERP. They show merit lists, quota and reservation rules, and online fee payment. Their enquiry CRM side is thinner.
- Global tools (Salesforce, Slate, Element451) are strong on applicant portal, document checklists, application review and events. They are built for US/EU funnels. None of the pages we saw mention CAP, state counselling, category/quota seat matrices or DPDP.
- The hand-off to the student system is the weak spot everywhere. Meritto, LeadSquared and Digii talk about "integrations" or APIs to ERP and SIS. That means a connector, not one shared student record.
- Fees go to a third-party gateway (Razorpay, JustPay named by LeadSquared) or to a separate fee system. Finance does not see the applicant as a native record.
- Pricing is quote-only, usually per user or per lead volume. Reviews mention slow response, duplicate leads and weak mobile apps (Meritto, ExtraaEdge).
- We should beat them on: native hand-off to CampusTwin (no re-typing), fees in our own Finance product, India quota/category seat matrix with CAP allotment import, DPDP consent proof on every lead, no per-lead pricing.
- We should match, not chase: lead capture channels, counsellor queue, form builder, applicant portal, funnel reports. We should skip AI agents and heavy marketing automation in v1.

## 2. Per vendor

### Meritto (formerly NoPaperForms), India
- Lead capture, lead scoring, nurturing and rule-based lead distribution. Dynamic allocation with instant notifications. (from search summary) [Capterra](https://www.capterra.com/p/250169/Comprehensive-Admission-Suite/), [Meritto higher-ed page](https://meritto.com/crm-for-higher-education-colleges-universities/)
- Tracks primary, secondary and tertiary lead sources to prevent duplicates. [Meritto school CRM](https://meritto.com/k12-crm-software-for-school-admissions/)
- Drag-and-drop application form builder and a parent progress dashboard (stated on the school page; the same engine is likely used for higher ed). Same source.
- Counsellor productivity reports. Mobile app exists. [App Store](https://apps.apple.com/in/app/nopaperforms/id1551119550)
- Reviewers report slow response and inconsistent calling, and some source-wise capture problems. [Capterra reviews](https://www.capterra.com/p/250169/Comprehensive-Admission-Suite/reviews/?page=7)

### LeadSquared (education), India
- Configurable prospect scoring plus AI propensity ranking. [LeadSquared education](https://www.leadsquared.com/education/student-enrollment-management-system/)
- No-code drag-and-drop form builder. Applicants can resume a partly filled application. Same source.
- Payment links and several gateways (Razorpay, JustPay). Status alerts to counsellors and students.
- One dashboard from enquiry to application, payment and enrolment. Pre-built connectors and APIs to SIS, LMS, ERP. [LeadSquared higher-ed CRM](https://www.leadsquared.com/education/higher-education-crm/)
- General-purpose CRM adapted for education. Many add-ons. (from search summary)

### ExtraaEdge, India
- Integrated IVR calling, click-to-call, video counselling app, reminders and follow-ups across phone, email, chat and text. [ExtraaEdge admission counsellors](https://www.extraaedge.com/use-case/admission-counselors/)
- 150+ reports with real-time dashboards. Source tracking and campaign analytics reported by reviewers. [Capterra](https://www.capterra.com/p/184015/ExtraaEdge/)
- Customisable 3-step mobile application form. [ExtraaEdge admission management](https://www.extraaedge.com/admission-management-system/)
- No merit list or counselling-round feature found. Reviewers mention duplicate leads and a weak mobile app. [Software Advice](https://www.softwareadvice.co.uk/software/91198/extraaedge)

### Camu admissions module, India
- Automated merit list generation, rule-based eligibility checks, quota and reservation handling. [Camu admission page](https://camu-website.web.app/admission-management-system)
- Presents enrolment and CRM as separate products. Admissions sits in the same suite as SIS and LMS, so hand-off is internal. [SoftwareSuggest](https://www.softwaresuggest.com/camu)
- No detail found on lead capture channels, call outcomes, CAP import or DPDP. (from search summary)

### Digii admissions module, India
- Covers the full admission cycle for admins. Online fee collection from eligible applicants. [Digii admissions](https://digiicampus.com/admissions/)
- Real-time CRM, payment gateway and Tally integration. API link to outside CRMs for lead tracking. Same source, [SoftwareOne listing](https://platform.softwareone.com/product/admission-automation/PCP-2006-9418)
- Lead CRM appears to be external, not built in. Merit, quota and CAP details not found. (from search summary)

### Salesforce Education Cloud (recruitment and admissions), global
- Configurable applicant portal: status bar, task list, document checklist with live upload, pre-filled forms, mobile. [Salesforce datasheet](https://www.salesforce.com/en-us/wp-content/uploads/sites/4/migrated-forms/industries/education/FY27-Q2-Education-Cloud-for-Recruitment-Admissions-Datasheet.pdf)
- Staff review portal with transcripts, programme-specific scoring, Admissions Console. Common App import. [Salesforce product page](https://www.salesforce.com/education/recruitment-admissions-software/)
- AI agents (Agentforce) for questions and transfer credit. Very heavy to set up and costly for Indian colleges. (our judgement)

### Slate by Technolutions, global
- Built only for higher ed: prospects, applications, decisions, events. [Technolutions application management](https://technolutions.com/admissions/application-management)
- Reader review forms with ratings and comments, decision release, texting, interview scheduling, event management. [G2 features](https://www.g2.com/products/slate-by-technolutions/features)
- Reviewers call the reader clunky in places. Strong in US/UK style holistic review. No Indian merit or quota logic found. (from search summary)

### Element451, global
- AI-first CRM with "Bolt" agents for recruiting, application reading, fraud detection, transcript evaluation. Can run beside an existing CRM. [Element451 agents](https://element451.com/element-admissions-ai-agent-teams)
- Self-service student portal and forms automation (third-party listings). [Capterra](https://www.capterra.com/p/181019/Element451/)
- Pricing on GetApp shown as a starting figure per year (unverified). [GetApp](https://www.getapp.com/education-childcare-software/a/element451/)

## 3. Scorecard

Legend: Y = Yes, P = Partial, N = No, ? = unknown. Sources are the notes above. Target column: Match, Beat, Later, Skip.

| # | Feature | Meritto | LeadSq | Extraa | Camu | Digii | Salesf | Slate | El451 | Eternity v1 |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Web forms and landing pages | Y | Y | Y | ? | ? | Y | Y | Y | Match |
| 1 | WhatsApp enquiry capture | ? | ? | ? | ? | ? | P | P | P | Later (needs institution's own provider keys) |
| 1 | Calls, IVR, missed call | Y | Y | Y | ? | ? | P | N | N | Later (log calls by hand in v1) |
| 1 | Walk-in entry by counsellor | Y | Y | Y | ? | ? | Y | Y | Y | Match |
| 1 | Aggregator and ad lead sources (Shiksha, CollegeDekho, Collegedunia, Google/Meta) | Y | Y | Y | ? | ? | P | P | P | Match (CSV and webhook import first) |
| 1 | UTM and source tracking | Y | Y | Y | ? | ? | Y | Y | Y | Match |
| 2 | Assignment rules (round robin, course, territory) | Y | Y | ? | ? | ? | Y | Y | Y | Match |
| 2 | Follow-up queue and call outcomes | Y | Y | Y | ? | ? | Y | Y | Y | Match |
| 2 | Lead stages and scoring | Y | Y | P | ? | ? | Y | Y | Y | Match (simple rules, no AI) |
| 2 | Duplicate detection and merge | Y | Y | P | ? | ? | Y | Y | Y | Match (phone + email + Aadhaar-free) |
| 2 | Counsellor mobile app | Y | Y | P | ? | ? | Y | P | P | Later (mobile web first, native app later) |
| 3 | Form builder, save-and-continue | Y | Y | Y | P | P | Y | Y | Y | Match |
| 3 | Applicant portal with OTP login | P | Y | P | ? | ? | Y | Y | Y | Match (public portal, OTP) |
| 3 | Document upload and checklist | P | Y | P | ? | ? | Y | Y | Y | Match |
| 3 | Online application fee, application number | P | Y | Y | ? | Y | Y | Y | P | Beat (money lands in our Finance product) |
| 4 | Entrance test and interview slots | P | P | ? | ? | ? | P | Y | P | Match (slots, venue; online test Later) |
| 5 | Weighted merit formula | ? | ? | N | Y | ? | P | N | N | Beat |
| 5 | Category and quota seat matrix, reservation | ? | ? | N | Y | ? | N | N | N | Beat |
| 6 | Offer letter, seat-acceptance fee, expiry, waitlist | P | P | ? | P | P | Y | Y | P | Beat (fee in Finance, waitlist auto-promote) |
| 7 | Scholarship at offer stage | ? | ? | ? | ? | ? | P | Y | P | Match (simple rule-based) |
| 8 | Funnel by source, counsellor, programme | Y | Y | Y | ? | ? | Y | Y | Y | Match |
| 8 | Campaign ROI | Y | Y | Y | ? | ? | Y | Y | Y | Later (needs ad spend entry) |
| 9 | CAP and state counselling (allotment import, reporting at institute, vacancy rounds) | ? | ? | N | ? | ? | N | N | N | Beat |
| 9 | DPDP consent proof per lead | ? | ? | ? | ? | ? | N | N | N | Beat |
| 10 | Hand-off to student ERP | P (API) | P (API) | P | Y (own suite) | P | P | P | P | Beat (native, same record into CampusTwin) |

Notes on the table: many "?" mean the vendor pages we read did not say. Do not read "?" as "No". Salesforce, Slate and Element451 entries for India items are "No" because the products are US-oriented, not because we found a statement.

## 4. What we match, beat, skip

### Match (table stakes)
- Web forms, landing page embeds, walk-in entry, source and UTM capture: every buyer expects these.
- Assignment rules, follow-up queue, call outcomes, stages: this is the daily counsellor tool.
- Form builder with save-and-continue, OTP applicant portal, document checklist: parents compare us with the portals above.
- Funnel reports by source, counsellor, programme: heads ask for these first.
- Duplicate merge and simple lead scoring: reviewers complain about duplicates in two Indian tools.

### Beat (our edge)
- Native hand-off: an enrolled applicant becomes a CampusTwin student with no re-typing. Others use connectors or APIs.
- Fees in our own Finance product: application fee and seat-acceptance fee are real Finance receipts, not a gateway report.
- India seat matrix: category, quota and reservation built into merit and offers, with a waitlist that promotes in order.
- CAP allotment import: load the state allotment list, mark reported at institute, run vacancy rounds. No competitor page showed this.
- DPDP consent proof on every lead: purpose, time, source and withdrawal trail stored with the lead.
- No per-lead pricing: the admissions CRM is part of the family, priced by institution.

### Later
- WhatsApp, IVR and missed-call capture: needs the institution's own provider keys. We will not send real messages until then.
- Native counsellor mobile app, online entrance test, campaign ROI with ad spend.

### Skip (v1)
- AI agents for recruiting or application reading (Element451, Salesforce).
- US-style events, Common App import, transfer credit.
- Schools: this product is for colleges and universities only.

## 5. Design rules that follow from our setup
- Office staff sign in with position logins on official email domains (for example admissions@college.edu), not personal ones. Roles stay with the post.
- The applicant portal is public with OTP login. Staff screens are behind the console.
- Messages are queued and logged but not sent until the institution adds its own provider keys.
- Fees are taken by Finance. Students are held by CampusTwin. Admissions never keeps its own copy of either.

## 6. Open points to verify before build
- Real feature lists of Meritto and Camu CAP or state-counselling support (ask a demo or read their docs).
- Current DPDP rules timeline and consent wording, checked with our legal reviewer.
- Exact file formats of state allotment lists (varies by state). Collect two or three real samples from partner colleges.

## 7. Round 2 compare (17 Dec 2026): connectors, tests, events, loans, scholarships, partners, report builder

Method: 11 web searches and page reads. Every claim is what the vendor or a review site says; "not found" means our searches found nothing,
not that the feature is missing. No hands-on testing.

| Module | Meritto | LeadSquared | ExtraaEdge | Slate | Element451 | Eternity round 2 |
|---|---|---|---|---|---|---|
| Messaging connectors (email, SMS, WhatsApp) | P (WhatsApp Business API, "Echo" chat; providers not named) | P (Kaleyra named on an India page) | P (Gupshup; WhatsApp delivered/read stats) | P (SMS) | P (one inbox: text, email, chat) | Match: bring-your-own SMTP, SES, Resend, SendGrid, MSG91, Twilio, Gupshup, Kaleyra, Meta Cloud API, Gupshup WA, Interakt, AiSensy; DLT ids, opt-out, delivery status |
| Calling (click-to-call, IVR) | P ("cloud telephony partners") | P | Y (Ameyo, Exotel, Knowlarity, MCUBE) | ? | ? | Match: tel: link, Exotel, Knowlarity, Ozonetel, MyOperator, Twilio call events + click-to-call |
| Google / Meta / LinkedIn lead connectors | Y (Facebook and Google lead ads, UTM, offline conversions) | P | ? | ? | P (Zapier) | Match (no offline-conversion feedback yet) |
| Online entrance test | P (integrates Mettl and other exam vendors, proctored) | N (score only) | ? | ? | ? | Beat for v1 cost: own test engine, slots, autosave, tab-switch log; no webcam proctoring (build-later list) |
| Webinars, events, campus visits | ? | P (fairs, tours) | ? | Y | Y (Event451, RSVP, reminders) | Match |
| Education loan / EMI partners | Y (Loan Connect, lenders not named) | ? | ? | N | N | Match lite: referral with consent and status, no money |
| Scholarships | ? | P (US page) | ? | ? | ? | Beat: schemes, rules, committee, award on offer, concession into Finance |
| Agent / partner portal | P (channel partner CRM, commission and payouts) | ? | P (self-service portal) | ? | ? | Match lite: partner sign-in, leads, pipeline, commission statements, no payouts |
| Custom report builder | P (Report Builder) | P | P | P (queries, hard to learn) | P | Match |
| Payment gateways in the portal | P (Payment Cloud, gateways not named) | P (Razorpay, JustPay) | ? | P | Y (Stripe, PayPal, Authorize.net) | Beat: the six Indian gateways CampusTwin and Finance already run, money lands in Finance |

What Meritto has that round 2 does not: a lender marketplace with a lender network; partner payouts and one student mapped to many
universities; offline-conversion feedback and custom audiences to Facebook and Google; proctored exams through exam vendors; its own
WhatsApp chat and telephony products; years of real DLT, telephony and gateway edge cases.
Sources: help.meritto.com (connectors), meritto.com (loan connect, channel partner CRM, exam vendor integration), mettl.com/partners/meritto,
leadsquared.com/education, extraaedge.com/use-case/admission-counselors, capterra.com (ExtraaEdge, Element451), g2.com (Slate),
softwareadvice.com (Element451 Event451).
