# eternity-jobs

The Worker that took over the database's every-minute dispatchers (migration `0834_jobs_relay.sql`) and sends live
"something changed" signals to open browsers (migration `0835_live_signals.sql`), on the Cloudflare account Eternitysaas. Its
only public address is `wss://live.campustwin.org/ws`; `/status` is reached only through the service binding of
`eternity-watch`.

## How it works

- **Relay** (`src/relay.ts`, Durable Object `Relay`, one object named `main`): its alarm ticks every second (`LIVE_MS`) for
  live signals and claims work every 5 seconds (`TICK_MS`).
  - `relay_claim()` takes due webhook deliveries (all six products) and notification deliveries in the database. A row is
    marked taken there before anything is sent. Only ids and try numbers come back, and they go onto the Queues.
  - `relay_work()` runs the in-database steps: notification fan-out, log deliveries, cross-product links. It can take up to
    about 25 seconds, so it runs beside the ticks and never twice at once.
  - The Worker's minute cron re-arms the alarm if it is ever lost.
- **Queues** (each with dead letters to `eternity-dead`):

  | Queue | Consumer |
  |---|---|
  | `eternity-webhooks` | `relay_webhook_jobs` signs each job in the database at that moment. The consumer posts exactly the signed body from Cloudflare's network (8 s limit, redirects not followed) and reports the status (`relay_webhook_settle`). |
  | `eternity-notify` | `relay_notify_jobs`, then `sendDelivery` from `src/core/notifications/providers.ts` (the same code CampusTwin used), then `relay_notify_settle`. |
  | `eternity-transport-alerts` | The former `transport-alert` Edge Function: emails guardians through Resend. Until `RESEND_API_KEY` is set nothing is queued and the alerts wait in the database, as before. |
  | `eternity-dead` | Counts messages that failed every retry (`/status`). What they named is still marked taken in the database and goes back after 10 minutes. |

- **Rules stay in the database.** Retries, back-off (1 min, 5 min, 15 min, 1 h, 3 h, 6 h, then 12 h), dead after 8 tries, and
  switching an address off after 10 failures in a row all work exactly as they did in the dispatchers.
  - A report for a try that is no longer current is ignored, so a message delivered twice cannot settle twice.
  - Webhooks are at-least-once: receivers de-duplicate on `X-Eternity-Delivery`.
- **Watchdog:** pg_cron `relay-watchdog` runs the old dispatchers every minute whenever the relay has not ticked for 3 minutes
  (`app.relay_state.last_tick`). When the relay ticks but `relay_work` has not finished for 3 minutes (`last_work`), it runs
  that function's three jobs itself. Both clocks start at install, so the Worker gets 3 minutes before anything steps in.

## Live signals

- **The database** (0835): statement-level triggers on notifications, TALK replies and threads, and HRMS chat (messages,
  members, conversations) write `(topic, people)` rows into the unlogged `app.live_event`; no content, purged after 5 minutes.
  `live_take()` hands them out once.
