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
| 6 | Webhooks (6 products) through Queues; their 6 minute jobs retired | 0834, end of tonight's chain (~20:10 UTC) | test-0834 passes on the sandbox |
| 7 | Cross-product links run by the relay every 5 s; `link-dispatch` retired | 0834 tonight | handlers are SQL: `relay_work` runs them, no queue needed |
| 8 | Notifications through Queues; `notifications-dispatch` / fan-out retired | 0834 tonight | sender is CampusTwin's own `sendDelivery` |
| 9 | Transport alerts through Queues; `transport-alert-drain` retired | 0834 tonight | held until a mail key exists, as today (no RESEND_API_KEY anywhere); absence-email and monthly-report were never deployed |
| 10 | Inbox Durable Object: badge counts pushed (notifications, TALK, approvals) instead of polled | | |
| 11 | Chat rooms: TALK threads, HRMS chat pushed instead of polled | | |
| 12 | Desk SLA timers as Durable Object alarms; `desk-sweep` scan retired | | |
| 13 | Bus trip Durable Object: GPS posts, live board and parents pushed; Realtime retired | | |
| 14 | Exam sitting and exam room Durable Objects (CampusTwin, Placement) | | |
| 15 | Rate limits inside the Workers (sign-in, OTP, signup, public forms, `/api/v1`, `/api/gps`, `/iclock`) | | |
| 16 | Turnstile on public forms | | |
| 17 | OpenNext R2 page cache with the Durable Object tag cache (public pages) | | |
| 18 | Load tests (section 10), after 01:30 IST | | |

## Waiting on the owner

- Email / SMS / WhatsApp provider keys (notifications beyond push and in-app).
- GitHub repository secrets for automatic deploys to the new account (mishratejash01 is not an admin of the repository).
- Who gets Cloudflare Access to Studio and the admin tools.
- The address for alerts.
