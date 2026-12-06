# Eternity scale build: tracker (started 2026-12-06)

The owner asked (6 Dec) for everything in `system-design-for-scale.md` sections 4.2, 4.5, 4.6 and 10 to be built end to end.
This file is the working list: each item is ticked only when it is live and proven, with the proof named. Database changes go
through `deploy/eternity-db/migrate.sh` (whole self-test suite on the sandbox), never 15:30-23:00 IST.

## How the pieces fit

- **`apps/jobs`** (new Worker `eternity-jobs`, account Eternitysaas): the relay, every Queue consumer and every Durable Object
  class. Kept out of the product Workers so their rollback stays one command (a Durable Object migration cannot be rolled back).
- **Relay:** a Durable Object with an alarm every few seconds calls one database function that claims due outbox rows (marks
  them taken, in the database, before anything is sent) and puts them on Queues. Signing secrets stay in the database vault:
  the claim returns the signed request, the consumer only sends it and reports the answer back (`settle`). The database keeps
  its retry, back-off, dead and switch-off rules exactly as today.
- **Cutover per stream:** one migration unschedules that stream's pg_cron job and hands it to the relay. Never both at once.
- **Browsers never get more rights:** Durable Objects push a "something changed" signal; the browser re-reads with its own
  sign-in, so the database rules stay the only authority.

## Order and state

