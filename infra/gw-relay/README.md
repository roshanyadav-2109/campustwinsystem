# Gateway relay

Payment gateways and banks can be asked to accept calls from one address only. The Eternity apps run on Cloudflare Workers, whose
outgoing addresses change, so their server calls to gateways go through this small relay on the Hostinger server: **62.72.29.5**.

- `POST|GET https://gw-relay.campustwin.org/forward` with the real method, headers and body, plus `X-Relay-Target` (full https URL),
  `X-Relay-Time` (unix seconds) and `X-Relay-Sign` = hex HMAC-SHA256(secret, time \n method \n target \n sha256hex(body)).
- Refused: unsigned or wrong signature or clock more than 60 s out (401), a host not in the list in `server.mjs` (403), body over 2 MB
  (413), too many calls (429). Its own refusals carry `x-relay-error: 1`, so the apps never read them as the gateway's answer.
- `/health` answers 200. Logs: time, target host, status, duration only (`docker logs eternity-gw-relay`).
- App side: `apps/finance/src/lib/gateway-relay.ts` and `src/core/payments/relay.ts`. Used when the Worker has both `GW_RELAY_URL` and
  `GW_RELAY_SECRET`; without them the apps call the gateways directly.

## On the server
Files in `/srv/eternity/gw-relay/`: `server.mjs`, `Dockerfile`, `compose.yml`, and `.env` (root, 600, never in the repo).

    cd /srv/eternity/gw-relay
    test -f .env || (umask 077; echo "GW_RELAY_SECRET=$(openssl rand -hex 32)" > .env)
    docker compose up -d --build

Caddy (the host's own, shared with other projects): `gw-relay.caddy` to `/etc/caddy/`, one line `import /etc/caddy/gw-relay.caddy` in
the Caddyfile, the `caddy-global-log.snippet` inside its global block, then `caddy validate --config /etc/caddy/Caddyfile` and
`systemctl reload caddy` (never restart). DNS: `gw-relay` A 62.72.29.5, not proxied.

## Switch on for a Worker
From the app's folder (add `--env sandbox` for the demo), the value piped so it is never shown:

    ssh root@62.72.29.5 "sed -n 's/^GW_RELAY_SECRET=//p' /srv/eternity/gw-relay/.env | tr -d '\n'" | npx wrangler secret put GW_RELAY_SECRET
    printf https://gw-relay.campustwin.org/forward | npx wrangler secret put GW_RELAY_URL

## Switch off
`npx wrangler secret delete GW_RELAY_URL` on the Worker: calls go direct at once. Gateways that only accept 62.72.29.5 will then refuse.
