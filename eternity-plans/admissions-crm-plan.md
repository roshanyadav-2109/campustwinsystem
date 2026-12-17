# Eternity Admissions: plan (16 Dec 2026)

Owner, 16 Dec 2026: start the admissions CRM now (this lifts the "Version 2" hold of 12 Dec). Study: `admissions-crm-study.md`.
Gaps it must close: `student-lifecycle/01-enquiry-to-enrolment.md` (ranked gaps 1-11). Build-later item #3 (counselling CRM and funnel) is
covered here.

## 1. What it is

- **Eternity Admissions** is its own product in the Eternity family, like Finance, HR, Desk, Alumni, Placement and Operations.
  Address: `admissions.campustwin.org` (live, NOT set up yet: the owner decides) and `admissions-sbx.campustwin.org` (demo).
  Code `apps/admissions`, Worker `eternity-admissions` (demo: `eternity-admissions-sandbox`), database schema `adm`,
  product code `admissions`.
- **Colleges and universities only.** Schools' admissions (parent-led, classes, boards) are a separate plan for later.
- **Who uses it.**
  - The admissions office, only through position accounts on the institution's official email domains (admissions@, counsellor1@,
    verification@). The database refuses an office role for any other address (same rule as 0988).
  - Applicants: a public audience. They never get an Eternity login. They use the applicant portal on the same address
    with a one-time code sent to their email or phone, and keep a portal session cookie.
  - Students and parents never use it. Once admitted, the student is in CampusTwin.
- **What it is not.** It does not collect money (Finance does), it does not keep students (CampusTwin does), and it does not
  send real messages until the institution adds its own provider (owner decision; same as every product).

## 2. Roles (position accounts)

| Role | What they do | Scope |
|---|---|---|
| Account owner | Plan, billing, makes admissions heads (implicit, `core.membership` owner) | all |
| Admissions head | Settings, programmes, cycles, sources, forms, team, assignment rules, every lead and application, reports | all |
| Counsellor | Adds enquiries, works their follow-up queue, calls, notes, stages, visits; sees leads assigned to them (and unassigned in their scope) | programmes, campuses |
| Verifier | Document verification queue, application checks; cannot change leads | programmes, campuses |
| Viewer | Reads reports and lists | all |

The IT coordinator (0970) gets settings only (later, package F). University: one organisation, campuses in settings; scopes limit
counsellors to campuses.

## 3. Data model (schema `adm`)

Reuse rule: the old CampusTwin tables (`public.admission_enquiry`, `admission_followup`, `admission_seat`, `admission_slot`,
`admission_booking`, `admission_document`, `meritto_*`) are school-shaped (child, class, guardian) and keyed by CampusTwin staff. They are
KEPT as they are. The CRM does not write to them, except one bridge: at Admit (package E) the CRM writes one `public.admission_enquiry`
row and calls CampusTwin's own `admit_enquiry` (0621), so the student is made by the same, tested function (duplicate check across campuses,
admission number, roll, guardian, provisional). Old enquiries are copied into `adm.lead` once by the head (`adm.import_legacy`, with
`legacy_enquiry_id` kept), so nothing is typed twice. Live has 0 old enquiries today.

Package A (foundation): `settings` (brand, kind, campuses, departments, enquiry consent text, public code), `role_grant`,
`audit_event` (partitioned, append-only), `access_event`, `cycle` (admission session, e.g. 2027-28, with open and close dates),
`programme` (code, name, level, campus, department, intake, application fee in rupees, open or closed, CampusTwin class link for the
hand-off).

Package B (enquiries): `source` (kind: web form, landing page, walk-in, phone, WhatsApp, email, fair, school visit, aggregator,
Google ads, Meta ads, referral, agent, import, old CampusTwin, other; campaign name, UTM source/medium/campaign, cost, a public key for
the form and the lead webhook), `lead` (number ENQ-2027-00001, name, phone, email, city, state, first and second programme, source,
UTM, stage, temperature, score, counsellor, next follow-up, last contact, lost reason and "joined which college", consent proof,
duplicate-of and merged-into, legacy id), `activity` (the one timeline: call with outcome, WhatsApp, email, SMS, visit, note,
stage change, assignment, merge, system), `assign_rule` (round robin by programme and campus).

