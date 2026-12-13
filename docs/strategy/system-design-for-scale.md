# Eternity Suite: production system design (version 2, handover document)

Written 3 Dec 2026. This file holds the whole plan, every finding and the research, so a new session can carry on without the earlier chat. It covers **only Eternity Suite** (repository `roshanyadav-2109/campustwinsystem`): CampusTwin, HRMS, Finance, Alumni, Desk (with desk-mail), Ops, Placement, the Eternity site, and the shared Eternity ID / core layer.

**State of the work (updated 6 Dec 2026):** the build has started; see section 0.4 for what is done. The design below is version 2 (3 Dec); where 0.4 differs (decided 6 Dec), 0.4 wins.

---

## 0. Read this first

### 0.1 The owner's goal
- "The world's best SaaS." All products must be **production ready so selling can start**.
- It must handle lakhs of users with no lag and no crashes, especially on **result day, exam day, payroll day, month-end and drive day**.
- **Highest efficiency:** money goes only where it does real work. The owner said: "we don't have to burn money for nothing", and also that he is not asking to cut money.
- He asked to learn how the best companies get efficiency and performance, and to copy that (section 11).
- The owner is not deeply technical. Explain in plain words (how it was, how it will be, why) and give one recommendation, not a list of options.

### 0.2 Decisions so far
1. **Compute available now: ONE new Hostinger VPS KVM 8** (8 vCPU, 32 GB RAM, 400 GB NVMe), **only for Eternity Suite**, plus **Cloudflare**. Nothing else may run on that VPS. Design everything for this.
2. **The database moves from Supabase cloud** (project `uiakimzaixtfcklqlwqz`, Mumbai, Micro size) **to self-hosted Supabase on that VPS.**
3. **Later growth:** a big university gets its own server; when the shared server fills, another is added ("cells", section 8). **Nothing beyond the one KVM 8 is bought now.**
4. **Not needed:** Redis, Kafka (Cloudflare KV, Durable Objects and Queues cover them).

### 0.3 Rules for whoever continues
- **The repository belongs to Roshan's team.** Since 6 Dec the owner has had us build and commit here (as mishratejash01, one file per commit). Database changes now go to the Hostinger database (`docker exec -i eternity-db psql`), never the cloud project.
- **Access:** tokens the owner pastes are never written here or in git; he was told to replace them after use. A new session asks him for access when needed.

### 0.4 Done on 6 Dec 2026, and what changed from version 2

**Decisions changed by the owner (6 Dec):** the database goes on the **existing** Hostinger KVM 8 (62.72.29.5, shared with Quiz
Space, SSP, tid and Jitsi) in its own capped space, not on a new server. A **new Cloudflare account, "Eternitysaas"**, is the final
one: everything moves there. Work is committed by mishratejash01, one file per commit. Roshan's team is on holiday; nobody else
pushes until this is done.

**Done:**
1. **Cloudflare:** `campustwin.org` moved to the Eternitysaas account (nameservers changed at GoDaddy, zone active 6 Dec ~03:30
   IST). All Workers deployed there: `tsnms-erp` (CampusTwin), `eternity-hr`, `-finance`, `-alumni`, `-desk`, `-ops`,
   `-placement`, `eternity-site`, and `campustwin-site` (the campustwin.org home and marketing pages, copied from the live site
   because their source is not in this repository). TLS strict, HTTPS always, TLS 1.2+. Secrets are now runtime Worker secrets,
   not written into the build.
