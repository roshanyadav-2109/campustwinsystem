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
| 6 | Webhooks (6 products) through Queues; their 6 minute jobs retired | 0834 in tonight's chain (from 17:35 UTC) | test-0834 passes on the sandbox; the watchdog also runs `relay_work`'s jobs when they stop finishing; the relay's clock starts at install (3 minutes grace, no overlap with the old dispatchers) |
| 7 | Cross-product links run by the relay every 5 s; `link-dispatch` retired | 0834 tonight | handlers are SQL: `relay_work` runs them, no queue needed |
| 8 | Notifications through Queues; `notifications-dispatch` / fan-out retired | 0834 tonight | sender is CampusTwin's own `sendDelivery` |
| 9 | Transport alerts through Queues; `transport-alert-drain` retired | 0834 tonight | held until a mail key exists, as today (no RESEND_API_KEY anywhere); absence-email and monthly-report were never deployed |
| 10 | Live signals: notification bell and TALK badge re-read at once instead of on page load / polling | Worker live 6 Dec (Live object, `wss://live.campustwin.org/ws`); 0835 in tonight's chain; CampusTwin deployed 0ee6d200 | end-to-end on the sandbox copy: bad page 403, other key or expired token 401, signed-in 101, heartbeat, chat signal in 1.6 s, TALK signal in 1.7 s; screens poll as before until the heartbeat arrives (none before 0835). Re-reads spread: at most every 2 s, random wait up to 1 s (5 s for notifications). Per-request logs off on eternity-jobs (the token is in a header). Approvals: not yet a signal |
| 11 | TALK threads and HRMS chat by live signal | with item 10; HRMS deployed 0f6d9559 | 0835 signals a message, edit, member joining or leaving, conversation change; read receipts to all members up to 10, else the reader only (test-0835). Chat list still every 20 s and the badge 45 s: new Desk conversations reach HR people who are not members, so no signal reaches them; open conversation 30 s while live works |
| 12 | Desk SLA timers as Durable Object alarms | not built, by choice | `desk-sweep` takes about 192 ms every 5 minutes: an alarm per ticket would add moving parts for no measurable gain. Owner to decide |
| 13 | Bus trip Durable Object | open | Realtime runs on Hostinger and works; the three bus screens also poll. A "changed" signal would not cut reads (each viewer re-reads per GPS fix); the gain needs positions held in the object, which reroutes GPS ingest. Decide with the bus-fleet load test |
| 14 | Exam sitting and exam room Durable Objects | open | Reroutes answer storage. Invigilators poll every 15 s (one per teacher); signals from answer saves and the 50-70 s beat would mean more reads, not fewer. Decide with the exam-start load test |
| 15 | Rate limits inside the Workers (sign-in, OTP, signup, public forms, `/api/v1`, `/api/gps`, `/iclock`) | live 6 Dec, all 7 products | `src/core/edge-limits.ts` in each Worker entry (`cf-worker.ts`); sign-in 1,200/min per address, signed-out forms and job applications 120/min, API 600/min per key, devices 240/min per tracker or machine. Proven live: 122 sign-in posts passed then 429, page loads unaffected; `scripts/test-edge-limits.mjs`. A fake session cookie skips the forms limit (sign-in, sign-up and applications are counted regardless) |
| 16 | Turnstile on public forms | live 6 Dec | widget "Eternity public forms" (campustwin.org, invisible unless needed); sign-up in HRMS, Finance, Alumni, Desk, Placement and careers applications. Proven live in a real browser on all five: no answer refused, a real answer passes; a reused answer is refused by Cloudflare. Secret `TURNSTILE_SECRET` on the five Workers |
| 17 | OpenNext R2 page cache | skipped, with reason | no page in any product is static or revalidated, and OpenNext runs its default no-op cache (`unstable_cache` caches nothing today), so a page cache would hold nothing. Worth it only when public pages are made cacheable |
| 19 | Desk inbound mail (`eternity-desk-mail`, Email Routing) | live 6 Dec | bucket `eternity-desk-private`; Email Routing on `mail.campustwin.org` only (the apex has no MX, on purpose), catch-all to the Worker; shared `DESK_MAIL_HMAC` on desk-mail and Desk: a signed call is answered, an unsigned one gets 401. Outgoing Desk mail only for organisations with their own sender (the 49 old `not_sent` rows are never taken) |
| 18 | Load tests (section 10), after tonight's chain | | from one address they meet the new edge limits: sign in before the run, and keep posts under the limits |

Status: `eternity-watch` checks eternity-jobs every minute through a service binding (relay taking work, its work finishing,
live signals read); an internal check, never on the public page. It reads "down" until 0834 and 0835 land.

## Waiting on the owner

- Email / SMS / WhatsApp provider keys (notifications beyond push and in-app).
- GitHub repository secrets for automatic deploys to the new account (mishratejash01 is not an admin of the repository).
- Who gets Cloudflare Access to Studio and the admin tools.
- The address for alerts.
- Items 12, 13, 14: build or not (reasons above).
- An R2 access key for Desk (`DESK_R2_ACCESS_KEY_ID` / `DESK_R2_SECRET_ACCESS_KEY`) so agents can open mail attachments; making keys is the owner's step.