Package C (applications): `form` (sections and fields as JSON, documents list, fee, linked programmes, open dates), `applicant`,
`applicant_code` (one-time codes, hashed, 10 minutes, 5 tries), `applicant_session` (hashed token, 7 days), `application`
(number APP-2027-00001, status draft to submitted to verified, answers, preferences, category, EWS, PwD, domicile, marks, entrance
score, "result awaited", hostel and transport interest), `application_doc` (kind, file in the existing `eternity-files` store through the
shared file route, status, verifier, time, "original seen", validity date).

Package D (selection): `test_slot`/`booking` (entrance test and interview slots, attendance), `score`, `merit_formula` (weights,
tie-breaks), `seat_matrix` (programme x quota x category, supernumerary), `merit_list` (published rounds), `cap_allotment` (state
counselling import, reported-at-institute).

Package E (offers and hand-off): `offer` (number, letter, expiry, approval, quota and category, scholarship or concession promise),
`acceptance` (token fee status from Finance), `waitlist`, `admit_log`.

## 4. Applicant portal (public)

- `/apply/<public code>`: programmes open now, "Start application". `/enquire/<public code>`: the short enquiry form (also used for
  landing pages; UTM read from the address and kept on the lead).
- Sign-in: email (or phone) plus a 6-digit one-time code. Until the institution has an email/SMS provider, the code cannot be sent: the
  page says so on live; in the demo the code is shown on screen (demo database check, as `src/lib/sandbox.ts`).
- After sign-in: my applications, save and continue, upload documents, pay the application fee (Finance payment link), see status,
  accept or decline an offer, pay the seat-acceptance fee. No Eternity login is created for applicants.
- DPDP: consent text version and time on every lead and application; office-typed leads record "verbal consent, typed by <who>";
  imported leads record the file and who imported it.

## 5. Hand-off (package E)

Admit (admissions head, after acceptance and document checks):
1. CampusTwin: one `public.admission_enquiry` bridge row, then `admit_enquiry` (0621) makes the student in the programme's class and
   section with admission number, roll, guardian; quota and category of admission are written to the student profile.
2. Finance: the admission fee bill is raised by the existing fee hand-off (0670 events); the token already paid counts toward it.
3. Sign-in: the student's and parent's email go on the record, so the shared Google / Microsoft sign-in works; the one-time parent
   code (0511) is offered.
4. The lead and application are closed as admitted, linked to the student id.

## 6. Packages (order like the Finance plan)

- **A. Foundation.** Schema, product row, roles, audit trail, access log, read-only after the plan, official-email gate on roles,
  settings, cycles, programmes, team and roles, the app (sign-in kit, shell, home, devices, settings pages), product switcher, demo
  logins and sandbox deploy. Migration 1040.
- **B. Enquiries CRM.** Sources and campaigns with UTM and cost, public enquiry form, lead webhook and CSV import, leads list and
  timeline, call outcomes, stages, temperature and score, round-robin assignment, "my follow-ups" queue (overdue, today, upcoming),
  duplicate finder and merge, lost reasons, copy of old CampusTwin enquiries, consent proof. Migration 1041.
- **C. Applications.** Form builder, applicant portal with one-time code, save and continue, application number, document upload
  (existing file store), application fee through Finance, verifier queue with checklist per programme and category. Migrations 1042-1044.
- **D. Selection.** Test and interview slots, scores, weighted merit with tie-breaks, seat matrix by quota and category,
  published merit lists, CAP / state counselling allotment import and reporting. Migrations 1045-1049.