2. **Database:** moved off the Supabase cloud to Eternity's own Supabase on Hostinger, **live since 6 Dec 04:13 IST**, the cloud
   read-only for 3 minutes. Everything about it: `deploy/eternity-db/README.md`. Proven equal to the cloud line by line (32,011
   lines), same-user permission test equal (16 users x 47 tables), vault re-created (9 of 9 values equal), nobody signed out
   (address `uiakimzaixtfcklqlwqz.campustwin.org` keeps the cookie name; the cloud's ES256 and HS256 tokens still accepted).
   Hourly encrypted backups to R2. The cloud stays read-only for 7 days as the undo, then is deleted.

**Corrections from the advisor review (Fable 5.2, 6 Dec), now part of the plan:**
- On a 3-CPU / 7 GB slice of the shared machine expect about 35-40 % of section 6: roughly **3,000-4,500 people active at once**.
  Fine for pilots, not lakhs. Move Eternity to its own server when any trigger in `deploy/eternity-db/README.md` fires, and
  before the first paying customer's exam or result day.
- Workers reach Postgres through the **tunnel + PostgREST**, not Hyperdrive (the SQL reads request headers and token claims
  PostgREST sets; Hyperdrive's cache is unsafe with RLS). Hyperdrive later only for queue consumers.
- **No live standby on Oracle:** it is ARM; physical replication across processor types breaks trigram indexes. Oracle can hold
  backup copies only. A real standby is an x86 server.
- **Claims-based RLS must carry a version number** checked by one primary-key lookup (one sign-in can span institutions; the
  school comes from the site address), so removing a role bites on the next query.
- "Every few seconds" jobs need a Durable Object alarm (cron triggers are one minute at least).

**Still open (owner / Roshan):** Microsoft sign-in secret (`MS_CLIENT_SECRET`), demo passwords, the old account's Worker secrets
and R2 files (a read token for the old Cloudflare account), GitHub Actions secrets (`CLOUDFLARE_API_TOKEN`,
`CLOUDFLARE_ACCOUNT_ID`, `NEXT_PUBLIC_SUPABASE_URL`) so CI deploys to the new account and address, Cloudflare Access switched on
(for the database dashboard), and a copy of the backup passphrase kept off the server.

**Next in the build (section 15, adjusted):** CI for every app with a psql migration runner against the new database; alerts
and an outside uptime check; then Queues in place of pg_net and the minute jobs, the trigger diet, RLS claims with differential
tests, per-person snapshots, edge micro-cache and load shedding (section 4), each proven by a load test on the capped slice.

---

## 1. The products

| Product | What it does | Code (files / `.rpc` / `.from` sites) | Database schema (tables, size, functions) | Pages / API routes | Domain (its own Cloudflare Worker) |
|---|---|---|---|---|---|
| CampusTwin | Academic ERP: admissions, students, attendance, timetables, lessons, homework, online tests, exams, results, report cards, transcripts, fees, transport, hostel, library, TALK forum, discussion boards. Editions school / college / university (`src/editions/*`, kept apart by `scripts/arch/check-boundaries.mjs`). | `src/` (829 files; ~2,300 rpc and ~2,556 from sites across the repo) | `public` 87 t / 10 MB / 1,261 fn; `acad` 73 t / 131 MB; `exam` 60 t / 33 MB; `fees` 22 t / 7 MB; `talk`; `comms`; `app` (435 shared helper functions) | 164 / 25 | `*.campustwin.org/*`, `campustwin.org/auth/*` (Worker `tsnms-erp`) |
| HRMS | Staff, attendance and shifts, leave, payroll with Indian statutory (PF, ESI, PT, LWF, TDS), payouts, recruitment and careers, chat, meetings | `apps/hr` (362 / 438 / 336) | `hr` 182 t / 26 MB / **723 fn** | 124 / 45 | `hrms.campustwin.org` |
| Finance | Books, vouchers, GL, bank statements, tax, reports | `apps/finance` (276 / 222 / 304) | `fin` 117 t / 35 MB / 451 fn | 122 / 21 | `finance.campustwin.org` |
| Alumni | Graduate network: join, donations, events, albums, committees, chat, meetings | `apps/alumni` (240 / 251 / 201) | `alum` 112 t / 10 MB / 388 fn | 91 / 24 | `alumni.campustwin.org` |
| Desk | Help desk: tickets, inbound email, help centre, tracking links, SLA | `apps/desk` (196 / 179 / 198) + `apps/desk-mail` | `desk` 93 t / 9 MB / 309 fn | 58 / 21 | `desk.campustwin.org`; mail on `mail.campustwin.org` |
| Ops | Transport (bus GPS), mess, visitors, front desk, facilities, preventive maintenance | `apps/ops` (203 / 159 / 161) | `ops` 75 t / 14 MB (logic in `app.*`) | 77 / 9 | `ops.campustwin.org` |
| Placement | Placement drives, public applications, aptitude tests, company webhooks | `apps/placement` (241 / 311 / 145) | `plc` 92 t / 11 MB / 434 fn | 85 / 18 | `placement.campustwin.org` |
| Eternity site | Marketing site | `apps/eternity-site` (static) | — | static | `eternity.campustwin.org` |
| Eternity ID / core | One sign-in, organisations, products, plans, subscriptions, devices, passkeys, cross-product links | shared code copied into each app | `core` 40 t / 110 fn; `auth`; `audit` | — | each app has its own login, signup, set-password, two-step and device pages |

**Planning docs in the repo:** `docs/strategy/erp-blueprint.md`, `docs/eternity/build-plan.md`, `docs/campustwin/roadmap.md`.

---

## 2. What exists today (measured 3 Dec 2026)

Repository `main` at `565f23f5`, 681 commits, about 215,000 lines of TypeScript. Live database: Postgres 17.12, Supabase project `uiakimzaixtfcklqlwqz` (`ap-south-1`, created 23 Nov 2026). `.env.example` still names an older project `qyiqdwrjtgdzocoffzvk`, and so does `scripts/apply-sql.mjs`'s default.

### 2.1 Code, hosting and delivery
- **Stack:**
  - Next.js 16.4 and React 19.2 in every app, built with `@opennextjs/cloudflare` and deployed with `wrangler` as one Worker per product.
  - A `vercel.json` (region `bom1`) exists but is not the live path.
- **Built around the Cloudflare Workers FREE plan** (10 ms CPU per request, 100,000 requests a day per account):
  - `cf-worker.ts` loads and prepares the Next server at Worker start-up.
  - `src/lib/supabase/server.ts` caches verified tokens per isolate.
  - `src/lib/supabase/raw-fetch.ts` bypasses Next's fetch wrapper.
- **Deployment:**
  - Only CampusTwin deploys automatically: `.github/workflows/deploy.yml` runs on push to `main` (ignores `apps/**` and `docs/**`): boundary check, then `opennextjs-cloudflare build`, then `scripts/patch-worker.mjs`, then `wrangler deploy`. Build-time secrets go into `.env.production.local`, so `NEXT_PUBLIC_*` values are baked into the build.
  - **The other six apps deploy by hand** (`npm run deploy` = `opennextjs-cloudflare build && wrangler deploy` in each app folder).
  - `apps/desk-mail` deploys with `wrangler deploy`.
- **Shared code is copied, not shared:** each app has its own `src/lib` (HR 53 files, Placement 47, Alumni 43, Desk 41, Finance 38, Ops 36), with its own Supabase client (`apps/hr/src/lib/supabase.ts`, `service.ts`, ...). There is no shared package.
- **Migrations:**
  - 609 SQL files in `supabase/migrations` (latest `0811_talk_mentions_list.sql`), with `supabase/rollback`.
  - Applied **live** through the Supabase Management API (`scripts/apply-sql.mjs`), sometimes during the day; some ran 13.8–46 s (max 139 s).
  - **This path does not exist on self-hosted Supabase.**
- **Tests:** about **402 SQL self-tests** (`scripts/test-*.sql`). Each opens a transaction, builds sample institutions and users, checks permissions and behaviour, and rolls back. **They are not run in CI.** There is also `scripts/e2e*`, a bench script and 28 demo scripts.
- **Sign-in:**
  - `src/proxy.ts` (Next 16 middleware) refreshes the Supabase session cookie and gates `/login`.
  - It has a fast path for tokens already verified in the isolate, and uses `getClaims` against Supabase's **asymmetric signing keys (JWKS)**.
  - The cookie is shared across `*.campustwin.org` (`src/lib/supabase/cookie-domain.ts`).
  - Passkeys (WebAuthn, `@simplewebauthn`), two-step, devices and MFA backup codes are in `core`.
  - Google and Microsoft OAuth are used.
- **Data access:**
  - Pages, server actions and API routes call PostgREST with the user's JWT.
  - The service-role key is used in a few server paths (payments, sign-in completion, `/api/v1/[...path]`, two-step, GPS ingest).
- **Caching:**
  - Only `src/lib/isolate-cache.ts` (per-isolate memory).
  - `open-next.config.ts` uses defaults.
  - `cf-worker.ts` already exports `DOQueueHandler`, `DOShardedTagCache` and `BucketCachePurge` from OpenNext.
- **Live features: the browser talks straight to the database and polls,** to save Worker requests on the free plan:
  - `src/lib/test-live.ts` (online tests: answer saves, check-ins, page-leave, next question)
  - `src/lib/talk-live.ts` (TALK forum)
  - `src/lib/board-live.ts` (course boards)
  - Polling or interval screens: transport (`fleet-board`, `conductor-console`, `transport-card`, `ride-tracker`), `tests.tsx`, proctor (`panel`, `proctor`), `talk/thread.tsx`, `fees/auto-refresh.tsx`.
  - Supabase Realtime: `postgres_changes` on `ops.bus_live` and `ops.trip_stop_event`; Broadcast (`realtime.messages_*` daily partitions) for chat.
- **Files:** Cloudflare R2 only (Worker bindings; private files through short signed links on media.campustwin.org or the institution's own address, src/core/file-token.ts), Cloudinary (images). No Google Drive / OneDrive storage (13 Dec 2026).
- **Heavy work in requests:** XLSX/CSV parsing (`src/lib/xlsx-read.ts`, `apps/finance/src/lib/bank/xls*.ts`, `apps/hr/src/lib/punch-file.ts`), PDF building (`jspdf`, report cards, ID cards), the timetable solver (`src/lib/timetable-solver.ts`).
- **Outside services:** Razorpay and Cashfree (payments, HR payouts), MSG91 and Twilio (SMS), WhatsApp, Resend (email), Zoom / Jitsi / Google Meet links (meetings).
- **Supabase Edge Functions:** `absence-email`, `monthly-report`, `transport-alert`.

### 2.2 Special endpoints per product
- **HRMS `/iclock/*`:** ZKTeco ADMS biometric machines push punches (`cdata` POST ATTLOG) and poll for commands (`getrequest`, roughly every 30 s per machine); `devicecmd` is a stub. `/api/punch/[token]` is phone check-in. `lib/punch-ingest.ts`.
- **Ops `/api/gps`:** Traccar / OsmAnd trackers post positions with a tracker secret (no sign-in). **One `opsg_gps_ingest` rpc (service role) per post**; the per-address rate limit is kept in the database (migration 0423).
- **Desk-mail Worker:**
  - Cloudflare Email Routing catch-all on `mail.campustwin.org`.
  - Rejects at SMTP time: size, domain, unknown address. Limits: 20 MB raw, 10 attachments, 10 MB each.
  - Raw mail and attachments go to a private R2 bucket, then **one HMAC-signed call** to `desk.campustwin.org/api/mail/ingest`.
  - It holds no database key, and has its own tests.
- **Placement:** public `apply` and `claim`, drives with deadlines (`plc-drive-deadlines` every 10 min), aptitude tests (`plc._test_finish_due` every 5 min), company `webhooks`.
- **Every product:** `/api/v1` public API, `eternity-products` (product switcher), data exports, `go` links.

### 2.3 The live database

| Measure | Value |
|---|---|
| Size | **398 MB** (acad 131 MB, fin 35, exam 33, hr 26, audit 15, ops 14, plc 11, public 10, alum 10, desk 9, fees 7, core 6) |
| Compute | `shared_buffers` 224 MB, `effective_cache_size` 384 MB, `max_connections` 60, `work_mem` ~2 MB: Supabase **Micro** (1 GB). No add-ons. Supavisor in transaction mode on 6543. |
| Users and tenants | 140 auth users (123 active in 7 days); 16 organisations; 8 products; 20 subscriptions |
| Logic | 1,261 fn in `public`, 723 `hr`, 451 `fin`, 435 `app`, 434 `plc`, 388 `alum`, 309 `desk`, 110 `core`; **1,643 RLS policies**; **1,600 triggers** |
| Extensions | plpgsql, pg_stat_statements (in schema `extensions`), uuid-ossp, pgcrypto, supabase_vault, pg_trgm, **pg_cron**, **pg_net**, btree_gist |
| Biggest tables | `acad.attendance_record` ~338k rows / 110 MB; `exam.mark` ~139k / 25 MB; `fin.audit_event_2026_12` 11 MB; `acad.absence_notice` ~49k / 11 MB. Audit tables partitioned by month. |
| Indexes | 3,046, of which **705 never used** |
| Cache hit, dead rows | 99.96%; ~33,000 dead rows |
| Load by product (PostgREST) | CampusTwin far ahead, then HR, Finance, Desk, Alumni, Ops, Placement |

**Tenancy:**
- `org_id` on 594 tables and `school_id` on 341, with `tenant_isolation` policies such as `school_id = (select current_school_id())`.
- Helpers are `STABLE SECURITY DEFINER` and wrapped in `(select ...)`, so they run once per query.
- But `public.current_school_id()` reads `public.profile` and `public.current_membership()` (plus campus switch, support mode and second-step check) **on every query**.
- Example policies on `acad.attendance_record`: `attendance_read` (`is_admin_scope()` or `my_owned_students()` or `my_taught_sections()`), `attendance_write` (`my_ct_section_years()`), `management_read`, `tenant_isolation`.
- `core` contains: organisation, membership, product, plan, subscription, account_subscription, institution_account, passkey and passkey_challenge, device / device_session / device_signin, mfa_backup_code, second_step_done, auth_throttle, feature_switch, signup_intent, reserved_name, and the `link_*` tables (cross-product links: link_def, link_event, link_delivery, link_staff, link_fin_*, ...).

**80 `pg_cron` jobs:**
- **~20 every minute:**
  - `notifications-dispatch`; `notifications-fanout` (`fan_out_notifications(500)` + `complete_log_deliveries()`)
  - `link-dispatch`
  - `transport-alert-drain`
  - `ct-`, `desk-`, `fin-`, `hr-`, `plc-`, `alum-webhook-dispatch`
- Every 5 to 30 minutes: `desk-sweep`, `plc-test-finish`, `payment-orders-expire`, `alum-payments-expire`, `transport-close-stale`, `alum-event-reminders`, `ops-hostel-overdue`, `ops-due-alerts`, `plc-drive-deadlines`, `plc-reminders`, `plc-signup-cleanup`.
- Many nightly: late fees, fees to finance, HR accruals and separations, finance recurring and depth jobs, purges, privacy sweeps, and a **`*_demo_rebuild` for every product** (18:35–18:55 UTC).
- **HTTP out is sent from inside the database with pg_net.**

**Where the database spends time** (`extensions.pg_stat_statements` since 23 Nov):

| Query | Calls | Mean | Max |
|---|---|---|---|
| PostgREST `DELETE FROM public.staff` | 801 | **2.6 s** | 8.0 s |
| Realtime WAL reading | 74,196 | 15 ms | 13.4 s |
| PostgREST schema-cache introspection | 955 | 1.0 s | 7.6 s |
| `public.talk_waiting()` | 155 | **4.8 s** | 7.9 s |
| `drain_transport_alerts()` | 14,360 | 37 ms | 9.5 s |
| `desk.sweep()` | 686 | 639 ms | 11.9 s |
| PostgREST `DELETE FROM public.profile` | 1,094 | 346 ms | 6.7 s |
| Migrations and DO blocks run live | 8 / 26 | 46 s / 13.8 s | 117 s / 139 s |
| `select name from pg_timezone_names` | 953 | 367 ms | |
| `my_unread_notifications()` | 6,956 | 49 ms | |
| `*_webhook_dispatch` (5 products) | 3,000–4,200 each | 78–101 ms | |
| `dispatch_notifications()`, `fan_out_notifications()` | ~9,600 each | 31–33 ms | |
| `talk_unread_count()` | 1,001 | 315 ms | |

### 2.4 Already done well
- Tenant isolation in the database, with efficient once-per-query helpers.
- Monthly audit partitions.
- No auth-server round trip per page.
- One Worker per product.
- Files on R2.
- The desk-mail Worker is a model design (reject early, store in R2, one signed call).
- Report cards published as frozen snapshots.
- 402 SQL permission tests exist.

---

## 3. What breaks first (in order)

1. **Workers free plan:** 100,000 requests a day for the whole account (all products together) and 10 ms CPU. A few thousand users on one morning use it up, and **every product fails until 00:00 UTC**. Heavy pages fail at random.
2. **One Micro database for eight products** (1 GB RAM, 60 connections), plus cron, Realtime and triggers. Attendance grows ~1.6 crore rows a year per lakh students.
3. **Polling for badges and counts** from every open screen (~1,700 queries a second at 50,000 screens). `talk_waiting` at 4.8 s.
4. **Realtime `postgres_changes`:** it checks every change against every subscriber's RLS, and is already the second-heaviest load.
5. **Background work and HTTP out inside the database** (pg_cron + pg_net), competing with users.
6. **Per-event writes from devices:** every GPS post, every biometric batch and poll, every exam answer.
7. **Heavy work inside requests:** PDFs, imports, the solver, payroll.
8. **Releases and migrations:** manual deploys for six apps, live daytime migrations with long locks, no CI tests.
9. **Plain `bigint` IDs:** they would collide once a second server (cell) exists.

---

## 4. The design for ONE KVM 8 + Cloudflare

**Principle:**
- Cloudflare does everything that is repeated, live, bursty or slow.
- The one VPS does only what must be a database: the record of truth.
- Inside the VPS, heavy work is fenced off so it can never starve users.

```
Users (students, parents, teachers, staff, alumni, companies) · devices (biometric machines, bus trackers) · email
                                   │
                      Cloudflare (nearest city in India)
  WAF · rate limits · Turnstile on public forms · CDN · Email Routing (desk-mail)
  ├─ Workers, PAID plan, Smart Placement, gradual deployments: one per product
  ├─ KV: settings, branding, timetables, menus, fee heads, subscriptions and feature switches,
  │       device and tracker registries, the cell directory
  ├─ Durable Objects: exam sittings and rooms, bus trips, chat rooms, per-person badges, Desk SLA timers, live boards
  ├─ Queues: notifications, webhooks, link events, punches, mail-in, imports, payroll, payouts, PDFs, reports, exam submissions
  └─ R2: files, results per student, PDFs, report outputs, page cache, DATABASE BACKUPS (WAL + base)
                                   │  Cloudflare Tunnel (no open web ports on the VPS)
           ┌───────────────────────┴────────────────────────────────────────┐
           │  Hostinger KVM 8 (Eternity only)                                │
           │  Postgres 17 (the record) ◄── PostgREST "web" (users)            │
           │                         ◄── PostgREST "jobs" (queue consumers)  │
           │                         ◄── PostgREST "reports" (async reports) │
           │  GoTrue (auth) · Kong · cloudflared · WAL-G · exporters         │
           │  Sandbox container (staging + demo, hard CPU/RAM caps)          │
           └──────────────────────────────────────────────────────────────────┘
```

### 4.1 The seven rules
1. **Build once, serve many times:** results, timetables, notices, papers, closed reports.
2. **Push, don't poll:** Durable Objects push changes.
3. **Write in batches:** attendance per class, exam answers, GPS, punches.
4. **Slow work never sits in a page:** Queues.
5. **Do it before the peak:** publish results, release papers, run payroll ahead of time.
6. **Keep the database small and lean:** partition, archive, drop unused indexes.
7. **Measure before spending:** load tests decide when to buy more.

### 4.2 Cloudflare (all products)
- **Workers paid plan:** $5 a month for the account, 10 million requests included, then about $0.30 per million. CPU up to minutes. This removes both free-plan walls. The free-plan CPU tricks stay; they save money.
- **Smart Placement** on every product Worker, so pages that call the database several times in a row run near the Mumbai VPS.
- **Gradual deployments** (Worker versions released to a percentage of traffic first) for every app, with instant rollback.
- **OpenNext shared cache in R2,** with the tag cache in a Durable Object (`DOShardedTagCache` already exported). For public and help pages, careers, alumni public pages, the Desk help centre and the Eternity site.
- **Security at the edge:**
  - WAF managed rules.
  - Rate limits on sign-in, OTP, signup, set-password, public forms, `/api/v1`, `/api/gps` and `/iclock/*`.
  - **Turnstile** (free, no puzzle) on public forms: apply, join, signup, give, careers, help-centre submit.
  - Cloudflare Access in front of Studio and admin tools.
- **KV:**
  - Data the same for everyone that changes rarely, with versioned keys bumped on save.
  - Organisation subscriptions and feature switches.
  - The **biometric machine registry** (serial → organisation) and the **GPS tracker registry** (secret → trip).
  - The cell directory.
- **Durable Objects** (section 4.5), **Queues** (4.6), **R2** (files, per-student results, PDFs, report outputs, page cache, backups).
- **Not used:** Cloudflare Waiting Room (enterprise), managed Redis, Kafka.

### 4.3 The VPS: what runs on it, and its budget

All in Docker (the self-hosted Supabase compose, trimmed). **No web ports are open:** traffic arrives only through **Cloudflare Tunnel** (`cloudflared`). SSH by key only, from allowed addresses, plus fail2ban, unattended security updates and time sync.

| Service | Purpose | Memory (about) | Notes |
|---|---|---|---|
| Postgres 17 (Supabase image, same extensions) | the record | `shared_buffers` 8 GB + backends ~3–4 GB | the bulk of CPU |
| PostgREST **web** | user traffic from all product Workers | ~200 MB | built-in pool ~30 connections |
| PostgREST **jobs** | queue consumers (service role) | ~150 MB | pool ~10; `statement_timeout` 60 s |
| PostgREST **reports** | async heavy reads | ~150 MB | pool **2–3**; `statement_timeout` 10 min; read-only role |
| GoTrue | Eternity ID sign-in (central for all products and, later, all cells) | ~100 MB | same signing keys trusted everywhere |
| Kong | the gateway paths `supabase-js` expects (`/rest/v1`, `/auth/v1`) | ~300 MB | can be replaced by cloudflared path routing later |
| cloudflared | the tunnel | ~100 MB | 2 replicas for resilience |
| WAL-G | continuous backups to R2 | small | |
| node / postgres exporters | metrics | small | |
| **Sandbox** (Postgres + PostgREST + GoTrue) | staging and all demo organisations | **hard cap: 1 vCPU, 3 GB** | demo rebuilds and tests never touch production |
| OS page cache | the rest (~12–15 GB) | — | keeps data and indexes hot |

**Not run on the VPS:**
- Supabase Realtime (replaced by Durable Objects)
- Storage API (R2)
- Edge Runtime (Workers)
- Studio, which is started only when needed, behind Cloudflare Access

**Postgres settings for 8 vCPU / 32 GB / NVMe** (starting values; load tests tune them):
- `shared_buffers` 8GB, `effective_cache_size` 20GB, `work_mem` 16MB, `maintenance_work_mem` 1GB
- `max_connections` 120
- `random_page_cost` 1.1, `effective_io_concurrency` 200
- `wal_compression` on, `max_wal_size` 8GB, `checkpoint_timeout` 15min, `checkpoint_completion_target` 0.9
- `max_parallel_workers_per_gather` 2
- `jit` off (short OLTP queries)
- Autovacuum tuned per big table (scale factor ~0.02)
- `huge_pages` try
- `track_io_timing` on

**Workload fences inside one server (the key to one-server efficiency).** There is no read replica, so isolation comes from **connection and time limits per role**:
- **Web** (`authenticator` via PostgREST web): `statement_timeout` 15 s. Never waits behind reports.
- **Jobs** (queue consumers): their own small pool. They can be slow, but never take web connections.
- **Reports** (PostgREST reports, read-only role): at most 2–3 running at once. Heavy reports queue up instead of piling onto the processor (Zerodha's DungBeetle pattern, section 11).
- **Cron:** only light in-database jobs, and the heavy nightly ones after 23:00 IST.
- **Migrations:** at night only, with `lock_timeout` 5 s and `statement_timeout`.

**Single-server risk, stated honestly, and how it is covered:**
- **Backups:**
  - **WAL-G** sends every change (WAL) to R2 continuously, plus a nightly base backup (restore to any minute; RPO about a minute).
  - A weekly logical dump (`pg_dump`) to R2 with a different tool, as a second line.
  - Hostinger snapshots as a third line.
  - Self-hosted Supabase has **no built-in backups**; this must be built (section 11).
- **Restore runbook and monthly drill:** a new Hostinger VPS from the runbook, restore from R2, switch the tunnel. Measure the real time; expect 1–2 hours at today's size.
- **Degraded mode while the database is down:** Cloudflare keeps serving published results, static and public pages, KV data, and a status message. Durable Objects keep exam answers safe and write them later. Queues hold messages and retry.
- **The first purchase when revenue starts: a second small VPS as a live standby** (streaming replica). It cuts downtime from hours to minutes. It is the most valuable extra spend, but it is not part of today's budget.

### 4.4 Database work (all products)
- **Sign-in token claims** (a GoTrue auth hook): `org_id`, `school_id`, role, campus, the guardian's children, the products subscribed and the cell. Rewrite `current_school_id()` and the role helpers to read claims, with the current lookups only as a fallback. This removes `profile` / `current_membership` reads from every query in every product.
- **Partition by time and archive closed years to R2:**
  - `acad.attendance_record`, `exam.mark`, `comms.notification_delivery`, transport positions, `hr` attendance and punches, `fin.gl_entry`
  - every `*_audit_event` (already monthly)
- **Summary tables:**
  - Finance balances per account per period, updated when vouchers post
  - attendance per student per month
  - fees pending per student
  - HR leave balances
  - dashboard counters
- **Drop the 705 unused indexes** after a month of measurement.
- **Fix the known slow functions,** each with a measured before and after:
  - `talk_waiting` (4.8 s), staff delete (2.6 s, cascades and triggers), profile delete (346 ms)
  - `talk_unread_count` (315 ms), `my_unread_notifications`
  - `desk.sweep` (639 ms), the webhook dispatchers
  - `pg_timezone_names` reads (cache them)
  - PostgREST schema-cache reloads (reload only after migrations)
- **One call per page** on the busiest pages of every product: combine sequential calls into one function that returns what the page needs.
- **Global IDs before any second server:** each server gets its own sequence range, or UUIDs for new keys.

### 4.5 Durable Objects (not a database copy)
A Durable Object is a tiny server for **one live thing**: memory, a small storage of its own, and WebSocket connections (hibernating, so idle connections cost nothing). It reads its starting data from Postgres once, keeps live state, and writes the important parts back. Postgres stays the only full record.

| Durable Object | One per | Holds and does | Products | Replaces |
|---|---|---|---|---|
| Exam sitting | student attempt | server timer, answers (stored before acknowledging), tab switches; auto-submit at time-out; batch writes each minute and on submit | CampusTwin tests, Placement aptitude tests | `test-live.ts` saves, `plc._test_finish_due` |
| Exam room | running test | who is online, current question, page-leaves; live to invigilators | CampusTwin, Placement | proctor polling |
| Bus trip | trip | trackers post here (found through the KV registry); latest position in memory; pushes to parents and the fleet board; one position a minute to Postgres; per-tracker rate limit | Ops, CampusTwin transport | `/api/gps` → `opsg_gps_ingest` per post; Realtime on `ops.bus_live` |
| Chat room | topic, board, staff chat, alumni chat | who is connected, new messages, typing | CampusTwin TALK and boards, HRMS chat, Alumni chat | thread polling, Realtime Broadcast |
| Person's inbox | signed-in person | unread counts (notifications, chat, approvals), pushed to open screens | all products | `my_unread_notifications`, `talk_unread_count`, `talk_waiting` |
| Ticket timer | Desk ticket with an SLA | an alarm at the due time | Desk | `desk.sweep()` scanning every 5 minutes |
| Live board | institution, for big days | results opened, fees paid, punches today | all | dashboards re-counting |
| Page cache tags | site-wide | OpenNext tag cache | all | — |

### 4.6 Queues (the backbone for all background work)
The database keeps writing outbox rows as today. A small Worker moves new rows to Queues every few seconds, or the write path enqueues directly. **The ~20 every-minute pg_cron dispatchers and all pg_net HTTP calls are retired.** pg_cron keeps only light in-database jobs.

| Queue | Producers | Consumer does | Notes |
|---|---|---|---|
| notify | every product's `comms` outbox | push (free), WhatsApp, email (Resend), SMS (MSG91/Twilio) by preference; daily digests | push first, SMS last (cost) |
| webhooks-<product> | ct, hr, fin, desk, plc, alum | signed delivery, retries, dead letters | replaces the six minute dispatchers |
| links | `core.link_*` | cross-product events inside one organisation (HR staff → CampusTwin, fees → Finance, ...) | replaces `link-dispatch` |
| punches | HRMS `/iclock/cdata`, `/api/punch` | bulk-insert punches per organisation, idempotent on (device, user, time); compute attendance | machine polls answered from KV |
| mail-in | desk-mail Worker | create the ticket or thread from the R2 message | replaces the direct signed call |
| imports | Finance bank statements, HR punch files, student and staff imports, all XLSX/CSV | parse from R2 and post in batches with progress | out of the request |
| payroll | HRMS | one job per organisation per run; payslip PDFs and bank files to R2; statutory files | night or a chosen window |
| payouts | HRMS (Razorpay) | record first, then call the gateway with an idempotency key, then confirm by webhook | never double-pay |
| payments-in | Razorpay / Cashfree webhooks (fees, donations, subscriptions) | idempotent posting; receipts as PDFs to R2 | |
| documents | report cards, ID cards, certificates, transcripts, timetable solve | build into R2, notify | out of the request |
| reports | every product's heavy reports and exports | run on PostgREST **reports** (2–3 at a time), write CSV/XLSX/PDF/JSON to R2, notify with a link | the DungBeetle pattern |
| exam-submit | exam-sitting Durable Objects | final save and marking | |

Consumers are idempotent, retry with backoff, and send failures to dead-letter queues with alerts. The three Supabase Edge Functions (`absence-email`, `monthly-report`, `transport-alert`) become Queue consumers.

### 4.7 The shared platform
- **Eternity ID:**
  - One GoTrue for all products, with the `.campustwin.org` cookie.
  - Each app's proxy checks tokens without a database call.
  - Passkeys, devices, two-step and MFA stay in `core`.
  - When more servers exist, every server trusts the same signing keys (JWKS), and the token carries the cell.
- **Organisations, products, plans, subscriptions:** in `core`, cached in KV per organisation. **Plan limits are enforced** (users, storage, message credits) and usage is metered for billing (Workers Analytics Engine or a counters table).
- **Public APIs (`/api/v1`):** per-organisation keys, rate limits per key at the edge, large exports through the reports queue.
- **Demo organisations:** moved to the **sandbox** container, so the nightly `*_demo_rebuild` never runs on production.
- **Shared code:** turn the copied `src/lib` pieces (Supabase clients, auth gate, second step, R2, notify, PDF, XLSX) into **shared workspace packages**, so a fix lands in every product at once.

---

## 5. Every product: its peaks and its design

**CampusTwin**
- *Morning attendance (8–9 am):* one save per class; absence alerts through the notify queue in batches; class lists and timetables from KV.
- *Result day (lakhs at 10:00):*
  - Publish (frozen snapshots already exist) runs a documents/reports job that writes **one file per student** to R2 (`results/<exam>/<student>.json` and `.pdf`, with that student's own subjects, marks, grades, rank and remarks).
  - At 10:00 the Worker verifies the JWT locally, takes the allowed child or children from the claims, and reads the file from R2.
  - **Zero database queries.**
  - Result links sent by WhatsApp/SMS carry an HMAC signature and an expiry, checked without the database.
  - A correction republishes one student's file with a new version.
  - R2 reads cost about $0.36 per million and downloads are free.
- *Online test day:*
  - The paper goes out encrypted a few minutes early, and the key is released at the start.
  - Per-student shuffle from a seed.
  - Exam-sitting and exam-room Durable Objects; batch writes; offline answers sync on reconnect.
- *Fee due date:* a light payment page; gateway webhooks through payments-in; receipts by the documents queue.
- *Admissions:* static form, Turnstile, documents straight to R2 (presigned), one small write.
- *TALK, boards and badges:* chat-room and inbox Durable Objects.
- *Timetable solver, report cards, ID cards:* documents queue.

**HRMS**
- *9–10 am punches:* machines poll `getrequest`, answered from the KV registry with no database call. ATTLOG batches go to the punches queue and bulk insert; duplicates are ignored. Phone punch takes the same path.
- *Payroll day:* the payroll queue, one job per organisation, in a chosen window. Payslips, bank files and statutory files (PF ECR, ESI, TDS) go to R2.
- *Payouts:* the payouts queue, with idempotency keys and webhook confirmation.
- *Careers:* CDN pages, Turnstile, resumes straight to R2.
- *Chat:* chat-room Durable Object. *Meetings:* links only (Zoom, Jitsi, Meet).
- *Reports:* the reports queue.

**Finance**
- *Bank and other imports:* the imports queue.
- *Reports* (trial balance, P&L, balance sheet, GL, GST/TDS): read the balances-per-period table. Big ones go through the reports queue to files. Closed periods are cached as files.
- *Month-end, year-end, tax dates:* heavy work queued; audit partitions archived after the year closes.

**Alumni**
- *Public pages:* CDN.
- *Donation drive:* small writes, payments-in queue, receipts by documents.
- *Mass mail to lakhs:* the notify queue within the mail provider's limits, with bounce and unsubscribe handling.
- *Albums:* photos straight to R2, resized once by a queue job.
- *Chat:* Durable Object.

**Desk**
- *Inbound mail:* desk-mail Worker → R2 → **mail-in queue** → ticket. Mail is never lost while Desk is busy or redeploying.
- *SLA:* ticket-timer Durable Object alarms instead of `desk.sweep()`.
- *Help centre:* CDN. *Tracking links:* signed.
- *Outgoing replies and webhooks:* queues.

**Ops**
- *Bus trackers:* post to the bus-trip Durable Object. Parents and the fleet board update live; one point a minute goes to Postgres.
- *Gate, visitors, mess, front desk, facilities:* small writes; retention jobs at night.

**Placement**
- *Drive opening* (thousands apply in minutes): static apply page, Turnstile, one small write, resumes straight to R2; shortlists and emails queued.
- *Aptitude tests:* the exam design.
- *Company webhooks and API:* queues out, rate limits in.

**Eternity site:** static on the CDN.

---

## 6. Capacity of the one KVM 8 (estimates until the load test)

**Method:**
- The database is the limit. Cloudflare scales by itself.
- One KVM 8 that also runs GoTrue, PostgREST, Kong, backups and the capped sandbox handles about **1,200–2,000 database requests a second** at under 60% CPU (shared vCPU, conservative).
- One active user is ~0.1 requests a second before the optimisations, ~0.03–0.05 after.
- ~10–15% of accounts are active at the busy hour.
- An organisation using all products adds ~20–30% over CampusTwin alone.

| | Design as planned | After the section 4.4 optimisations |
|---|---|---|
| People active at the same moment | ~8,000–12,000 | **~30,000–45,000** |
| Registered accounts (all products) | ~80,000–1.2 lakh | **~2.5–4 lakh** |
| Students (~2–2.5 accounts each) | ~35,000–50,000 | **~1–1.6 lakh** |
| Schools of ~1,000 students | ~35–50 | **~100–150** |
| Result day | no practical limit (R2/CDN) | same |
| Online exam at once | ~25,000–40,000 | same |
| Employees punching 9–10 am (HRMS) | lakhs (queued and batched) | same |
| Buses tracked live | thousands (Durable Objects) | same |

**Today, for comparison:** the free Workers plan stops at roughly 1,000–3,000 daily users across all products.

**Could be lower:** CPU steal on shared vCPU (~17% was once seen on another Hostinger VPS of the owner's); pages with 10+ calls or slow functions; big reports run outside the reports lane.

**When the server passes ~60% CPU at the peak hour,** buy the next server (section 8).

---

## 7. Production readiness: what must exist before selling

### 7.1 Reliability
- Targets: **99.5% availability** while on one server (honest), p95 page under 500 ms at peak, errors under 0.1%.
- Backups: WAL-G to R2 continuous plus nightly base, weekly `pg_dump` to R2, Hostinger snapshots. **A monthly restore drill** with the time recorded.
- Runbooks:
  - database down
  - disk full
  - restore to a new VPS
  - tunnel down
  - queue backlog
  - bad deploy rollback (gradual deployments)
  - bad migration rollback (`supabase/rollback` + PITR)
- A public status page, plus alerts to the owner's phone for: server down, disk over 80%, slow-query spikes, queue backlog or dead letters, backup failure, certificate or tunnel problems.

### 7.2 Release process
- **CI for every app** (today only CampusTwin deploys from CI; six apps deploy by hand):
  - GitHub Actions per app with path filters, typecheck, lint and build.
  - **The 402 SQL self-tests run against a throwaway Postgres with all migrations applied.**
  - Deploy to staging, then a gradual production rollout.
- **Migrations:**
  - The Management API path (`scripts/apply-sql.mjs`) is replaced with `psql` through the tunnel or SSH.
  - **Expand / contract**, because Workers and the database deploy separately: add first, switch the code, remove later.
  - At night, with `lock_timeout`, concurrent index builds and backfills in batches.
  - Rehearsed on staging with production-sized data.
- **Feature flags:** `core.feature_switch` already exists; use it for gradual product rollouts per organisation.

### 7.3 Security
- RLS stays the boundary; the 402 tests run on every change. The service-role key only in the Workers and consumers that need it.
- Tunnel-only VPS (no open web ports), SSH keys only.
- Secrets in Worker secrets; rotation dates recorded.
- Two-step and passkeys for admins (they exist).
- Audit logs (they exist, monthly partitions).
- WAF, rate limits and Turnstile.
- An outside penetration test before the first big customer.
- Backups encrypted (WAL-G encryption) in a private R2 bucket.

### 7.4 India compliance
- **DPDP Act and Rules 2025:**
  - The rules were notified 13 Nov 2025 and come in by phases. Children's data obligations (verifiable parental consent for under-18s) take effect later, reportedly after 18 months.
  - Educational institutions have purpose-based exemptions.
  - Eternity acts mostly as a **data processor** for each institution, which needs:
    - a data processing agreement template
    - consent and notice records where needed
    - data export and deletion tools per person and per organisation
    - breach notification steps
    - retention rules (some exist as cron privacy sweeps)
  - **Have a lawyer confirm** the exact duties and dates.
- **SMS:** TRAI DLT registration is required to send SMS in India:
  - entity registration
  - sender headers
  - every message template registered
  - unregistered templates are blocked by operators
  - newer rules add header suffixes by message type
  - plan for this before go-live, per institution or under Eternity
- **WhatsApp Business:** approved templates.
- **Email:** SPF, DKIM and DMARC on the sending domains.
- **Data location:** the VPS in Hostinger India. R2 stores objects where Cloudflare places them (location hints, not an India-only guarantee). Tell customers this plainly if they ask.

### 7.5 Selling
- Self-serve signup and onboarding (`core.signup_intent` and the signup pages exist).
- Subscription billing with GST invoices (Razorpay subscriptions).
- Plan limits enforced and usage metered (messages, storage, users).
- The Eternity site with pricing, a demo request, and a sandbox demo per product.
- Support through Eternity Desk itself; a public help centre; the status page.

---

## 8. Growing beyond one server (cells)

- **A cell** is a separate database server for a group of organisations. Everything on Cloudflare stays shared.
- **The directory** (organisation → cell) is central and cached in KV; the token carries the cell.
- **An organisation's products live together in its cell,** because cross-product links are inside one organisation and stay local transactions. Products stay separate schemas, so one can still be lifted out.
- **Why it keeps things fast:**
  - each database stays below ~60% CPU (latency is flat until ~60–70%, then climbs)
  - the working set stays in RAM (~0.1 ms instead of 1–10 ms from disk)
  - smaller tables and indexes, so vacuum keeps up
  - its own connections, WAL and locks
  - no noisy neighbours
- **Order of purchases when revenue allows:**
  1. A **standby** for the KVM 8 (failover in minutes).
  2. A **big university's own server** when one signs.
  3. A **second shared server** when the first passes ~60% at peak.
  4. A **business cell** for companies that buy only HRMS, Finance or Desk, so payroll and month-end never share a server with result day.
- **Hostinger VPS plans:** KVM 1 (1 vCPU / 4 GB / 50 GB), KVM 2 (2 / 8 / 100), KVM 4 (4 / 16 / 200), KVM 8 (8 / 32 / 400). KVM 8 is the largest, so beyond it the answer is another server.
- **Needed before the second server** (cheap now, expensive later):
  - global IDs
  - the directory and routing
  - a "move organisation" tool that moves all of one organisation's products
  - central auth trusted by every server

---

## 9. Moving from Supabase cloud to the VPS

1. **Set up the KVM 8** (section 4.3): the Docker stack with the same extensions, Postgres settings, the three PostgREST lanes, GoTrue, Kong, cloudflared (tunnel), WAL-G to R2, exporters, the sandbox container, the firewall (no web ports), SSH keys.
2. **Copy the database:**
   - all schemas, `auth` (users with password hashes, identities), `core` passkeys and devices, `vault` secrets, `storage` metadata if used, the `pg_cron` jobs
   - **switch cron off on the copy until the switch**
   - demo organisations go into the sandbox
3. **Check before the switch:**
   - **Sign-in tokens:** the code uses `getClaims` with Supabase's asymmetric keys (JWKS). Confirm self-hosted GoTrue can sign with the same keys; otherwise everyone signs in once after the switch, or the code verifies the new key type.
   - **JWT keys:** GoTrue and the PostgREST lanes must share the same keys.
   - **Rebuild every Worker** with the new URL and keys. `NEXT_PUBLIC_*` values are baked in at build time.
   - **OAuth:** Google and Microsoft redirect URLs point to the new auth address.
   - **Passkeys:** the relying-party ID is the domain, which is unchanged.
   - **The three Edge Functions** become Queue consumers.
   - **`scripts/apply-sql.mjs` and the Management API** are replaced by `psql`.
   - **Vault secrets** (pg_net and webhook keys) are carried over.
4. **Test every product** on the copy:
   - sign-in, two-step, passkeys
   - payments, payouts (test mode)
   - biometric push, GPS
   - desk-mail
   - each app's main pages
   - the 402 SQL tests
   - **the load test** (section 10)
5. **Night-time switch:** stop writes on cloud, take a final copy, point all Workers to the tunnel, enable cron. Keep Supabase cloud untouched for a week as the rollback.
6. **After:** the first restore drill from R2, then the alerts.

---

## 10. Load tests (all products)

Tool: k6 (or similar), from outside, against staging data the size of production, then a short run on production at night.

Scenarios:
1. 8–9 am attendance across all schools
2. Result day: lakhs of result opens in 10 minutes
3. A 20,000-student online test, including the start-second spike
4. Fee due date
5. Admissions form rush
6. HRMS: 9 am punches from all machines plus `getrequest` polls
7. A payroll run for the largest organisation
8. Finance month-end reports and a bank import
9. An Alumni donation drive plus a lakh-recipient mail
10. A Placement drive opening plus an aptitude test
11. GPS from all buses
12. A 5,000-email burst into Desk
13. Everything above at 50% at the same time, to find the real ceiling

Record: CPU, connections, p95 and p99 per page, queue lag, errors. Repeat after every big change.

---

## 11. Research: how the most efficient companies do it, and what we copy

| Company | What they do | What we copy |
|---|---|---|
| **Zerodha** (Indian broker, very lean) | Self-hosted Postgres with hundreds of billions of rows. **DungBeetle:** heavy SQL reports run as **queued async jobs**; results are written to a separate results store (millions of small ephemeral tables, wiped nightly) and served from there. Self-hosted tools instead of paid services. | The **reports queue** with 2–3 at a time and results as files in R2; self-hosting where it saves real money; build the boring tools ourselves. |
| **Stack Overflow** | Billions of views a month on ~25 servers, **vertical scaling and an obsession with performance**; web servers ran at 10–15% CPU; heavy caching; most caching done by the database's own memory. | Measure and optimise the top queries; big memory for Postgres; plenty of headroom (the 60% rule); caches with clear invalidation (versioned KV keys). |
| **37signals** (Basecamp, HEY) | Left AWS for their own servers: about $10M saved over 5 years, infrastructure cost roughly halved, and Basecamp Classic's median request fell from 67 ms to 19 ms. Notes that it needs people who can run servers. | Own server (Hostinger) for the database: cheaper and faster per rupee. Write runbooks and automate (backups, restores, deploys), because we are the operations team. |
| **Hotstar** (IPL, tens of millions at once) | Most traffic served from the CDN; capacity prepared **before** the match. | Result day from R2/CDN; results, papers and payroll prepared **before** the peak. |
| **Shopify** | Pods (fully isolated slices); moves hot stores to quiet pods before big sales. | Cells, and the "move organisation" tool before a big result or exam day. |
| **Canvas LMS** (Instructure) | Postgres sharded by account; big universities get their own database; small ones share; IDs made unique across shards. | A big university's own server; global IDs before the second server. |
| **Zoho** | Shared databases with an org filter on every query; own data centres; dedicated servers for big customers. | Our RLS model is the same; dedicated servers for big customers. |
| **Freshworks** (Freshdesk) | Bigger server, then read/write split and partitioning, then directory-based sharding by account; one writer + replicas per shard; **background jobs moved away from user traffic**; self-hosted DB platform. | Queues for all background work; a directory; a standby as the first extra server. |
| **Notion** | Sharded Postgres by workspace; 480 logical shards on 32 servers, later 96, without app changes. | Organisation as the split key; keep organisations movable. |
| **Figma** | Grew ~100× on Postgres; vertical first, then sharding behind its own proxy and pooler (DBProxy, PGKeeper). | Stay on Postgres; scale up before scaling out. |
| **Slack** | Cells after a partial outage; can drain a cell in 5 minutes. | Cells also contain failures. |
| **Cloudflare guidance** | Durable Objects for **per-entity state** (one object per user, room, document or tenant) and separating control from data; Hyperdrive pools and caches database connections from Workers and reaches private databases through Cloudflare Tunnel. | One Durable Object per exam, trip, room, person and ticket. Tunnel to the VPS. **Hyperdrive later** for server-side reads that can be cached (it needs care with RLS). |
| **Supabase / Postgres practice** | Hosted Supabase uses WAL-G for PITR. **Self-hosted Supabase has no backups unless you build them.** Restore time must be measured. PostgREST recommends its **built-in pool** over an external pooler. | WAL-G to R2 plus a monthly restore drill. PostgREST lanes with their own built-in pools, connected directly to Postgres. |

**The common lesson:**
- Do the work once, ahead of the peak.
- Keep the database for the record and protect it.
- Run background work and reports away from users.
- Measure everything and keep headroom.
- Own the cheap parts.
- Add servers only when the numbers say so.

**Sources:**

*Zerodha*
- [Zerodha tech blog](https://zerodha.tech/blog/hello-world/)
- [Software at Scale interview](https://dev.to/software-at-scale/software-at-scale-37-building-zerodha-with-kailash-nadh)
- [DungBeetle slides, IndiaFOSS 2024](https://nadh.in/files/indiafoss-2024-dungbeetle.pdf)
- [Zerodha's 7 million Postgres tables](https://engineeringatscale.substack.com/p/zerodha-seven-million-postgresql-tables)

*Stack Overflow*
- [Stack Overflow: the architecture, 2016 edition](https://nickcraver.com/blog/2016/02/17/stack-overflow-the-architecture-2016-edition/)
- [Stack Overflow app caching](https://nickcraver.com/blog/2019/08/06/stack-overflow-how-we-do-app-caching/)
- [StackOverflow update, High Scalability](https://highscalability.com/stackoverflow-update-560m-pageviews-a-month-25-servers-and-i/)

*37signals*
- [37signals cloud exit](https://basecamp.com/cloud-exit)
- [DHH: cloud exit pays off in performance too](https://world.hey.com/dhh/cloud-exit-pays-off-in-performance-too-4c53b697)
- [The big cloud exit FAQ](https://world.hey.com/dhh/the-big-cloud-exit-faq-20274010)

*Hotstar*
- [Hotstar and Akamai, 2019](https://www.akamai.com/newsroom/press-release/with-18.6-million-simultaneous-viewers-streaming-vivo-ipl-hotstar-shatters-viewership-record-again)
- [Scaling Hotstar for 10 million concurrent viewers](https://www.slideshare.net/AWSUsersGroupBengalu/scaling-hotstarcom-for-10-million-concurrent-viewers)

*Shopify, Canvas, Zoho, Freshworks*
- [Shopify pods](https://shopify.engineering/a-pods-architecture-to-allow-shopify-to-scale)
- [Instructure Switchman](https://github.com/cyanna/switchman)
- [Canvas architecture 2022](https://www.instructure.com/sites/default/files/file/2022-03/Canvas%20Architecture%20%282022%29.pdf)
- [Canvas shards per root account](https://community.canvaslms.com/t5/Data-and-Analytics-Group/Please-explain-how-to-use-quot-shards-quot-in-CD2-to-identify/m-p/571324)
- [Zoho CRM architecture](https://help.zoho.com/portal/en/kb/crm/getting-started/articles/zoho-crm-saas-architecture-and-deployment-options)
- [Zoho Creator infrastructure](https://help.zoho.com/portal/en/kb/creator/faqs/getting-started/articles/faq-infrastructures)
- [Freshdesk sharding](https://www.freshworks.com/freshdesk/product-updates/how-freshdesk-scaled-using-sharding-blog/)
- [Freshworks background jobs](https://www.freshworks.com/saas/eng-blogs/safeguardling-freshdesk-infra-from-bg-jobs-blog/)
- [Freshworks DBaaS](https://www.freshworks.com/saas/dbaas-origins-the-making-of-a-self-hosted-db-solution-blog)

*Notion, Figma, Slack, AWS*
- [Notion sharding](https://notion.com/blog/sharding-postgres-at-notion)
- [Notion re-shard](https://www.notion.com/blog/the-great-re-shard)
- [Figma scaling (Simon Willison)](https://simonwillison.net/2024/Mar/14/how-figmas-databases-team-lived-to-tell-the-scale)
- [Figma PGKeeper](https://www.figma.com/blog/pgkeeper-building-the-bouncer-we-needed-for-postgres/)
- [Slack cells](https://slack.engineering/slacks-migration-to-a-cellular-architecture/)
- [AWS cell-based architecture](https://docs.aws.amazon.com/wellarchitected/latest/reducing-scope-of-impact-with-cell-based-architecture/reducing-scope-of-impact-with-cell-based-architecture.html)

*Cloudflare*
- [Durable Objects rules](https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects)
- [Durable Objects architecture guidance](https://developers.cloudflare.com/durable-objects/best-practices/architecture-guidance/)
- [Cloudflare SaaS use cases](https://developers.cloudflare.com/use-cases/saas/)
- [How Hyperdrive works](https://developers.cloudflare.com/hyperdrive/concepts/how-hyperdrive-works/)
- [Hyperdrive with Tunnel to a private database](https://developers.cloudflare.com/hyperdrive/configuration/connect-to-private-database)

*Supabase, PostgREST, Postgres backups*
- [Supabase backups](https://supabase.com/docs/guides/platform/backups)
- [Supabase WAL-G](https://supabase.com/blog/continuous-postgresql-backup-walg)
- [Backing up self-hosted Supabase](https://simplebackups.com/blog/backup-self-hosted-supabase)
- [pgBackRest guide](https://ramnode.com/guides/series/postgres-superstack/pgbackrest)
- [PostgREST connection pool](https://docs.postgrest.org/en/v13/references/connection_pool.html)
- [PostgREST benchmark](https://github.com/PostgREST/postgrest-benchmark)

*India compliance*
- [DPDP Rules 2025 (LiveLaw)](https://www.livelaw.in/amp/top-stories/digital-personal-data-protection-rules-2025-notified-309928)
- [DPDP Rules (SCC Online)](https://www.scconline.com/blog/post/2025/12/26/digital-personal-data-protection-rules-2025-key-highlights/)
- [DPDP and children (ORF)](https://www.orfonline.org/expert-speak/dpdp-rules-and-the-future-of-child-data-safety)
- [TRAI DLT (Plivo)](https://plivo.com/docs/messaging/concepts/dlt-registration-process)
- [TRAI DLT (Infobip)](https://www.infobip.com/docs/essentials/asia-registration/dlt-registration)

---

## 12. Cost (rough monthly; confirm prices before buying)

| Item | About | Note |
|---|---|---|
| Cloudflare Workers paid plan | $5 + usage (roughly $5–40) | covers every product Worker, KV, Durable Objects and Queues base allowances; CDN traffic costs nothing extra |
| KV, Durable Objects, Queues beyond the allowance | a few dollars to a few tens | priced per use; hibernating Durable Objects cost nothing idle |
| R2 | a few dollars | files, results, PDFs, report outputs, backups; free downloads |
| Hostinger KVM 8 | a few thousand rupees | the only server |
| Monitoring and errors | ₹0 | Cloudflare analytics, Prometheus exporters + Grafana (on the VPS or Grafana Cloud free), a free error-tracker tier, a free uptime checker |
| SMS / WhatsApp / email | variable: the main running cost | push first, WhatsApp/email next, SMS last; digests |
| **First extra spend when revenue starts** | a standby VPS | failover in minutes instead of hours |

**Deliberately not paying for:** Supabase cloud large compute, managed Redis, Kafka, Cloudflare Waiting Room, expensive monitoring tools.

---

## 12A. Workers usage and cost per student (worked out 3 Dec 2026)

### 12A.1 Workers usage (example: 1 lakh students, ~2.5 lakh accounts, ~100 schools, all products)

**Assumptions:**
- 40% of accounts active on a school day.
- ~20 Worker requests each a day.
- 25 school days a month.
- Images, scripts and styles served as static assets (free, not counted as Worker requests).

| Item | Per month | Approximate extra cost above the $5 plan |
|---|---|---|
| Worker requests (pages, saves) | ~50 M (10 M included, then $0.30 per M) | ~$12 |
| Worker CPU (~20–40 ms a page) | ~1–2 billion CPU-ms (30 M included, then $0.02 per M) | ~$20–40 |
| HRMS biometric polls (2,000 machines) | 60–170 M requests depending on the poll interval | ~$15–50 (set the machines' poll interval to 1–2 min) |
| KV reads (in-isolate cache in front) | ~20 M (10 M included, $0.50 per M) | ~$5 |
| Durable Objects (buses ~36 M, exams, badges, chat; WebSocket messages billed 20:1) | ~40–60 M requests | ~$10–20 |
| Queues | ~9 M operations (1 M included, $0.40 per M) | ~$3 |
| R2 operations and storage (excluding the large-storage case below) | | ~$2–5 |
| **Total Cloudflare** | | **~$60–130 a month (≈ ₹5,300–11,400)** |

**Limits on the paid plan:**
- CPU per request: 30 s by default, up to 5 min.
- Memory: 128 MB per isolate.
- Worker size: up to 10 MB compressed (the free plan allows 3 MB).
- Subrequests: 1,000 per request.
- One Durable Object handles roughly 1,000 messages a second, so a 20,000-student exam room is split into room shards of ~1,000; attempts are separate objects anyway.

**Keeping the bill down:**
- Static assets for everything that isn't a page.
- CDN cache on public pages.
- Isolate cache in front of KV.
- No link prefetch on long lists.
- Biometric poll interval 1–2 min.
- GPS every 10–15 s.
- Cloudflare usage and billing alerts.

### 12A.2 Cost per student (approximate, $1 ≈ ₹88)

| Item | Per student per month at ~1 lakh students |
|---|---|
| Hostinger KVM 8 (₹2,000–5,000 a month, introductory vs renewal) | ₹0.02–0.05 |
| Cloudflare (12A.1) | ₹0.05–0.11 |
| R2 files at a realistic 50–300 MB kept per student | ₹0.07–0.40 |
| Backups, CDN downloads, monitoring | ~₹0.01 (downloads and monitoring free) |
| **Infrastructure** | **≈ ₹0.15–0.55 a month (₹2–7 a year)** |

**At smaller scale** the fixed costs weigh more:

| Students | Per student per month |
|---|---|
| 5,000 | ~₹0.8–1.3 |
| 25,000 | ~₹0.25–0.6 |
| 1 lakh | ~₹0.15–0.55 |

**Messages** (the main variable cost):
- Push: free.
- Email: ~₹0.03 each.
- WhatsApp utility: ~₹0.10–0.15 each.
- DLT SMS: ~₹0.15–0.25 each.

That comes to about ₹0–20 per student per year, depending on the channel mix. Bundle a message quota or sell credits.

**Not per student:**
- Payment gateway fees (~2%, normally borne by the payer or the institution; set this in the contract).
- People.
- One-time costs: penetration test, lawyer, DLT and WhatsApp setup.
- GST on purchases (input credit).

### 12A.3 The owner's "10 GB per student" storage idea

| Storage | Per GB per month | 10 GB per student per year | 1 lakh students full |
|---|---|---|---|
| R2 Standard | ~$0.015 (₹1.3) | ~₹158 | ~₹13 lakh a month |
| R2 Infrequent Access | ~$0.01 (₹0.9) | ~₹106 | ~₹9 lakh a month |
| Backblaze B2 (downloads through Cloudflare are free) | ~$0.006 (₹0.53) | ~₹63 | ~₹5.3 lakh a month |

**If fully used, storage would cost 50–100× everything else.** Students rarely fill it: homework, documents and photos are usually a few hundred MB to 1–2 GB a year; video is what fills it.

**Recommendation:**
- Sell it as "up to 10 GB per student" and **enforce it as a limit** with usage shown.
- Compress images and PDFs on upload, and store duplicates once.
- Video goes to YouTube (unlisted) or a video service, keeping only the link.
- Move files older than a year to R2 Infrequent Access or B2 automatically.
- Set retention (for example homework after 2 years, also good for DPDP).
- Sell extra storage as an add-on.
- **Price as if the average student uses about 2 GB.**

**Realistic total:** ~₹5–55 per student per year (infrastructure ₹2–7, storage ₹3–30, messages ₹0–20). **Worst case,** everyone at 10 GB on R2 Standard: ~₹165–185.

**Next (not done yet):** research what other ERPs charge Indian universities and schools per student per year, and how they bundle messages and storage, before setting prices.

## 13. How the analysis was done (to repeat it)

- **Code:** `gh repo clone roshanyadav-2109/campustwinsystem ~/Downloads/campustwinsystem`, then greps and reads. Key files are named in sections 2.1 and 2.2.
- **Database** (read-only), through the Supabase Management API, with the token kept in a private file and never printed:
  - `GET /v1/projects`, `/v1/projects/<ref>`, `/billing/addons`, `/config/database/pooler`
  - `POST /v1/projects/<ref>/database/query` with `{"query": "...", "read_only": true}`
- **Queries used:**
  - `extensions.pg_stat_statements` (top time, calls, mean, max)
  - `pg_class` / `pg_total_relation_size` (sizes, by schema)
  - `cron.job`
  - `pg_policies`
  - `pg_get_functiondef`
  - `pg_stat_user_indexes` with `idx_scan = 0`
  - `pg_settings` (compute size)
  - `information_schema.columns` (the `org_id` / `school_id` spread)
  - `pg_publication_tables` (Realtime)
  - function counts per schema
  - `pg_stat_activity`
- **After the move,** the same queries run with `psql` on the VPS.

---

## 14. Open decisions for the owner

1. **Targets:** organisations and users in 6 and 12 months per product; the largest single customer; the largest online test at once; whether any company (non-education) customers for HRMS, Finance or Desk are expected soon.
2. **Who builds:** a plan for Roshan's team, or done by us with their agreement.
3. **Buying:** the KVM 8 (which account); the Workers paid plan on the account that holds `campustwin.org`.
4. **A quiet night** for the database switch.
5. **The SMS route:** DLT registration under Eternity or per institution.
6. **A lawyer** for the DPDP processor agreement and the timeline.
7. Replace the Supabase token shared in chat after the move.

---

## 15. Order of work (to production and selling)

| Phase | Work |
|---|---|
| **Week 1** | Workers paid plan; Smart Placement; buy and set up the KVM 8 (stack, tunnel, firewall, WAL-G to R2, exporters, sandbox); fix `talk_waiting`, the staff delete and badge polling |
| **Week 2** | Copy the database; test every product and the 402 SQL tests; baseline load test; night switch; first restore drill; alerts; status page |
| **Weeks 3–4** | CI for all apps (tests, staging, gradual rollouts); `psql` migrations with expand/contract; Queues for notify, webhooks, links, punches, mail-in, imports, documents, payments-in (pg_cron minute jobs and pg_net retired; the 3 Edge Functions moved); KV for settings, subscriptions and device registries; per-student result files; JWT claims; demo organisations in the sandbox; Turnstile and rate limits |
| **Weeks 5–8** | Durable Objects (exams for CampusTwin and Placement, bus trips with GPS, chat rooms, inboxes, Desk SLA timers); the reports queue (DungBeetle pattern) and summary tables; payroll and payouts queues; time partitions; drop unused indexes; one-call-per-page on the busiest pages; shared code packages; full load tests (section 10) |
| **Before selling** | Compliance (DPDP processor agreement, export and delete tools, DLT, WhatsApp templates, SPF/DKIM/DMARC); billing with GST invoices; plan limits and usage metering; penetration test; runbooks; status page; help centre |
| **When revenue starts** | Standby VPS. Then cells as needed: a big university's own server, a second shared server at ~60% CPU at peak, a business cell for non-education customers |
