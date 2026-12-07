-- TEMPLATE (fee merge P6, plan 4d "T-1"): freeze the fee records of one wave of schools for the cut-over morning, with an automatic unfreeze.
-- Not a migration by itself: copy it to supabase/migrations/<next free number>_fee_freeze_<wave>.sql (0868 for the first wave; later
-- waves take the next free number, ./migrate.sh --list), fill in the EDIT block, and apply it with migrate.sh on the day before (T-1).
-- Read README.md in this folder first.
--
-- What it does (idempotent; the machinery is the same for every wave, only the EDIT block changes):
--   fees.cutover gains freeze_at / unfreeze_at / frozen_note (a row with source 'ct' and a freeze window = a school waiting for its cut-over).
--   fees.frozen(school)        true between freeze_at and unfreeze_at.
--   fees._freeze_guard()        BEFORE INSERT / UPDATE / DELETE on CampusTwin's fee tables: refuses every write of a frozen school
--                               ("Fees are moving to Eternity Finance ...") except the cut-over's own (fees.archive_write = 'on' or
--                               fees.replay = 'on', set only by fin.fee_ct_import / fin.fee_ct_rollback and the 0869 file).
--   new online orders stop 15 minutes before freeze_at (fees.payment_order, guard 'order_stop').
--   gateway callbacks during the freeze are queued, not lost: public.complete_payment_order / public.refund_payment_order of a frozen school's
--                               CampusTwin order store the call in fees.freeze_callback and answer "queued"; the 0869 file replays them after the
--                               switch (they then complete in Finance, where the order now lives with the same public id).
--   fees.freeze_tick()          cron 'fees-freeze-tick' every 5 minutes: a freeze whose unfreeze_at has passed is lifted (the school stays on
--                               CampusTwin, nothing is lost; queued callbacks are replayed on CampusTwin). A failed cut-over is lifted at
--                               once by the 0869 file itself.
-- The family fee page shows the short notice through fees.frozen (src/app/dashboard/fees reads it through public.fees_frozen()).
begin;

create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  execute replace(d, p_find, p_repl);
end $$;
create function pg_temp._first(p_sig regprocedure, p_line text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); i int;
begin
  if position(p_line in d) > 0 then return; end if;
  i := position(E'\nbegin\n' in d);
  if i = 0 then raise exception 'no top-level begin in %', p_sig; end if;
  execute substr(d, 1, i + 6) || p_line || E'\n' || substr(d, i + 7);
end $$;

-- ------------------------------------------------------------------------------------------------ the machinery (same for every wave)
alter table fees.cutover add column if not exists freeze_at timestamptz;
alter table fees.cutover add column if not exists unfreeze_at timestamptz;
alter table fees.cutover add column if not exists frozen_note text check (frozen_note is null or char_length(frozen_note) <= 300);
alter table fees.cutover drop constraint if exists cutover_freeze_window;
alter table fees.cutover add constraint cutover_freeze_window check (freeze_at is null or (unfreeze_at is not null and unfreeze_at > freeze_at));

create or replace function fees.frozen(p_school bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from fees.cutover c where c.school_id = p_school and c.source = 'ct' and c.freeze_at <= now() and now() < c.unfreeze_at)
$$;

-- for the family page's notice (their own school only)
create or replace function public.fees_frozen() returns boolean
language sql stable security definer set search_path = '' as $$
  select fees.frozen(public.current_school_id())
$$;

create table if not exists fees.freeze_callback (
  id         bigint generated always as identity primary key,
  school_id  bigint not null,
  public_id  text not null,
  kind       text not null check (kind in ('complete', 'refund')),
  args       jsonb not null,
  at         timestamptz not null default now(),
  done_at    timestamptz,
  result     jsonb
);
alter table fees.freeze_callback enable row level security;
revoke all on fees.freeze_callback from public, anon, authenticated;
grant all on fees.freeze_callback to service_role;