- **The relay** reads them every second and pushes each to the Live shard of the people concerned (`live-<n>`, `LIVE_SHARDS`
  = 8, by a hash of the person's id); every 30 s it sends a heartbeat to every shard.
- **Live** (`src/live.ts`): hibernating WebSockets tagged with the person's id. The browser connects with
  `new WebSocket("wss://live.campustwin.org/ws", ["eternity-live", <sign-in token>])`; the page must be on an https
  `*.campustwin.org` host, and the token is checked here (ES256 against the sign-in service's public keys; older tokens are
  asked of the sign-in service). A socket may open up to 64 extra topics (`{"sub": [...]}`), e.g. one TALK thread.
- **The browser** (`src/lib/live.ts` in CampusTwin and HRMS) gets `{"t": [topics]}` and re-reads with its own sign-in, so
  the database rules stay the only authority. It re-reads at most every 2 s, after a random wait of up to 1 s (5 s for
  notifications). Until a heartbeat arrives, and after 90 s without one, the screens poll exactly as before.
- Per-request log records are off for this Worker: the sign-in token travels in the `Sec-WebSocket-Protocol` header.

## Marks files (migrations 0836-0838)

The Progress page shows a student or a parent their published marks. Read from the database, that costs about 400 ms of
database time per student; on a result day it is the read most likely to overload the database. So the marks are also kept
as files in R2 (bucket `eternity-results`), and the page reads those (`src/lib/data/marks-file.ts` in the main app).

- **What a file is:** exactly the rows the student reads from the view (proven on the sandbox for 364 students and parents;
  `scripts/test-0836.sql` checks 50 more every run). Building one takes about 1 ms.
- **Where:** 16 students to an object, `marks/v2/<id / 16>.txt`, one line per student. R2 took only about 25-30 writes a
  second for this bucket however many consumers wrote at once, so one object per student would make 1 lakh students about an
  hour; 16 to an object makes it about 4 minutes.
- **What keeps them current:** statement triggers mark a student due on any change to what they see (marks, publishing or
  withdrawing, edits of a published assessment, subject, year and assessment-type names). Every 5 s the relay claims due
  students (`result_files_claim`) and queues them on `eternity-files`, 20 blocks to a message. Up to 20 consumers at once
  build their blocks (`result_blocks_build`), write them and report them (`result_blocks_done`). A due row is cleared only if
  no newer change came meanwhile. An unchanged block is not written again, so the nightly re-check (02:30 IST, every student)
  costs no writes.
- **When the page trusts a file:** only if the beat `marks/v2/_beat.json` is under 3 minutes old, and the block was built
  after the oldest pending change of the student's school. Otherwise it reads the database. A change reaches the page in
  about 20 s while the relay runs (5 s ticks, the page keeps the beat 15 s); if the relay stops, a mark can be up to
  3 minutes old before the page goes back to the database. The beat is written once a minute, and at once when the pending
  list changes. Each read logs `marks-file: hit` or `marks-file: miss (<why>)` in tsnms-erp's logs.
- **Same rules as the view (0841):** the file keeps to every row rule a student's own read meets: published, the student's
  school on every table, and an enrolment in the assessment's section. Enrolment and school changes make files due.
- **Status:** eternity-watch's jobs check goes red if the files run or the beat stops for 3 minutes.
- **Cost:** about 25 MB for today's 3,834 students. Writes happen only when marks change. Reads are within R2's free 1 crore
  a month for now.

## Attendance machines (migration 0839)

- **Polls:** a machine the database accepted in the last 5 minutes from the same address is "known" to the HRMS Worker
  (`apps/hr/src/lib/punch-ingest.ts`). Its polls (ZKTeco machines ask every few seconds) are answered without the database.
  "Seen" is then written about every 5 minutes; the machines page counts 15 minutes as online. A new address, an unknown
  machine and the start-up handshake still go to the database, so address flags and refusals are as before.
- **Uploads:** a known machine's punches go onto `eternity-punches`, and the machine gets `OK:<n>` once the queue has them.
  This Worker stores them 50 uploads at a time (`punch_ingest_many`, each through `hr.device_ingest` as before; duplicates on
  machine, user and time are ignored, so a retried message adds nothing).
  - Answers `ok`, `unknown` (machine switched off since) and `bad` are final.
  - `rate` and errors are retried for about 10 minutes, then kept in `eternity-punches-dead` for 14 days. That queue has no
    consumer, so nothing is thrown away: replay from the dashboard by moving its messages back to `eternity-punches`.
  - If the queue cannot be reached, the upload goes to the database directly.
- **Attendance recompute:** the relay's work step drains `hr.punch_recompute_queue` for every organisation (200 employees a
  step), so recomputes no longer wait for a machine's next call.

## What changed for webhook addresses

Deliveries now leave from Cloudflare's network, not from the database server, so a webhook can no longer reach anything on that
server. The Worker refuses some addresses, and a refused delivery ends as "Address not allowed":
- addresses given as bare numbers;
- `localhost` and local names (`.local`, `.internal` and similar);
- `user:password@` in the address.

Placement keeps its own stricter rule (https only), which the database checks.

## Exam room (migration 0845)

For a large online exam. A teacher ticks **Run this exam through the exam room** in the test editor (`test_paper.room`, off
for every exam until ticked). Then:

- **Saves and check-ins:** the student's page sends them to `https://live.campustwin.org/exam` with the student's own
  sign-in, not straight to the database.
  - The sign-in's signature is checked here, as for live connections.
  - The call goes to one of 6 `ExamRoom` objects, chosen by attempt, so one attempt's calls stay in order.
  - A room gathers the calls that arrive within 15 ms, up to 50, and sends them as one `exam_room_run` call on the jobs lane.
  - In the database each call runs the same function as before (`save_test_answer`, `test_ping`) as that student: the
    verified claims, the school header, the IP, the country and the browser. Each call answers on its own, with the same
    text as before.
  - A room sends one batch at a time, so the rooms never hold more than 6 of the jobs lane's 8 connections.
