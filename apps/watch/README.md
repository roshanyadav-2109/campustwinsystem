# Eternity watch (status.campustwin.org)

The outside view of Eternity Suite, from Cloudflare's network, every minute:
- each product's sign-in page (campustwin.org, CampusTwin, HRMS, Finance, Alumni, Desk, Ops, Placement) must answer 200 with
  a real page within 8 s;
- the sign-in service (`/auth/v1/health`) and one small read through the data API must answer;
- the Hostinger server's own report (`deploy/eternity-db/heartbeat.sh`, every minute) must be fresh (under 3 minutes) and list
  no problems: containers, memory, disks, last backup, failed scheduled jobs, long transactions, connections, failing calls out.

Anything failing two minutes in a row sends one alert, and one more when it is back (`src/logic.ts`, tested in `test/run.mjs`).
`status.campustwin.org` shows the public part (up or down per product); `/status.json` the same as JSON.

Alerts go to the Worker log always, and by email once the owner's address is verified in Cloudflare Email Routing (then add the
`send_email` binding `MAIL` and the vars `ALERT_FROM` / `ALERT_TO` in `wrangler.jsonc`), and to `ALERT_WEBHOOK` if set.

    npm test && npx tsc --noEmit -p . && npx wrangler deploy

Its secret `HEARTBEAT_TOKEN` equals `HEARTBEAT_TOKEN` in `/srv/eternity/secrets/watch.env` on the server.
Timings shown are from wherever Cloudflare runs the scheduled job (often far from India), not what visitors see.