create or replace function fees._freeze_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := (case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end ->> 'school_id')::bigint;
begin
  if coalesce(current_setting('fees.archive_write', true), '') = 'on' or coalesce(current_setting('fees.replay', true), '') = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if v_school is not null and fees.frozen(v_school) then
    raise exception 'Fees are moving to Eternity Finance this morning; try again after the move (the office will tell you when)' using errcode = 'P0001';
  end if;
  if tg_argv[0] = 'order_stop' and tg_op = 'INSERT' and v_school is not null
     and exists (select 1 from fees.cutover c where c.school_id = v_school and c.source = 'ct' and c.freeze_at - interval '15 minutes' <= now() and now() < c.unfreeze_at) then
    raise exception 'Online payment is paused for a short while; please try again later' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

do $$
declare t text;
begin
  foreach t in array array['fees.fee_invoice', 'fees.fee_invoice_line', 'fees.fee_payment', 'fees.receipt_group', 'fees.student_concession', 'fees.fee_approval',
                           'fees.fee_letter_request', 'fees.cash_day', 'fees.invoice_sponsor', 'fees.fee_structure', 'fees.fee_instalment', 'fees.fee_head',
                           'fees.fee_concession_type', 'fees.fee_late_rule', 'fees.refund_policy', 'fees.payment_gateway'] loop
    if to_regclass(t) is null then raise exception 'table % not found', t; end if;
    execute format('drop trigger if exists trg_00_freeze on %s', t);
    execute format('create trigger trg_00_freeze before insert or update or delete on %s for each row execute function fees._freeze_guard(%L)', t, 'write');
  end loop;
  drop trigger if exists trg_00_freeze on fees.payment_order;
  create trigger trg_00_freeze before insert on fees.payment_order for each row execute function fees._freeze_guard('order_stop');
end $$;

-- a gateway callback of a frozen school's CampusTwin order waits in the queue (replayed by the cut-over, or on CampusTwin by the unfreeze)
select pg_temp._first('public.complete_payment_order(text, text, numeric, text, timestamp with time zone, text, numeric)',
  E'  if exists (select 1 from fees.payment_order po where po.public_id = p_public_id and fees.frozen(po.school_id)) then   -- fee freeze: queued\n'
  || E'    insert into fees.freeze_callback (school_id, public_id, kind, args) select po.school_id, p_public_id, ''complete'', jsonb_build_object(''payment_id'', p_provider_payment_id,\n'
  || E'      ''amount'', p_amount, ''order_id'', p_provider_order_id, ''paid_at'', p_paid_at, ''method'', p_method, ''fee'', p_gateway_fee) from fees.payment_order po where po.public_id = p_public_id;\n'
  || E'    return query select false, null::text, ''Queued: fees are moving to Eternity Finance; recorded after the move''::text;\n'
  || E'    return;\n'
  || E'  end if;');
select pg_temp._first('public.refund_payment_order(text, numeric, text, text)',
  E'  if exists (select 1 from fees.payment_order po where po.public_id = p_public_id and fees.frozen(po.school_id)) then   -- fee freeze: queued\n'
  || E'    insert into fees.freeze_callback (school_id, public_id, kind, args) select po.school_id, p_public_id, ''refund'', jsonb_build_object(''amount'', p_amount,\n'
  || E'      ''ref'', p_ref, ''kind'', p_kind) from fees.payment_order po where po.public_id = p_public_id;\n'
  || E'    return query select false, ''Queued: fees are moving to Eternity Finance''::text;\n'
  || E'    return;\n'
  || E'  end if;');

