# eternity-jobs

The Worker that took over the database's every-minute dispatchers (migration `0834_jobs_relay.sql`), on the Cloudflare
account Eternitysaas. It has no public address.

## How it works

- **Relay** (`src/relay.ts`, Durable Object `Relay`, one object named `main`): its alarm ticks every 5 seconds (`TICK_MS`).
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
  (`app.relay_state.last_tick`).

## What changed for webhook addresses

Deliveries now leave from Cloudflare's network, not from the database server, so a webhook can no longer reach anything on that
server. The Worker refuses some addresses, and a refused delivery ends as "Address not allowed":
- addresses given as bare numbers;
- `localhost` and local names (`.local`, `.internal` and similar);
- `user:password@` in the address.

Placement keeps its own stricter rule (https only), which the database checks.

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
4. Start the Worker with `npx wrangler dev --test-scheduled`.
5. Kick the relay by opening `/__scheduled`, then read `/status`.

## Undo

- **Database:** `data/migrations/revert/0834_revert.sql` on the server does three things:
  - puts the ten dispatchers back exactly as they were;
  - removes the watchdog;
  - drops `relay_claim` and `relay_work`, so the relay can no longer take anything.
- **Worker:** it can then stay deployed. It finds the functions gone and only looks once a minute.