| # | Item | State | Proof |
|---|---|---|---|
| 1 | Inventory of the minute jobs, outboxes, secrets (read-only) | done | 10 minute dispatchers, ~1 s/min; outboxes empty |
| 2 | Edge: Cloudflare free managed WAF rules on the zone | live 6 Dec 10:05 UTC | ruleset 8cf6a683; a log4j-style probe gets 403; every product 200 |
| 3 | Edge: Smart Placement on the product Workers | live 6 Dec | all 7 product Workers `placement: smart` (Cloudflare decides once enough traffic is seen) |
| 4 | Test rig: PostgREST on the sandbox, reached from the laptop for `wrangler dev` | live | `sandbox.sh rig-up`; a rig token gets 401 on live |
| 5 | `eternity-jobs` Worker: relay Durable Object, Queues with dead-letter queues, consumers | deployed 6 Dec 10:39 UTC (dc8080d7) | end-to-end run on the sandbox copy: 3 webhooks delivered, a 405 retried 60 s then 300 s, a notification retried; live relay ticks, waits for 0834 |
| 6 | Webhooks (6 products) through Queues; their 6 minute jobs retired | live 6 Dec 11:51 UTC (0834) | test-0834 passes on the sandbox; the watchdog also runs `relay_work`'s jobs when they stop finishing; the relay's clock starts at install (3 minutes grace, no overlap with the old dispatchers) |
| 7 | Cross-product links run by the relay every 5 s; `link-dispatch` retired | live 6 Dec 11:51 UTC | handlers are SQL: `relay_work` runs them, no queue needed |
| 8 | Notifications through Queues; `notifications-dispatch` / fan-out retired | live 6 Dec 11:51 UTC | sender is CampusTwin's own `sendDelivery` |
| 9 | Transport alerts through Queues; `transport-alert-drain` retired | live 6 Dec 11:51 UTC | held until a mail key exists, as today (no RESEND_API_KEY anywhere); absence-email and monthly-report were never deployed |
| 10 | Live signals: notification bell and TALK badge re-read at once instead of on page load / polling | Worker live 6 Dec (Live object, `wss://live.campustwin.org/ws`); 0835 live 6 Dec 11:51 UTC; CampusTwin deployed 0ee6d200 | end-to-end on the sandbox copy: bad page 403, other key or expired token 401, signed-in 101, heartbeat, chat signal in 1.6 s, TALK signal in 1.7 s; screens poll as before until the heartbeat arrives (none before 0835). Re-reads spread: at most every 2 s, random wait up to 1 s (5 s for notifications). Per-request logs off on eternity-jobs (the token is in a header). Approvals: not yet a signal |
| 11 | TALK threads and HRMS chat by live signal | with item 10; HRMS deployed 0f6d9559 | 0835 signals a message, edit, member joining or leaving, conversation change; read receipts to all members up to 10, else the reader only (test-0835). Chat list still every 20 s and the badge 45 s: new Desk conversations reach HR people who are not members, so no signal reaches them; open conversation 30 s while live works |
| 12 | Desk SLA timers as Durable Object alarms | not built, by choice | `desk-sweep` takes about 192 ms every 5 minutes: an alarm per ticket would add moving parts for no measurable gain. Owner to decide |
| 13 | Bus trip Durable Object | open | Realtime runs on Hostinger and works; the three bus screens also poll. A "changed" signal would not cut reads (each viewer re-reads per GPS fix); the gain needs positions held in the object, which reroutes GPS ingest. Decide with the bus-fleet load test |
| 14 | Exam sitting and exam room Durable Objects | **live 6 Dec, switch per exam (off until a teacher ticks it)** | 0845 + eternity-jobs a945c2c4: `ExamRoom` (6, by attempt) batches saves and check-ins into one `exam_room_run` call per 15 ms (up to 50; each call as its student, same functions and texts; "saved" only after commit; anything unsettled goes the direct way); `ExamGate` lets room exams start 10 at a time. Timer, proctoring rules and invigilator view unchanged (in the database). apps/jobs/README.md, Exam room. Exam-start load test with tonight's run |
| 15 | Rate limits inside the Workers (sign-in, OTP, signup, public forms, `/api/v1`, `/api/gps`, `/iclock`) | live 6 Dec, all 7 products | `src/core/edge-limits.ts` in each Worker entry (`cf-worker.ts`); sign-in 1,200/min per address, signed-out forms and job applications 120/min, API 600/min per key, devices 240/min per tracker or machine. Proven live: 122 sign-in posts passed then 429, page loads unaffected; `scripts/test-edge-limits.mjs`. A fake session cookie skips the forms limit (sign-in, sign-up and applications are counted regardless) |
| 16 | Turnstile on public forms | live 6 Dec | widget "Eternity public forms" (campustwin.org, invisible unless needed); sign-up in HRMS, Finance, Alumni, Desk, Placement and careers applications. Proven live in a real browser on all five: no answer refused, a real answer passes; a reused answer is refused by Cloudflare. Secret `TURNSTILE_SECRET` on the five Workers |
| 17 | OpenNext R2 page cache | skipped, with reason | no page in any product is static or revalidated, and OpenNext runs its default no-op cache (`unstable_cache` caches nothing today), so a page cache would hold nothing. Worth it only when public pages are made cacheable |
| 19 | Desk inbound mail (`eternity-desk-mail`, Email Routing) | live 6 Dec | bucket `eternity-desk-private`; Email Routing on `mail.campustwin.org` only (the apex has no MX, on purpose), catch-all to the Worker; shared `DESK_MAIL_HMAC` on desk-mail and Desk: a signed call is answered, an unsigned one gets 401. Outgoing Desk mail only for organisations with their own sender (the 49 old `not_sent` rows are never taken) |
| 18 | Load tests (section 10) | first run 6 Dec 12:00 UTC | public pages of all 7 products, the data API and the sign-in service, 40 at once each for 45 s from one laptop: about 45,000 requests, 0 errors; the database slice peaked at 2.1 of its 3 CPUs. Signed-in pages, GPS, exams and live sockets need demo sign-ins (waiting on the owner). From one address the edge limits apply to posts |

Database changes 0828-0835 went live on 6 Dec at 11:49-11:51 UTC by the owner's fast path (`migrate.sh --quick`: each change's
own tests on the sandbox, then live; the ledger notes it); the whole suite ran afterwards on the sandbox. The relay took over at
once: `relay_watchdog()` answers "relay ticking", the ten minute jobs are gone, the status check reads relay 4 s, work 4 s,
live 0 s.

Status: `eternity-watch` checks eternity-jobs every minute through a service binding (relay taking work, its work finishing,
live signals read); an internal check, never on the public page.

## The rest of the design, in build order (owner, 6 Dec: build all of it without asking; own tests per change, full tests at the end)

