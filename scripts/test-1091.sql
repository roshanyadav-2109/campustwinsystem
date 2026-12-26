-- Self-test for 1091 (meeting actions as tasks). A confidential committee's action is seen by its members only: not by the owner,
-- a desk admin or another institution; not in the audit trail or the data export; locked once the minutes are approved. Rolled back.
begin;
create function pg_temp.act(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', '{}', true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.su() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '{}', true); end $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;

do $$
declare o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uo2 uuid := gen_random_uuid();
  c bigint; m bigint; i bigint; t bigint; u uuid; p bigint[]; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  insert into auth.users (id, email, aud, role) values (ug, 'qa-ma-admin@example.com', 'authenticated', 'authenticated'), (uc, 'qa-ma-chair@example.com', 'authenticated', 'authenticated'),
    (um, 'qa-ma-member@example.com', 'authenticated', 'authenticated'), (uo2, 'qa-ma-owner2@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample - QA 1091 One'), (o2, 'Sample - QA 1091 Two');
  insert into core.subscription (org_id, product_code, status) values (o1, 'desk', 'active'), (o2, 'desk', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o2, uo2, 'owner', 'active');
  insert into desk.role_grant (org_id, user_id, role) values (o1, ug, 'desk_admin'), (o1, uc, 'committee_member'), (o1, um, 'committee_member');
  insert into desk.settings (org_id, display_name) values (o1, 'Sample - QA 1091 One');
  insert into desk.committee (org_id, name, kind, quorum) values (o1, 'Internal Complaints Committee', 'icc', 2) returning id into c;
  insert into desk.committee_member (org_id, committee_id, user_id, name, role) values (o1, c, uc, 'Chair', 'chair'), (o1, c, um, 'Member', 'member');

  perform pg_temp.act(uc);
  m := desk.meeting_save(o1, null, jsonb_build_object('committee_id', c, 'title', 'SECRET-TITLE', 'held_on', today, 'starts_at', '11:00', 'place', 'Room', 'items', jsonb_build_array('SECRET-ITEM')));
  select id into i from desk.meeting_item where meeting_id = m;
  t := desk.meeting_action_add(i, 'SECRET-ACTION', um, today + 2);
  perform pg_temp.su();
  perform pg_temp.act(um);
  if (select count(*) from desk.task_list(o1, 'mine') where id = t) <> 1 then raise exception 'FAIL: the member does not see the action'; end if;
  perform desk.task_comment_add(t, 'SECRET-COMMENT');
  if pg_temp.try(format('select desk.meeting_action_add(%s, ''x'', %L, %L)', i, um, today)) not like '%Only the chair%' then raise exception 'FAIL: a member gave out an action'; end if;
  perform pg_temp.su();
  foreach u in array array[ug, uo2] loop
    perform pg_temp.act(u);
    if (select count(*) from desk.task where id = t) <> 0 or pg_temp.try(format('select desk.task_view(%s)', t)) not like '%not found%' then raise exception 'FAIL: % sees the action', u; end if;
    perform pg_temp.su();
  end loop;
  perform pg_temp.act(ug);
  if exists (select 1 from desk.audit_event e where e.org_id = o1 and to_jsonb(e)::text like '%SECRET-%') then raise exception 'FAIL: in the audit trail'; end if;
  if desk.export_table(o1, 'task')::text || desk.export_table(o1, 'task_comment')::text || desk.export_table(o1, 'meeting')::text like '%SECRET-%' then raise exception 'FAIL: in the export'; end if;
  perform pg_temp.su();
  perform pg_temp.act(uc);
  select array_agg(id) into p from desk.meeting_person where meeting_id = m;
  perform desk.meeting_attendance(m, p);
  perform desk.meeting_minute(i, 'Heard.', 'Noted.');
  perform desk.meeting_approve(m);
  if pg_temp.try(format('select desk.task_update(%s, ''{"title": "Other words"}'')', t)) = 'ok' then raise exception 'FAIL: the action was reworded after approval'; end if;
  if pg_temp.try(format('select desk.meeting_action_remove(%s)', t)) not like '%locked%' then raise exception 'FAIL: the action was removed after approval'; end if;
  perform pg_temp.su();
end $$;
rollback;