- **E. Offers and hand-off.** Offer letters with expiry and director approval, waitlist that moves on, seat-acceptance fee through
  Finance, scholarship and concession at offer (Finance), Admit into CampusTwin with first bill and sign-in. Migrations 1050-1054.
- **F. Reports and channels.** Funnel by source, counsellor, programme, city and campaign (cost per admission), counsellor targets,
  lost-reason report, product links (Desk inbox, Finance, CampusTwin overview), IT coordinator pages, open API, connectors that need the
  institution's own keys (WhatsApp, IVR / missed call, aggregator feeds such as Shiksha and CollegeDekho, Google and Meta lead forms).
  Migrations 1055-1069.

## 7. Competitors: match, beat, skip (from the study)

- **Match:** lead capture from forms, walk-ins and calls; counsellor queue; round-robin assignment; form builder; applicant portal;
  funnel reports.
- **Beat:** Admit straight into CampusTwin (no export or re-typing), fees in our own Finance product, India seat matrix with
  quota and category and CAP allotment import, DPDP consent proof on every lead, no per-lead pricing.
- **Later:** WhatsApp and IVR connectors, aggregator feeds, lead scoring by rules (v1 is a simple score), mobile app.
- **Skip in v1:** AI agents, marketing automation journeys, chatbots.

## 8. Needs the owner

1. Live address `admissions.campustwin.org` (DNS and Worker route) and adding Admissions to the live deploy: not done.
2. Live database: the `adm` schema has to be added to the API's schema list (`PGRST_DB_SCHEMAS` in `deploy/eternity-db/docker-compose.yml`).
   That restarts the live API for a few seconds, so it waits for the owner. The demo database already has it.
3. Prices (placeholder plan rows like the other products).
4. An email or SMS provider for applicant one-time codes and acknowledgements (until then, the live portal cannot send codes).
5. Payment for application and seat fees goes through Finance with the institution's own gateway keys.

## 9. Built so far (16 Dec 2026)

- **A (done):** migration 1040 (schema `adm`, roles, trail, access log, write guard, official-email gate, settings, cycles, programmes,
  console Add product, product switcher), 1043 (central closure / restricted read-only guard). App `apps/admissions` on the demo at
  https://admissions-sbx.campustwin.org (sign in from https://console-sbx.campustwin.org/sandbox: "Admissions head", "Admissions counsellor").
- **B (done):** migration 1041 and the enquiry screens: queue, all enquiries, new enquiry, enquiry page with timeline, duplicates and merge,
  import (CSV and old CampusTwin enquiries), funnel report, sources and campaigns with landing links and lead-feed keys, round-robin rules,
  public enquiry form `/enquire/<code>`, lead feed `POST /api/leads`.
- **C part 1 (done):** migration 1042 and the applicant portal `/apply/<code>` (email one-time code, save and continue, submit, status,
  withdraw), office Applications list and check, application form builder.
- **C part 2 (done, 17 Dec):** migration 1044. Document checklist (form list + head rules by programme and category), uploads by the applicant
  or the office into the file store "admissions" (folder of eternity-files, signed links), verifier approve / return per document (original seen,
  valid until), "Documents to check" queue, form versions, application fee through Finance (new fin.fee_pay_order kind 'admissions', Finance's
  applicant receipt, test gateway in the demo, Razorpay checkout), counter payment and waiver, fee settings.
- **D (done, 17 Dec):** migration 1045. Test / interview / GD slots with panels and scorecards, portal booking, merit rules per programme,
  seat matrix by quota and seat category (central preset, supernumerary), merit rounds (allot, publish, cut-offs, CSV), CAP allotment import.