| # | Item | Class | Done means |
|---|---|---|---|
| 20 | Result files in R2: school marks for the Progress page (students and parents) | **live 6 Dec 13:45 UTC** (0836-0838) | one line per student in blocks of 16 (`marks/v2/`), equal to the student's own view (364 people proven, 50 per test run); 3,834 students rebuilt in 44 s; page trusts a block only with a beat under 3 min and no older pending change, else reads the database. Higher-ed grade cards: `semester_result` has 0 rows on live, so not filed yet (the same pipeline takes a second builder when they are used) | live block equals the database (checked for a random student); jobs check green |
| 21 | Attendance machine polls without the database | **live 6 Dec 14:05 UTC** | a machine accepted in the last 5 min from the same address is known to the HRMS Worker (in memory, no KV cost: KV reads at a poll every few seconds per machine would cost more than the database calls they save); its polls are answered there; seen written every 5 min (online = 15); unknown machines, new addresses and handshakes still go to the database. No device commands exist, so none can be missed | unknown machine still refused live (404) |
| 22 | Punches queue | **live 6 Dec 14:05 UTC** (0839) | known machines' uploads go onto eternity-punches; OK only after the queue has them; stored 50 at a time through device_ingest (duplicates ignored); retried ~10 min, then kept 14 days in eternity-punches-dead (no consumer, never dropped); the relay drains the attendance recompute queue for every organisation. No machines are registered on live yet, so proven by the self-test and consumer tests only | test-0839, test-0387, test-0834 pass; consumer ack/retry tested |
| 23 | GPS tracker registry in KV (secret -> trip) | **measured 6 Dec, made cheap in the database instead** (0840) | a bus position cost 9.6 ms of database time, 8 ms of it `current_school_id()` run 6.5 times as a column default with nobody signed in; 0840 answers it at once when the token has no user and no e-mail (same answer in every case, test-0840): **1.74 ms** a position, stop arrivals unchanged. A tracker posting every 10 s = 0.17 ms of database time a second per bus; 1,000 buses = 17% of one core. No trackers are registered on live (0 devices). A KV registry would save only the device lookup (~0.1 ms) and cost a KV read per post, so it is not built; row 32 (positions held in a Durable Object) is the step if buses ever reach thousands | position cost measured before and after |
| 24 | Reports role and PostgREST pool (2-3 at a time) + reports queue writing CSV/XLSX/JSON to R2 | **lane live 6 Dec 15:16 UTC** (0844); queue not built: nothing measures slow | `eternity-rest-reports` at `/reports/v1/`: the caller's own row rules, read-only (a write is refused: proven), 10 min per statement, 3 connections. No report today passes the signed-in 8 s limit (slowest measured: placement eligibility 1.8 s for 30,000 students), so none is routed there yet and no export queue is built; a report that measures slow moves to this lane (and, if over a request, to a file job on the marks-files pattern) |
| 25 | Web / jobs connection budgets on the database (statement timeouts per role) | **live 6 Dec 14:13 UTC** (0842) | jobs lane: its own PostgREST `eternity-rest-jobs` (8 connections, waits up to 30 s for one) at `/jobs/v1/`, service key only (anon refused 403); eternity-jobs moved to it (07d07391); the web lane keeps its 24. Service role calls stop at 60 s (was no limit; no data API call over 2 s since 5 Dec 22:40 UTC); signed-in 8 s and anon 3 s as before. Undo: `REST_URL` back to `/rest/v1` and deploy; revert/0842_revert.sql; compose and kong.yml `.before-0842` copies on the server | all relay and consumer calls on `/jobs/v1` (Kong log); web lane unchanged |
| 26 | Sign-in token claims (GoTrue hook): school, organisation, role facts; lookup kept as fallback for older tokens; immediate checks stay live | **replaced by 0843 (live 6 Dec 15:0x UTC)** | the cost the token claims were to remove was the identity lookups: 0843 works them out once per request (second_step_pending 576 calls -> remembered, current_membership 293, ...). A student's marks read 452 -> 66 ms; attendance import slowest step 3-4 s -> 1 s; whole suite passed on the sandbox (370 pass; the 39 failures are the baseline's, 0294 flaky). A claims hook could not remove the school switch header or the second-step check, and would make role changes wait for a token refresh, so it is not built |
| 27 | Settings, subscriptions and feature switches cached in KV per organisation (versioned keys bumped on save) | build now | pages read them without a database call |
| 28 | Imports queue (bank statements, punch files, student and staff imports) from R2 with progress | **measured: within a request** | attendance file import (1,600 staff, a month, 49,600 rows): 1,000-row chunk 176 ms, slowest step 974 ms after 0843 (was 3-4 s); imports already run in chunks with progress. No queue needed |
| 29 | Documents queue (report cards, ID cards, certificates, transcripts) into R2 | **measured: not needed** | report cards, ID cards, certificates and report PDFs are drawn in the reader's browser (jsPDF); the server only supplies data. A server-side documents queue would add cost, not remove it |
| 30 | Payroll queue (one job per organisation per run; payslips and bank files to R2) | **measured: within a request** | payroll is calculated in ranges of 250 employees with progress (each call ~2 s; 600 in one call 4.8-5.5 s before 0843); approve 232 ms, reverse 121 ms. No queue needed until a run must continue with the browser closed |
| 31 | Exam sitting + exam room Durable Objects (server timer, answers stored before acknowledging, batch writes) | **built: see 14** | answers are acknowledged only after Postgres commits (stronger than the object's own disk); timer stays the database's. Batch writes and the start queue are live behind the per-exam switch. Measured on the sandbox: 253 calls became 21 database calls |
| 32 | Bus trip Durable Object (positions in memory, parents and fleet board pushed, one write a minute) | **not needed at today's size** (see 23) | GPS posts make no per-post database write. After 0840 a position costs 1.74 ms; no trackers on live. Build when trackers number in the thousands |
| 33 | Gradual deployments for every Worker (versions to a share of traffic, instant rollback) | **live 6 Dec** (`deploy/release.mjs`) | uploads a version, sends 10%, 50%, 100% of traffic, and at each step compares errors per version (Workers analytics) and the watch's checks; any regression goes back to the old version at 100%. Used for eternity-jobs (ddd9ce6d) and the main app (0756ba45, 10->50->100%, no errors). Rule: two versions run side by side, so messages and stored data must be readable by both |
| 34 | Plan limits and usage metering | **exists for users; storage and message limits wait on the owner** | core.plan holds each plan's limits as data (free_employees, included_users, included_students, included_alumni, modules) and each product counts them, invoices monthly and goes read-only when unpaid. No plan has a storage or message-credit number: those limits need the owner's figures |
| 35 | Shared code packages (Supabase clients, auth gate, second step, R2, notify, PDF, XLSX) | build now | one copy used by every product |
| 36 | One call per page on the busiest pages; known slow functions fixed with before/after | **slow functions fixed** (0840, 0843); call counts per page with the load tests | identity helpers (every signed-in read), bus positions 9.6 -> 1.74 ms, marks read 452 -> 66 ms. Calls per page need signed-in page loads: counted from the gateway log during the final load tests (row 41) |
| 37 | Payouts and payments-in queues | blocked: no gateway keys | cannot be proven without Razorpay/Cashfree keys |
| 38 | Demo organisations moved to the sandbox | owner's decision | removes data demo.campustwin.org signs into |
| 39 | Drop the 705 unused indexes | not due | the design says after a month of measurement |
| 40 | Time partitions and archive to R2; global ID ranges; standby; cells | not due | buys nothing at today's row counts / before a second server |
| 41 | Final: whole suite + load tests (section 10) | at the end | after 23:00 IST on class days |

## Waiting on the owner

- Email / SMS / WhatsApp provider keys (notifications beyond push and in-app).
- GitHub repository secrets for automatic deploys to the new account (mishratejash01 is not an admin of the repository).
- Who gets Cloudflare Access to Studio and the admin tools.
- The address for alerts.
- Items 12, 13, 14: build or not (reasons above).
- An R2 access key for Desk (`DESK_R2_ACCESS_KEY_ID` / `DESK_R2_SECRET_ACCESS_KEY`) so agents can open mail attachments; making keys is the owner's step.