-- replay a school's queued callbacks (where the order lives now: Finance after a switch, CampusTwin after an unfreeze)
create or replace function fees.freeze_replay(p_school bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare q fees.freeze_callback; n int := 0; r jsonb;
begin
  for q in select * from fees.freeze_callback where school_id = p_school and done_at is null order by id for update loop
    begin
      if q.kind = 'complete' then
        select to_jsonb(x) into r from public.complete_payment_order(q.public_id, q.args ->> 'payment_id', (q.args ->> 'amount')::numeric, q.args ->> 'order_id',
                                                                     (q.args ->> 'paid_at')::timestamptz, q.args ->> 'method', (q.args ->> 'fee')::numeric) x;
      else
        select to_jsonb(x) into r from public.refund_payment_order(q.public_id, (q.args ->> 'amount')::numeric, q.args ->> 'ref', q.args ->> 'kind') x;
      end if;
    exception when others then r := jsonb_build_object('error', sqlerrm);
    end;
    update fees.freeze_callback set done_at = now(), result = r where id = q.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- the automatic unfreeze (a failed or forgotten cut-over never leaves a school frozen past its window)
create or replace function fees.freeze_tick() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select c.school_id from fees.cutover c where c.source = 'ct' and c.unfreeze_at is not null and c.unfreeze_at <= now() loop
    update fees.cutover set freeze_at = null, unfreeze_at = null, frozen_note = left(coalesce(frozen_note, '') || ' (unfrozen ' || to_char(now() at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ')', 300)
     where school_id = r.school_id;
    perform fees.freeze_replay(r.school_id);
    n := n + 1;
  end loop;
  return jsonb_build_object('unfrozen', n);
end $$;

revoke all on function fees.frozen(bigint), fees._freeze_guard(), fees.freeze_replay(bigint), fees.freeze_tick() from public, anon, authenticated;
grant execute on function fees.frozen(bigint) to service_role;
revoke all on function public.fees_frozen() from public, anon;
grant execute on function public.fees_frozen() to authenticated;

do $$ begin
  if exists (select 1 from cron.job where jobname = 'fees-freeze-tick') then perform cron.unschedule('fees-freeze-tick'); end if;
  perform cron.schedule('fees-freeze-tick', '*/5 * * * *', 'select fees.freeze_tick()');
end $$;

-- ------------------------------------------------------------------------------------------------ EDIT: this wave
-- The schools of the wave and the window, in IST. Freeze 05:00, unfreeze 09:00 (never inside 15:30-23:00 IST). The cut-over file (0869)
-- runs at 05:10. Example: ('2026-12-20 05:00', '2026-12-20 09:00') for schools 101 and 102.
do $$
declare
  v_schools bigint[] := array[]::bigint[];                    -- EDIT: array[101, 102]
  v_freeze timestamptz := null;                               -- EDIT: '2026-12-20 05:00 Asia/Kolkata'
  v_unfreeze timestamptz := null;                             -- EDIT: '2026-12-20 09:00 Asia/Kolkata'
  s bigint;
begin
  if cardinality(v_schools) = 0 then raise notice 'fee freeze: no schools listed (machinery only)'; return; end if;
  if v_freeze is null or v_unfreeze is null or v_unfreeze <= v_freeze or v_freeze < now() then raise exception 'Set the freeze window (in the future)'; end if;
  if extract(hour from v_unfreeze at time zone 'Asia/Kolkata') * 60 + extract(minute from v_unfreeze at time zone 'Asia/Kolkata') > 15 * 60 + 30
     or extract(hour from v_freeze at time zone 'Asia/Kolkata') < 4 then
    raise exception 'The window must be in the early morning (before 15:30 IST)';
  end if;
  foreach s in array v_schools loop
    if not exists (select 1 from public.school where id = s) then raise exception 'Unknown school %', s; end if;
    if fees.school_source(s) = 'fin' then raise exception 'School % already keeps its fees in Eternity Finance', s; end if;
    if fees._fin_org(s) is null then raise exception 'School % has no Finance books (Finance Basic or a route)', s; end if;
    insert into fees.cutover (school_id, source, freeze_at, unfreeze_at, frozen_note)
    values (s, 'ct', v_freeze, v_unfreeze, 'Fee cut-over wave, ' || to_char(v_freeze at time zone 'Asia/Kolkata', 'DD Mon YYYY'))
    on conflict (school_id) do update set freeze_at = excluded.freeze_at, unfreeze_at = excluded.unfreeze_at, frozen_note = excluded.frozen_note
     where fees.cutover.source = 'ct';
  end loop;
  raise notice 'fee freeze: % schools from % to %', cardinality(v_schools), v_freeze, v_unfreeze;
end $$;

commit;
notify pgrst, 'reload schema';
