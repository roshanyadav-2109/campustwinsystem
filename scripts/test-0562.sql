-- Self-test for 0562 (outbox + dispatcher). Rolled-back dry run; raises on failure.
-- Two test handlers live in core for the length of the transaction: one writes to a sink (idempotent on the
-- event id), one fails while the payload says so.
create table core.qa_link_sink (event_id bigint primary key, account_id uuid not null, n int not null default 1);
create function core.qa_link_ok(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  insert into core.qa_link_sink (event_id, account_id) values (p_event.id, p_event.account_id)
  on conflict (event_id) do update set n = core.qa_link_sink.n + 1;
  return jsonb_build_object('ok', true);
end $$;
create function core.qa_link_bad(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(p_event.payload ->> 'fail', '') = 'yes' then raise exception 'qa failure'; end if;
  return '{}'::jsonb;
end $$;
create function core.qa_link_wrong(p_event core.link_event) returns text language sql as $$ select 'x' $$;

do $$
declare
  a1 uuid; a2 uuid; o1 uuid; o1f uuid; o2 uuid; e1 bigint; e1b bigint; e2 bigint; e3 bigint; e4 bigint; e5 bigint; h_ok bigint; h_bad bigint;
  r jsonb; i int; v_failed boolean := false; ev core.link_event;
begin
  perform core.link_register('qa_hr_finance', 'hr', 'finance', 'QA HR to Finance');
  h_ok := core.link_register_handler('qa.paid', 'qa_hr_finance', 'finance', 'core.qa_link_ok');
  -- a handler with the wrong shape or for a product outside the link is refused
  begin perform core.link_register_handler('qa.paid', 'qa_hr_finance', 'finance', 'core.qa_link_wrong'); exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAIL: handler returning text accepted'; end if;
  v_failed := false;
  begin perform core.link_register_handler('qa.paid', 'qa_hr_finance', 'desk', 'core.qa_link_ok'); exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAIL: handler for a product outside the link accepted'; end if;

  -- account 1: HR + Finance, link on. account 2: HR + Finance, link off.
  insert into core.organisation (name, kind) values ('QA Ev One', 'school') returning id into o1;
  a1 := core.account_of_org(o1);
  insert into core.organisation (name, kind, account_id) values ('QA Ev One Fin', 'school', a1) returning id into o1f;
  insert into core.subscription (org_id, product_code, status) values (o1, 'hr', 'active'), (o1f, 'finance', 'active');
  insert into core.link_setting (account_id, link_key, enabled) values (a1, 'qa_hr_finance', true);
  insert into core.organisation (name, kind) values ('QA Ev Two', 'school') returning id into o2;
  a2 := core.account_of_org(o2);
  insert into core.subscription (org_id, product_code, status) values (o2, 'hr', 'active'), (o2, 'finance', 'active');

  -- link off: nothing is stored
  if core.emit_link_event(o2, 'hr', 'qa.paid', '{"amount": 5}', 'pay-1') is not null then raise exception 'FAIL: event stored with link off'; end if;
  if exists (select 1 from core.link_event where account_id = a2) then raise exception 'FAIL: outbox grew with link off'; end if;
  -- an unknown kind is not stored either
  if core.emit_link_event(o1, 'hr', 'qa.nobody', '{}', 'x-1') is not null then raise exception 'FAIL: event without handler stored'; end if;

  -- link on: stored once, however often it is emitted
  e1 := core.emit_link_event(o1, 'hr', 'qa.paid', '{"amount": 5}', 'pay-1');
  e1b := core.emit_link_event(o1, 'hr', 'qa.paid', '{"amount": 5}', 'pay-1');
  if e1 is null or e1 <> e1b then raise exception 'FAIL: idempotent emit (% vs %)', e1, e1b; end if;
  if (select count(*) from core.link_event where account_id = a1) <> 1 then raise exception 'FAIL: duplicate event'; end if;
  -- the same key from account 2 is a different event (keys are per account)
  -- a bad payload never raises into the source
  if core.emit_link_event(o1, 'hr', 'qa.paid', '[1]'::jsonb, 'bad-1') is not null then raise exception 'FAIL: bad payload stored'; end if;

  -- dispatch: delivered once
  r := core.link_dispatch(200);
  select * into ev from core.link_event where id = e1;
  if ev.status <> 'done' then raise exception 'FAIL: event not done: % %', ev.status, ev.last_error; end if;
  if (select n from core.qa_link_sink where event_id = e1) <> 1 then raise exception 'FAIL: handler not run once'; end if;
  if (select account_id from core.qa_link_sink where event_id = e1) <> a1 then raise exception 'FAIL: handler got another account'; end if;
  -- dispatching again changes nothing; a re-opened event does not run a handler that already succeeded
  perform core.link_dispatch(200);
  update core.link_event set status = 'pending', next_try = now() - interval '1 second' where id = e1;
  perform core.link_dispatch(200);
  if (select n from core.qa_link_sink where event_id = e1) <> 1 then raise exception 'FAIL: handler re-run after success'; end if;
  if (select attempts from core.link_delivery where event_id = e1 and handler_id = h_ok) <> 1 then raise exception 'FAIL: delivery attempts'; end if;

  -- retries with back-off, then dead letter; a succeeded sibling handler is not re-run meanwhile
  h_bad := core.link_register_handler('qa.paid', 'qa_hr_finance', 'finance', 'core.qa_link_bad');
  e2 := core.emit_link_event(o1, 'hr', 'qa.paid', '{"fail": "yes"}', 'pay-2');
  perform core.link_dispatch(200);
  select * into ev from core.link_event where id = e2;
  if ev.status <> 'pending' or ev.attempts <> 1 or ev.next_try <= now() or ev.last_error not like '%qa failure%' then
    raise exception 'FAIL: first failure not scheduled for retry: % % % %', ev.status, ev.attempts, ev.next_try, ev.last_error;
  end if;
  perform core.link_dispatch(200);     -- not due yet
  if (select attempts from core.link_event where id = e2) <> 1 then raise exception 'FAIL: retried before back-off'; end if;
  for i in 2..8 loop
    update core.link_event set next_try = now() - interval '1 second' where id = e2;
    perform core.link_dispatch(200);
  end loop;
  select * into ev from core.link_event where id = e2;
  if ev.status <> 'dead' or ev.attempts <> 8 then raise exception 'FAIL: not dead after 8 attempts: % %', ev.status, ev.attempts; end if;
  if (select n from core.qa_link_sink where event_id = e2) <> 1 then raise exception 'FAIL: sibling handler re-run during retries'; end if;
  if (select status from core.link_delivery where event_id = e2 and handler_id = h_bad) <> 'failed' then raise exception 'FAIL: failed delivery not logged'; end if;
  -- console retry puts a dead event back in the queue (audited); discard closes it
  if not core.link_event_retry(e2, 'qa@example.com') then raise exception 'FAIL: retry refused'; end if;
  if (select status || attempts from core.link_event where id = e2) <> 'pending0' then raise exception 'FAIL: retry state'; end if;
  if not exists (select 1 from core.audit_event where action = 'link.event_retry' and entity_id = e2::text) then raise exception 'FAIL: retry not audited'; end if;
  if not core.link_event_discard(e2, 'qa@example.com') then raise exception 'FAIL: discard refused'; end if;
  if (select status from core.link_event where id = e2) <> 'skipped' then raise exception 'FAIL: discard state'; end if;

  -- a link switched off after the event was stored: delivered nowhere, marked skipped (not retried, not dead)
  update core.link_handler set active = false where id = h_bad;
  e3 := core.emit_link_event(o1, 'hr', 'qa.paid', '{}', 'pay-3');
  update core.link_setting set enabled = false where account_id = a1;
  perform core.link_dispatch(200);
  if (select status from core.link_event where id = e3) <> 'skipped' then raise exception 'FAIL: off link not skipped'; end if;
  if exists (select 1 from core.qa_link_sink where event_id = e3) then raise exception 'FAIL: delivered while off'; end if;
  update core.link_setting set enabled = true where account_id = a1;

  -- a missing handler function fails (retry), it does not stop the dispatcher
  insert into core.link_handler (event_kind, link_key, target_product, handler_schema, handler_name) values ('qa.ghost', 'qa_hr_finance', 'finance', 'core', 'qa_no_such_fn');
  e4 := core.emit_link_event(o1, 'hr', 'qa.ghost', '{}', 'ghost-1');
  e5 := core.emit_link_event(o1, 'hr', 'qa.paid', '{}', 'pay-5');
  perform core.link_dispatch(200);
  if (select status from core.link_event where id = e4) <> 'pending' or (select last_error from core.link_event where id = e4) not like '%missing%' then raise exception 'FAIL: ghost handler'; end if;
  if (select status from core.link_event where id = e5) <> 'done' then raise exception 'FAIL: dispatcher stopped by a broken handler'; end if;

  -- isolation: nothing of account 1 reached account 2
  if exists (select 1 from core.qa_link_sink where account_id = a2) then raise exception 'FAIL: cross-account delivery'; end if;

  -- housekeeping keeps fresh events
  perform core.link_housekeeping();
  if not exists (select 1 from core.link_event where id = e1) then raise exception 'FAIL: housekeeping removed a fresh event'; end if;
  raise notice 'test-0562 OK';
end $$;
