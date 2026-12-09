# Eternity Suite's own Supabase (Hostinger, /srv/eternity)

> **LIVE since 2026-12-06 04:13 IST** (`laptop/switch.py --yes`). The cloud was read-only from 04:10:43; copied in one snapshot,
> loaded, checked line by line (32,011 lines equal but the 12 explained), the cloud proved unchanged after the copy, vault re-created
> (9 of 9 values equal), the 7 apps deployed with the new address at 04:13:54. The cloud project stays read-only as the undo for
> 7 days (`laptop/undo.py --yes`: apps back to their previous versions, cloud writable; anything written here since is not carried
> back by it). After that week: delete the cloud project, and drop the `eternity_copy` login made there for the copy.

Eternity Suite (CampusTwin, HRMS, Finance, Alumni, Desk, Ops, Placement) moved off the Supabase cloud project
`uiakimzaixtfcklqlwqz` to its own Supabase on the Hostinger KVM 8 (62.72.29.5), at the owner's request (2026-12-06). It is built
from SSP's proven setup (`/srv/ssp-supabase`) and shares nothing with Quiz Space (`/srv/supabase`), SSP or tid.

## Walled off
| | Eternity |
|---|---|
| Folder | `/srv/eternity` (owner user `eternity`; secrets root-only, mode 600) |
| Data | `/srv/eternity/data`: its own 60 GB disk file (`.disk/eternity.img`, mount unit `srv-eternity-data.mount`): it can never fill the shared disk |
| CPU / memory / disk speed | `eternity.slice`: at most 3 CPUs (weight 50: Quiz Space's database has 400), 6 GB soft / 7 GB hard, no swap, disk 100 MB/s read, 60 MB/s write |
| Docker | project `eternity`, containers `eternity-*` and `realtime-dev.eternity-realtime`, networks `eternity_inside` (no internet) and `eternity_outside` |
| Ports | none open to the internet; `127.0.0.1:8200` gateway, `127.0.0.1:3012` dashboard (Studio) |
| Public address | `https://uiakimzaixtfcklqlwqz.campustwin.org` through its own Cloudflare tunnel `eternity-hostinger` (account Eternitysaas), container `eternity-tunnel`. The name keeps the apps' sign-in cookie name, so the move signed nobody out. A Worker route with no Worker keeps the apps' `*.campustwin.org` route off it. |
| Backups | hourly, encrypted, to R2 `eternity-db-backups` (Eternitysaas): `backup.sh`, `eternity-backup.timer`; 48 hourly + 30 daily |

```
apps (Cloudflare Workers) / browsers ──► uiakimzaixtfcklqlwqz.campustwin.org ──tunnel──► eternity-kong (gateway)
   ├─► eternity-auth    GoTrue v2.199.0 (sign-in)      ─┐
   ├─► eternity-rest    PostgREST 14.18 (data, 24 conn) ├─► eternity-db  PostgreSQL 17 (Supabase 17.6.1.178)
   ├─► realtime         Realtime v2.143.3 (bus tracker) │     76 scheduled jobs (pg_cron), pg_net calls out (live mode)
   └─► eternity-functions  transport-alert             ─┘
```

## The same as the cloud, on purpose
- **Versions**: sign-in v2.199.0 (85 set-up steps, as the cloud), data API 14.18, PostgreSQL 17 (the cloud runs 17.12; a logical
  copy across minor versions).
- **Keys**: the cloud's own anon / service_role / publishable / secret keys and its legacy HS256 secret (`secrets/`). The cloud
  signs sessions with an ES256 key whose private half Supabase never hands out, so this server signs with its own ES256 key
  (`secrets/own-signing-key.json`) and still accepts the cloud's ES256 and HS256 tokens: sessions from before the move stay valid,
  and their refresh tokens (copied rows) renew here.
- **Settings**: sign-in as the cloud's (`secrets/cloud-auth-config.json`: Google and Microsoft by ID token, sign-up off, TOTP),
  data API schemas and 1,000-row limit, the planner settings and per-role timeouts.
- **Foundation**: `parity.sql`; `copy/skeleton.sql` on both gives the same 56 lines.
- **Proof**: `copy/fingerprint.sql` (32,011 lines: every table's rows, every function, policy, trigger, grant, job) equal on both,
  except the lines `copy/expected-differences.txt` explains one by one. Same-user permission test (16 users x 47 tables): equal.

## Files
| | |
|---|---|
| `docker-compose.yml`, `compose.live.yml` | the services; live mode lets the database call out |
| `make-env.py` | writes `.env` from `secrets/` (never prints a value) |
| `parity.sql`, `reset.sh` | a fresh database like the cloud's (refuses once live) |
| `copy/` | `dump.sh` (one snapshot; `SOURCE=local` copies ours), `load.sh` (one transaction), `fingerprint.sql` + `verify.sh`, `cloud-fingerprint.sh`, `expected-differences.txt`, `skeleton.sql` |
| `backup.sh` | the hourly backup (database, vault values, server keys) |
| `copy/vault-restore.sh` | vault from a backup, re-encrypted with this server's key |
| `migrate.sh` | the one way a change reaches live: sandbox, self-tests, live, ledger |
| `heartbeat.sh` + `systemd/eternity-heartbeat.*` | every minute, the server's health to the watch (apps/watch, status.campustwin.org) |
| `sandbox/` | the throwaway copy: `sandbox.sh` (rebuild from a backup = restore drill), `run-tests.py` (SQL self-tests) |
| laptop | `switch.py` (the move), `undo.py`, `vault-copy.py` (vault values are encrypted with each server's own key, so they are re-created, not copied) |
| `archive/` | `compose.yml` (the cold archive database `eternity-archive`), `archive.sh` (archive / restore a closed institution); `systemd/eternity-archive.*` (the nightly job) |

## Restore a backup
Every backup carries everything needed to rebuild Eternity on a new machine: the database (one snapshot, with its
fingerprint), the vault values (`vault.json`: vault encrypts with each server's own key, so they are kept in plain form inside
the encrypted archive) and the server's keys (`server-secrets/`: signing keys, JWT secret, API keys, tunnel token). Only the
passphrase is not in it. **Keep `secrets/backup-passphrase` somewhere off this machine**: without it no backup opens.

The restore is drilled on every sandbox rebuild: `sandbox/sandbox.sh refresh` downloads the newest backup from R2, decrypts it,
loads it into a fresh database, checks it line by line against its fingerprint and re-creates vault (first drill 2026-12-06:
32,011 lines, 0 differing, vault 9 of 9, 91 s). To restore for real on live (never while live is healthy: stop and think):
`./reset.sh --yes` (refuses in live mode: remove COMPOSE_FILE from `.env` first, knowingly), `./copy/load.sh <folder>`, the
folder's `cron-active.sql` as postgres, `./copy/verify.sh <folder> --jobs-off` must say "the same", `./copy/vault-restore.sh
<folder>`, live mode back on. On a new machine, put `server-secrets/*` in `secrets/` and run `make-env.py` first.

## Changing the database (migrations)
Since 2026-12-06 a database change reaches live only through `migrate.sh` on the server, never by hand and never through the
old cloud project (`scripts/apply-sql.mjs`, `dry-run.py` and `deploy-function.mjs` point at Supabase's cloud and must not be used):

    scp supabase/migrations/0830_example.sql root@62.72.29.5:/srv/eternity/data/migrations/
    scp scripts/test-0830.sql root@62.72.29.5:/srv/eternity/data/tests/scripts/
    ssh root@62.72.29.5 'cd /srv/eternity && MIGRATE_BY=<who> ./migrate.sh data/migrations/0830_example.sql --tests test-0830.sql'

It applies the file to the sandbox, runs every SQL self-test there (about 21 minutes, so not 15:30-23:00 IST) and compares
with the last full run: a test that passed and now fails is run once more on its own; failing again it stops the change (live
untouched), passing it is named as flaky. The tests named with `--tests` (the change's own, new test) must pass too. Then it
applies the file to live with a 5 s lock wait limit, refuses to record it if any index is left invalid (an interrupted
`create index concurrently`, which `if not exists` would skip on a re-run), and writes it in the ledger
(`app.migration_ledger`: name, content hash, when, who, how long; `./migrate.sh --list`). A name already applied is skipped;
a changed file under an applied name is refused. Migrations run as `postgres`, as they did on the cloud, so new objects have
the usual owner and the apps' event triggers (audit trail, write guards) act on new tables; Supabase skips those triggers for
superusers. The 609 migrations applied before the ledger are recorded as `baseline`.

Self-test baseline (2026-12-06, on the sandbox, as postgres): 391 tests, 351 pass, 40 fail. The 40 failed before any change of
ours (outdated expectations, dates such as GST rates, timing reports raised as errors, a few to look at): listed in
`data/tests/baseline-as-postgres.tsv` on the server; they are triaged one by one, and a test fixed joins the gate.

## The sandbox (`sandbox/`)
A throwaway copy of live, rebuilt from a backup: Docker project `eternity-sandbox`, container `eternity-sbx-db` (1.2 GB, inside
eternity.slice), on its own network with no internet and no link to live; the scheduled jobs stay off. For the restore drill,
the SQL self-tests (`sandbox/run-tests.py`, refuses to run on live) and trying every database change before it goes live.
`sandbox.sh stop` frees its memory.
The self-tests need the demo institutions removed from live on 8 Dec: every refresh adds them back on the sandbox only
(`sandbox/fixtures.sh`: the last backup before the removal, kept in `data/fixtures/`, with every later migration replayed from
`data/migrations/applied/`, where migrate.sh keeps each file it applies; rebuilt by itself when live has a newer migration).

## Closed institutions and the archive (`archive/`, migrations 0930-0932)
Nothing is deleted when an institution leaves. Our team (console > Closures, or an institution's page > Close; Accounts >
Close account) or the account's main admin (CampusTwin Settings > Close the institution, typing its name) **closes** one
campus or a whole account: its logins are blocked there at once (`current_school_id()`, closed organisations drop out of the
products), its sign-in page says the account is closed, queued notifications / emails / webhooks / link events are cancelled,
scheduled jobs skip it and every row it owns is read-only (`core.closure_guard`, a trigger on every table with a school_id,
org_id or account_id; new tables get it from the event trigger `closure_autoattach`). Every step is in `core.closure_event`.
For the **grace period** (`core.closure_setting`, 30 days) one click restores it, and the console and the main admin can
download everything, table by table, as CSV or JSON lines, made on demand and streamed (no storage bucket).

After grace the nightly job **archives** it (`eternity-archive.timer` -> `archive/archive.sh run`; never instant, never on
legal hold, never while another institution's rows still point at its rows with a key that forbids deleting):
1. `core.archive_begin`, then every row as JSON streamed into the **archive database** `eternity-archive`: plain
   PostgreSQL 17 in its own container with **no network at all** (only `docker exec` by root reaches it), 256 MB, inside
   eternity.slice, started only while archive.sh works. Two databases inside: `archive` (live's) and `archive_sandbox`.
   Chosen over a second database in the live cluster: no role of the apps can reach it even by mistake, its disk use and
   any load stay apart from live's, and it costs memory only while a job runs.
2. per table: rows and checksum on both sides must be equal;
3. the batch, packed and encrypted with the backups' passphrase, kept in R2 `eternity-db-backups/archive/` (never pruned:
   these are the only copy of records the law makes institutions keep: vouchers, invoices, receipts, payroll, tax);
4. `core.archive_purge`: in one transaction, recomputes the checksums on live and deletes only if they still match; the
   school / university / organisation / account rows stay as tombstones (status `archived`), so names stay reserved and
   the keys that refuse a direct delete of a school stay as they are.

**Restore from the archive** (our team): `archive/archive.sh restore <closure> --by <name>`: the batch back into live with the
same ids, in one transaction, checked against the archive's checksums before the institution opens again.
Try it on the sandbox only: `archive/archive.sh archive <closure> --sandbox --force` (forcing works only where no scheduled job
runs) then `... restore <closure> --sandbox`; refresh the sandbox afterwards. Drill on 10 Dec 2026: Lakeview (sample
college, 22,419 rows, 54 tables) archived in 16 s and restored in 10 s, every table equal.
The timer is installed but **not enabled** until the owner approves: `systemctl enable --now eternity-archive.timer`.

## When Eternity needs its own server
Any one of: the slice above 1.8 CPUs for 15 minutes at peak on three days; CPU or disk pressure above 10 %; an out-of-memory
kill; the database over 5 GB; any Quiz Space slowdown traced to Eternity; or before the first paying customer's exam or result day.
