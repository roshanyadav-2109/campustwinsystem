# Fee cut-over: CampusTwin fees into Eternity Finance (fee merge P5/P6)

Runbook for plan `eternity-plans/fee-merge-plan.md` sections 4b-4e. Everything reaches the database through `migrate.sh` on the Hostinger
server (deploy/eternity-db/README.md), as `postgres`, never by hand. The functions used here come from migration
`0867_fee_import_functions.sql` (with its self-test `scripts/test-0867.sql`), which must be live first.

| File | What | When |
|---|---|---|
| `p0-discovery.sql` | read-only checks of the live data (books state per school, sizes, collisions, what must be drained, data the import cannot match, functions still reading CampusTwin fee tables) | before planning the waves, and again at T-7 and T-1 |
| `0868_fee_freeze.template.sql` | the freeze machinery (guard on CampusTwin's fee tables, order stop, callback queue, automatic unfreeze every 5 minutes) and the wave's freeze window | T-1, through migrate.sh |
| `0869_fee_cutover.template.sql` | the cut-over of the wave, school by school (9 steps, a failed school is left on CampusTwin and unfrozen at once) | the cut-over morning, 05:10 IST |
| `rollback.template.sql` | one school back to CampusTwin (within 14 days, D10) | only if needed |

Templates are not migrations: copy one to `supabase/migrations/` under the next free number (`./migrate.sh --list`; the plan keeps
0860-0879 for the fee merge: the first wave uses 0868 and 0869, later waves and rollbacks take the next free numbers such as
`0873_fee_freeze_w2.sql`), fill in its EDIT line, commit it on `eternity-core`, copy it to the server and apply it.

## Waves (plan 4d)
- **W0**: demo and sample schools (`is_sample`). Proves the whole path on live with nobody depending on it.
- **W1**: one real school, the smallest with a willing office.
- **W2**: every other school, after W1 has had its 14-day watch.

A university set to one Finance org for all campuses (D2) moves all its campuses in the same wave (their receipt series continue per campus).

## Rehearsal (plan 4b): at least three full runs on the sandbox, two clean in a row
```
scp deploy/eternity-db/once/fee-cutover/p0-discovery.sql root@62.72.29.5:/srv/eternity/data/fee-cutover/
scp supabase/migrations/0868_fee_freeze_rehearsal.sql supabase/migrations/0869_fee_cutover_rehearsal.sql root@62.72.29.5:/srv/eternity/data/migrations/
ssh root@62.72.29.5
cd /srv/eternity && sandbox/sandbox.sh refresh                       # a fresh copy of live from the newest backup
docker exec -i eternity-sbx-db psql -U postgres -d postgres -X -v ON_ERROR_STOP=1 < data/fee-cutover/p0-discovery.sql > /tmp/p0-sbx.txt
# the two rehearsal files are the templates with every school listed and a window that has just started (they are never committed or
# applied to live: --sandbox-only); freeze and cut over ALL schools on the sandbox only:
MIGRATE_BY=<who> ./migrate.sh data/migrations/0868_fee_freeze_rehearsal.sql --sandbox-only
MIGRATE_BY=<who> ./migrate.sh data/migrations/0869_fee_cutover_rehearsal.sql --sandbox-only
```
Then drive the apps against the sandbox: a guardian with two children (fees page, receipts, pay online with the test gateway, a payment
started before the switch and completed after it), a cashier and a finance head in Finance (collect, cancel, cheque bounce, refund,
instalment run, mess bill, supplementary exam fee, scholarship credit), a Finance Basic school and a school with books. Roll two schools
back with the rollback template (`--sandbox-only`) and check that the fresh `select fin.fee_ct_recon(<school>)` after a new import is 0.
Write down how long each school took (the `fee cut-over:` notice lists every school; `fin.fee_ct_run.started_at / finished_at`).

## T-7
1. Staff logins: every office position login has its Finance role (`core.fin_basic_grant_office`; Finance > Users for books customers).
2. Practice on the sandbox with the office (as above).
3. Run `p0-discovery.sql` on live; clear section 5 (approvals, pending concessions and letters, orders in review, dead link events) and
   section 6 (fix the CampusTwin rows) with the school. Books kept by the nightly sync (N): `unposted_by_nightly` must be 0 on the morning
   (the 02:15 run posts up to midnight; a payment taken between midnight and 05:00 is posted by hand or the school moves a day).
4. Agree the date: a morning with no fee day (no instalment due, no exam fee window closing).

## T-1 (before 15:30 IST)
```
cp deploy/eternity-db/once/fee-cutover/0868_fee_freeze.template.sql supabase/migrations/0868_fee_freeze_w1.sql
#   EDIT: v_schools := array[<ids>]; v_freeze := '<date> 05:00 Asia/Kolkata'; v_unfreeze := '<date> 09:00 Asia/Kolkata'
git add supabase/migrations/0868_fee_freeze_w1.sql && git commit -m "Fee freeze, wave 1" && git push origin eternity-core
scp supabase/migrations/0868_fee_freeze_w1.sql root@62.72.29.5:/srv/eternity/data/migrations/
ssh root@62.72.29.5 'cd /srv/eternity && MIGRATE_BY=<who> ./migrate.sh data/migrations/0868_fee_freeze_w1.sql --tests test-0867.sql'
```
Tell the schools: fees are read-only 05:00-09:00; online payment pauses at 04:45; the office opens Eternity Finance after 07:00.

## Cut-over morning
- **04:45** new online orders stop (the order guard); started payments still complete (their callbacks are queued during the freeze).
- **05:00** the freeze starts by itself: every CampusTwin fee write of the wave is refused with a short message.
- **05:10** the cut-over (the quick path: the change's own test on the sandbox, then live):
```
cp deploy/eternity-db/once/fee-cutover/0869_fee_cutover.template.sql supabase/migrations/0869_fee_cutover_w1.sql
#   EDIT: v_wave := array[<the same ids>]
scp supabase/migrations/0869_fee_cutover_w1.sql root@62.72.29.5:/srv/eternity/data/migrations/
ssh root@62.72.29.5 'cd /srv/eternity && MIGRATE_BY=<who> ./migrate.sh data/migrations/0869_fee_cutover_w1.sql --tests test-0867.sql --quick'
```
  migrate.sh prints the `fee cut-over:` notice: per school `switched` (books state, callbacks replayed, import counts) or
  `FAILED, left on CampusTwin` with the reason (that school is unfrozen at once and nothing of it changed). Commit the filled file.
- **Check each switched school** (as postgres on live):
```
select school_id, books_state, finished_at, switched_at, last_recon -> 'total' recon, result from fin.fee_ct_run where school_id in (<ids>);
select school_id, source, org_id, switched_at, note from fees.cutover where school_id in (<ids>);
```
- **07:00-08:00 smoke checks**: a guardian's fees page and receipt PDF, pay online (test gateway on samples), a hall ticket and attendance
  hold for a student with dues, a cashier collecting in Finance and the receipt number continuing CampusTwin's series, the office's old fee
  pages sending staff to Finance, the principal's read-only overview, the console fee zone, the fee-due reminder queue.
- **09:00** the freeze window ends by itself for anything not switched (cron `fees-freeze-tick`).

## Rollback (plan 4e, D10: within 14 days)
```
cp deploy/eternity-db/once/fee-cutover/rollback.template.sql supabase/migrations/<next>_fee_rollback_<school>.sql   # EDIT: v_school
ssh root@62.72.29.5 'cd /srv/eternity && MIGRATE_BY=<who> ./migrate.sh data/migrations/<next>_fee_rollback_<school>.sql --tests test-0867.sql --quick'
```
`fin.fee_ct_rollback` writes Finance's work since the switch back into CampusTwin (same bill ids and receipt numbers; credit moved between
bills so each bill's paid amount matches), switches the school back, requires the check to agree (set-up made in Finance since the switch,
structures and concessions, is reported but not copied), then removes the school's fee records from Finance. Postings stay in the books;
for nightly-sync books (N) the cut-over's opening journal stays too (`fin.fee_ct_run.opening_vouchers`, for the CA). A database-wide
problem is an R2 restore instead (deploy/eternity-db/README.md, "Restore a backup"), never this.

## After the last wave
Unschedule `fees-finance-nightly` and `fees-late-nightly`, retire the `campustwin_finance_fees` link, rewire `notifications-fee-due` to
Finance (plan section 2, books state), then the clean-up migrations (0870-0872) and, after D9, the archive drop (0879).

## What needs the server
Everything in this file: the sandbox refresh and rehearsals, applying 0867 (`./migrate.sh supabase/migrations/0867_fee_import_functions.sql
--tests test-0867.sql`), P0 on live, the freeze, the cut-over and any rollback. Nothing here can be run from the laptop.
