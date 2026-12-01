-- 0562 Product linking, part 3: the event backbone (outbox + dispatcher).
--
--   core.link_handler   registry: event kind -> handler function of the target product, for one link.
--                       Handler signature (fixed):  <schema>.<name>(p_event core.link_event) returns jsonb
--                       SECURITY DEFINER, search_path '', idempotent on p_event.id, acts only inside
--                       core.account_orgs(p_event.account_id, <target product>). Raise to fail (retried).
--   core.link_event     the outbox. A source calls core.emit_link_event(...) inside its own transaction; the
--                       event is stored only when some handler for that kind has its link ON for the account.
--                       Unique on (account, source product, idempotency key): emitting twice stores once.
--   core.link_delivery  one row per (event, handler): done / failed / skipped, attempts, last error, result.
--                       A handler that succeeded is never run again for that event.
--   core.link_dispatch() pg_cron every minute: due events, batch-limited (200) and time-boxed (5 s), skip locked;
--                       each handler in its own sub-transaction; link_on re-checked at delivery (off = skipped);
--                       failures back off 1m, 2m, 5m, 15m, 1h, 3h, 6h; after 8 attempts the event is 'dead'
--                       (dead letter, visible and retryable in the console).

begin;

create table if not exists core.link_handler (
  id             bigint generated always as identity primary key,
  event_kind     text not null check (event_kind ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'),
  link_key       text not null references core.link_def(key) on update cascade on delete cascade,
  target_product text not null references core.product(code) on update cascade,
  handler_schema text not null check (handler_schema ~ '^[a-z][a-z0-9_]{0,62}$'),
  handler_name   text not null check (handler_name ~ '^[a-z_][a-z0-9_]{0,62}$'),
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  unique (event_kind, link_key, handler_schema, handler_name)
);
create index if not exists link_handler_kind on core.link_handler (event_kind) where active;
alter table core.link_handler enable row level security;
revoke all on core.link_handler from public, anon, authenticated;
grant select on core.link_handler to service_role;

create table if not exists core.link_event (
  id              bigint generated always as identity primary key,
  account_id      uuid not null references core.institution_account(id) on delete cascade,
  org_id          uuid references core.organisation(id) on delete set null,
  school_id       bigint,
  source_product  text not null references core.product(code) on update cascade,
  kind            text not null check (kind ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'),
  payload         jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  idempotency_key text not null check (char_length(idempotency_key) between 1 and 200),
  status          text not null default 'pending' check (status in ('pending', 'done', 'skipped', 'dead')),
  attempts        integer not null default 0,
  next_try        timestamptz not null default now(),
  last_error      text,
  created_at      timestamptz not null default now(),
  done_at         timestamptz,
  unique (account_id, source_product, idempotency_key)
);
create index if not exists link_event_due on core.link_event (next_try, id) where status = 'pending';
create index if not exists link_event_dead on core.link_event (account_id, created_at desc) where status = 'dead';
create index if not exists link_event_account on core.link_event (account_id, created_at desc);
create index if not exists link_event_org on core.link_event (org_id);
create index if not exists link_event_old on core.link_event (created_at) where status in ('done', 'skipped');
alter table core.link_event enable row level security;
revoke all on core.link_event from public, anon, authenticated;
grant select on core.link_event to service_role;

create table if not exists core.link_delivery (
  id          bigint generated always as identity primary key,
  event_id    bigint not null references core.link_event(id) on delete cascade,
  handler_id  bigint not null references core.link_handler(id) on delete cascade,
  status      text not null check (status in ('done', 'failed', 'skipped')),
  attempts    integer not null default 0,
  last_error  text,
  result      jsonb,
  first_at    timestamptz not null default now(),
  last_at     timestamptz not null default now(),
  done_at     timestamptz,
  unique (event_id, handler_id)
);
create index if not exists link_delivery_handler on core.link_delivery (handler_id);
alter table core.link_delivery enable row level security;
revoke all on core.link_delivery from public, anon, authenticated;
grant select on core.link_delivery to service_role;

-- ------------------------------------------------------------ registering a handler (migrations only)
create or replace function core.link_register_handler(p_event_kind text, p_link_key text, p_target_product text,
                                                      p_handler text, p_active boolean default true) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_schema text; v_name text; v_id bigint; d core.link_def;
begin
  select * into d from core.link_def where key = p_link_key;
  if not found then raise exception 'Unknown link %', p_link_key; end if;
  if p_target_product not in (d.product_a, d.product_b) then
    raise exception 'Link % does not involve product %', p_link_key, p_target_product;
  end if;
  v_schema := split_part(p_handler, '.', 1); v_name := split_part(p_handler, '.', 2);
  if v_name = '' or v_schema in ('pg_catalog', 'auth', 'extensions', 'storage', 'cron') then
    raise exception 'Give the handler as schema.name (a product schema)';
  end if;
  if to_regprocedure(format('%I.%I(core.link_event)', v_schema, v_name)) is null then
    raise exception 'Handler %.%(core.link_event) does not exist', v_schema, v_name;
  end if;
  if (select p.prorettype from pg_catalog.pg_proc p where p.oid = to_regprocedure(format('%I.%I(core.link_event)', v_schema, v_name)))
     <> 'jsonb'::regtype then
    raise exception 'Handler %.% must return jsonb', v_schema, v_name;
  end if;
  insert into core.link_handler (event_kind, link_key, target_product, handler_schema, handler_name, active)
  values (p_event_kind, p_link_key, p_target_product, v_schema, v_name, coalesce(p_active, true))
  on conflict (event_kind, link_key, handler_schema, handler_name) do update
    set target_product = excluded.target_product, active = excluded.active
  returning id into v_id;
  return v_id;
end $$;

-- ------------------------------------------------------------ emitting (sources)
-- Call inside the source's own transaction (the event commits or rolls back with the source data).
-- Returns the event id, or null when nothing listens (no handler whose link is ON) or the input is unusable.
-- Never raises into the caller: a broken emit must not break the product that works alone.
create or replace function core.emit_link_event(p_org uuid, p_source_product text, p_kind text, p_payload jsonb,
                                                p_idempotency_key text, p_school_id bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_account uuid; v_id bigint;
begin
  v_account := coalesce(core.account_of_org(p_org), core.account_of_school(p_school_id));
  if v_account is null or p_kind is null or p_idempotency_key is null then return null; end if;
  if not exists (select 1 from core.link_handler h where h.event_kind = p_kind and h.active and core.link_on(v_account, h.link_key)) then
    return null;
  end if;
  begin
    insert into core.link_event (account_id, org_id, school_id, source_product, kind, payload, idempotency_key)
    values (v_account, coalesce(p_org, (select s.org_id from public.school s where s.id = p_school_id)), p_school_id,
            p_source_product, p_kind, coalesce(p_payload, '{}'::jsonb), left(p_idempotency_key, 200))
    on conflict (account_id, source_product, idempotency_key) do nothing
    returning id into v_id;
    if v_id is null then
      select e.id into v_id from core.link_event e
       where e.account_id = v_account and e.source_product = p_source_product and e.idempotency_key = left(p_idempotency_key, 200);
    end if;
    return v_id;
  exception when others then
    raise warning 'core.emit_link_event(%, %) was not stored: %', p_source_product, p_kind, sqlerrm;
    return null;
  end;
end $$;

-- CampusTwin / Operations sources know the campus (school id), not the org.
create or replace function core.emit_link_event_school(p_school bigint, p_source_product text, p_kind text, p_payload jsonb,
                                                       p_idempotency_key text) returns bigint
language sql security definer set search_path = '' as $$
  select core.emit_link_event(null, p_source_product, p_kind, p_payload, p_idempotency_key, p_school)
$$;

-- ------------------------------------------------------------ the dispatcher
create or replace function core.link_backoff(p_attempts int) returns interval
language sql immutable set search_path = '' as $$
  select (case p_attempts when 1 then 60 when 2 then 120 when 3 then 300 when 4 then 900 when 5 then 3600 when 6 then 10800 else 21600 end)
         * interval '1 second'
$$;

create or replace function core.link_dispatch(p_limit int default 200) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_start timestamptz := clock_timestamp();
  v_max constant int := 8;
  e core.link_event; h core.link_handler;
  v_fn regprocedure; v_res jsonb; v_msg text;
  v_failed int; v_ran int; v_err text;
  n_done int := 0; n_retry int := 0; n_dead int := 0; n_skipped int := 0;
begin
  for e in
    select * from core.link_event
     where status = 'pending' and next_try <= now()
     order by next_try, id
     limit greatest(1, least(coalesce(p_limit, 200), 1000))
     for update skip locked
  loop
    exit when clock_timestamp() - v_start > interval '5 seconds';
    v_failed := 0; v_ran := 0; v_err := null;
    for h in
      select * from core.link_handler x
       where x.event_kind = e.kind and x.active
         and not exists (select 1 from core.link_delivery d where d.event_id = e.id and d.handler_id = x.id and d.status = 'done')
       order by x.id
    loop
      if not core.link_on(e.account_id, h.link_key) then
        insert into core.link_delivery (event_id, handler_id, status, last_error)
        values (e.id, h.id, 'skipped', 'Link switched off')
        on conflict (event_id, handler_id) do update set status = 'skipped', last_error = 'Link switched off', last_at = now();
        continue;
      end if;
      v_fn := to_regprocedure(format('%I.%I(core.link_event)', h.handler_schema, h.handler_name));
      begin
        if v_fn is null then
          raise exception 'Handler %.% is missing', h.handler_schema, h.handler_name;
        end if;
        execute format('select %I.%I($1)', h.handler_schema, h.handler_name) into v_res using e;
        insert into core.link_delivery (event_id, handler_id, status, attempts, result, done_at)
        values (e.id, h.id, 'done', 1, v_res, now())
        on conflict (event_id, handler_id) do update
          set status = 'done', attempts = core.link_delivery.attempts + 1, result = excluded.result,
              last_error = null, last_at = now(), done_at = now();
        v_ran := v_ran + 1;
      exception when others then
        get stacked diagnostics v_msg = message_text;
        v_msg := left(h.handler_schema || '.' || h.handler_name || ': ' || coalesce(v_msg, 'failed'), 500);
        insert into core.link_delivery (event_id, handler_id, status, attempts, last_error)
        values (e.id, h.id, 'failed', 1, v_msg)
        on conflict (event_id, handler_id) do update
          set status = 'failed', attempts = core.link_delivery.attempts + 1, last_error = excluded.last_error, last_at = now();
        v_failed := v_failed + 1; v_err := coalesce(v_err || ' | ', '') || v_msg;
      end;
    end loop;

    if v_failed = 0 then
      update core.link_event set
        status = case when v_ran > 0 or exists (select 1 from core.link_delivery d where d.event_id = e.id and d.status = 'done')
                      then 'done' else 'skipped' end,
        attempts = attempts + 1, last_error = null, done_at = now()
      where id = e.id;
      if v_ran > 0 or exists (select 1 from core.link_delivery d where d.event_id = e.id and d.status = 'done') then n_done := n_done + 1; else n_skipped := n_skipped + 1; end if;
    elsif e.attempts + 1 >= v_max then
      update core.link_event set status = 'dead', attempts = attempts + 1, last_error = left(v_err, 1000), done_at = now() where id = e.id;
      n_dead := n_dead + 1;
    else
      update core.link_event set attempts = attempts + 1, last_error = left(v_err, 1000), next_try = now() + core.link_backoff(e.attempts + 1)
       where id = e.id;
      n_retry := n_retry + 1;
    end if;
  end loop;
  return jsonb_build_object('done', n_done, 'retry', n_retry, 'dead', n_dead, 'skipped', n_skipped,
                            'ms', round(extract(epoch from clock_timestamp() - v_start) * 1000));
end $$;

-- ------------------------------------------------------------ console: dead letters (service role, audited)
create or replace function core.link_event_retry(p_event bigint, p_actor_email text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare e core.link_event;
begin
  update core.link_event set status = 'pending', attempts = 0, next_try = now(), last_error = null, done_at = null
   where id = p_event and status in ('dead', 'skipped')
  returning * into e;
  if not found then return false; end if;
  insert into core.audit_event (org_id, product_code, actor_email, action, entity, entity_id, data)
  values (e.org_id, e.source_product, p_actor_email, 'link.event_retry', 'link_event', e.id::text,
          jsonb_build_object('account', e.account_id, 'kind', e.kind));
  return true;
end $$;

create or replace function core.link_event_discard(p_event bigint, p_actor_email text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare e core.link_event;
begin
  update core.link_event set status = 'skipped', last_error = left('Discarded by ' || coalesce(p_actor_email, 'console') || coalesce(' after: ' || last_error, ''), 1000), done_at = now()
   where id = p_event and status in ('dead', 'pending')
  returning * into e;
  if not found then return false; end if;
  insert into core.audit_event (org_id, product_code, actor_email, action, entity, entity_id, data)
  values (e.org_id, e.source_product, p_actor_email, 'link.event_discard', 'link_event', e.id::text,
          jsonb_build_object('account', e.account_id, 'kind', e.kind));
  return true;
end $$;

-- ------------------------------------------------------------ housekeeping (nightly)
create or replace function core.link_housekeeping() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_events int; v_accounts int;
begin
  delete from core.link_event where id in (
    select id from core.link_event
     where (status in ('done', 'skipped') and created_at < now() - interval '30 days')
        or (status = 'dead' and created_at < now() - interval '120 days')
     limit 20000);
  get diagnostics v_events = row_count;
  -- accounts left empty by organisations removed with triggers off (demo rebuilds)
  delete from core.institution_account a
   where a.created_at < now() - interval '1 hour'
     and not exists (select 1 from core.organisation o where o.account_id = a.id);
  get diagnostics v_accounts = row_count;
  return jsonb_build_object('events', v_events, 'accounts', v_accounts);
end $$;

revoke all on function core.link_register_handler(text, text, text, text, boolean),
  core.emit_link_event(uuid, text, text, jsonb, text, bigint), core.emit_link_event_school(bigint, text, text, jsonb, text),
  core.link_dispatch(int), core.link_event_retry(bigint, text), core.link_event_discard(bigint, text),
  core.link_housekeeping() from public, anon, authenticated;
grant execute on function core.link_event_retry(bigint, text), core.link_event_discard(bigint, text) to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('link-dispatch', 'link-housekeeping');
    perform cron.schedule('link-dispatch', '* * * * *', 'select core.link_dispatch(200)');
    perform cron.schedule('link-housekeeping', '5 22 * * *', 'select core.link_housekeeping()');
  end if;
end $$;

commit;
notify pgrst, 'reload schema';