- **E (done, 17 Dec):** migration 1046. Offers (approval, expiry, acceptance fee through Finance, letter), waiting list that moves on by itself,
  daily lapse job, withdrawal and refund requests (refund due on Finance's order), Admit into CampusTwin through CampusTwin's own admit
  (one path: app._admit_enquiry_at), original documents register.
- **F (done, 17 Dec):** migration 1047. Targets and leaderboard, funnel by source / campaign / UTM / programme / counsellor / city / week with
  spend, cohorts, scoring rules, tasks and automation (every 15 minutes), templates, bulk and single messages into an outbox (never sent:
  demo marks them, live waits for the institution's provider), DPDP opt-out, call logging with duration, telephony feed (missed calls),
  lead feeds with mapping and review (aggregators, ad lead forms, Meritto), event messages to applicants, product links registered.
- CampusTwin's removed admissions office (0989, commit 8c539c0e) is fully covered: register, follow-ups, public apply, status and accept /
  decline, application fee, documents, slots, seats, merit with tie-breaks, offers, waiting list, offer letter, admit, Meritto webhook with
  mapping and review queue, source report, export.

## 10. Round 2 (17 Dec 2026): connectors, calling, ads, online test, follow-ups, form conditions, events, loans, scholarships, partners, reports, gateways

Compare first: `admissions-crm-study.md` section 7. Migrations 1049-1059 (live and demo), each with `scripts/test-NNNN.sql`.
- **Connect your accounts (1049).** Settings, Connect your accounts: email (SMTP, SES, Resend, SendGrid), SMS (MSG91, Twilio, Gupshup, Kaleyra; DLT
  sender id, entity id, template ids, promotional SMS 10:00-21:00), WhatsApp (Meta Cloud API, Gupshup, Interakt, AiSensy, Twilio). Keys in the vault,
  write-only; test send. The outbox really sends (Worker schedule every 5 minutes on live, and right after a message is made), three tries,
  failure reasons, delivery and read reports, STOP replies opt out. The demo never sends.
- **Calling (1050).** tel: link, copy, WhatsApp; Exotel, Knowlarity, Ozonetel, MyOperator, Twilio Voice: click-to-call through the counsellor's line,
  call events onto the timeline.
- **Leads from other sites (1051).** Meta Lead Ads, Google Ads lead forms, LinkedIn Lead Gen (best effort), Zapier / Make; ad fields on the enquiry;
  Reports, Which ad brought them.
- **Online entrance test (1052).** Question bank, sections, random paper, minus marks, test slots with move rules, timer and autosave, tab-switch and
  full-screen logging, written answers marked by the office, the merit rule's test score. No webcam.
- **Automatic follow-ups (1053).** Steps: send message, wait, task, stage, give to counsellor, if ... then, stop; stop rules, office hours, daily limit.
- **Show this question only if (1054).** Conditions on questions, sections and documents; checked again by the database.
- **Events and visits (1055).** Webinars, campus visits, open days, fairs: registration pages, reminders, attendance, enquiries with source.
- **Loans and EMI (1056).** Partners the institution adds; applicants with an offer ask with consent; office hand-off and status; no money.
  Also fixed: regular-expression link checks (PostgreSQL allows at most 255 repeats) on slots, events, recordings, WhatsApp template names.
- **Scholarships (1057).** Schemes, rules, documents, committee votes, awards on the offer letter, sent to Finance at admission. Schools may use Admissions.
- **Partner portal (1058).** /partner/<code>: agents add students and see only their own, commission statements; sign-in codes now really emailed.
- **Make a report (1059).** Datasets, columns, filters, count by, charts, CSV, saved and shared, emailed on a schedule.
- **Gateways.** PayU, Cashfree, Easebuzz, CCAvenue, HDFC SmartGateway in the applicant portal (ported CampusTwin connectors), besides Razorpay and test.
- **Address.** admissions.campustwin.org route on the live Worker (no DNS change: the wildcard covers it); the live workflow deploys Admissions only
  when named (apps = admissions).

Still needs the owner: the live API's adm schema (PGRST_DB_SCHEMAS) and the live Worker's SUPABASE_SERVICE_ROLE_KEY secret before the first live
deploy; GitHub Actions billing (sandbox deploys were refused on 17 Dec: "recent account payments have failed"); every institution's own provider keys.