- **"Saved" means stored:** the page shows an answer as saved only after the database has committed it. The room keeps
  nothing.
- **The direct way back:** anything the room cannot settle answers `{fallback: true}`, and the page makes the call directly,
  the way exams worked before the room. That covers:
  - the database not reachable, or slow past 45 s;
  - a call waiting more than 5 s for a lock;
  - a sign-in the room cannot check.
- **Start:** before starting a room exam the website asks the `ExamGate` object for a place (service binding `JOBS`,
  `/exam/gate/acquire`; not reachable from outside).
  - 10 places are given at a time; the rest wait in arrival order for up to 25 s.
  - The wait is invisible to the student: the page keeps showing "Opening the test…" while the website keeps asking for a
    place (up to about 100 s), and the page then asks again quietly. No queue message is ever shown. The exam's timer
    starts when the exam actually opens, so no time is lost while waiting.
  - A place is given back right after the start, or by itself after 20 s.
  - If the place service cannot be reached, the start goes ahead without one.
- **Measured (sandbox, 6 Dec):** `scripts/test-0845.sql` showed 27 kinds of call end the same through the room as directly.
  End to end, the real Worker against the sandbox: 253 browser calls became 21 database calls of about 30 ms each.
  Inside the database a batch costs what the single calls cost; the saving is the data API's own work per request.

## Run, test, deploy

```
npm ci
npm test                 # the logic (test/run.mjs), plain Node
npx tsc --noEmit -p .    # types
npm run deploy           # CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID of Eternitysaas
```

**Secret:** `SERVICE_KEY`, the service role key (`service_role` in `/srv/eternity/secrets/api-keys.json`):

```
ssh root@62.72.29.5 'python3 -c "import json; print(json.load(open(\"/srv/eternity/secrets/api-keys.json\"))[\"service_role\"], end=\"\")"' | npx wrangler secret put SERVICE_KEY
```

**Against the sandbox copy, never live:**

1. On the server, run `sandbox.sh rig-up`.
2. Tunnel the rig to the laptop: `ssh -N -L 8301:127.0.0.1:8301 root@62.72.29.5`.
3. Create `.dev.vars` with these lines:
   - `REST_URL=http://127.0.0.1:8301`
   - `TICK_MS=2000`
   - `SERVICE_KEY=<the output of sandbox.sh rig-token>`
   - for live: `LIVE_MS=1000`, `LIVE_SHARDS=8`, `BASE_DOMAIN=campustwin.org`, and `AUTH_URL` pointing at a local JWKS of a
     throwaway key (never mint tokens with the live signing key)
4. Start the Worker with `npx wrangler dev --test-scheduled` (for live, connect with the header `host: live.campustwin.org`).
5. Kick the relay by opening `/__scheduled`, then read `/status`.

## Undo

- **Database:** `data/migrations/revert/0834_revert.sql` on the server does three things:
  - puts the ten dispatchers back exactly as they were;
  - removes the watchdog;
  - drops `relay_claim` and `relay_work`, so the relay can no longer take anything.
- **Live:** `data/migrations/revert/0835_revert.sql` drops the triggers, `live_take` and the purge job; browsers go back to
  polling within 90 s.
- **Worker:** it can then stay deployed. It finds the functions gone and only looks once a minute.
- **Punches:** roll eternity-hr back first (uploads go to the database again), then `0839_revert.sql`.
- **Exam room:**
  - Switch the room off on the exams; the pages then go the direct way at their next start.
  - To remove it, roll the main app back first, then run `0845_revert.sql`. That puts `test_admit` back and drops the
    switch and `exam_room_run`.
  - The Worker can stay: without the function every call goes the direct way.
- **Marks files:** roll the main app back first, or leave it: once the beat is 3 minutes old it reads the database. Then
  `0838_revert.sql`, `0837_revert.sql` and `0836_revert.sql` (in that order) remove the triggers, functions and tables. The
  objects in `eternity-results` can stay; nothing reads them without a fresh beat.
