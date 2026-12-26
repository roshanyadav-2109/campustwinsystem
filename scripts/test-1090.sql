-- Self-test for 1090 and 1091 (committee meetings and their actions). Builds two organisations of its own. Checks: who may call,
-- see, write up and approve; quorum and attendance; minutes locked and corrections added; actions as tasks; a confidential
-- committee stays hidden from desk admins, the owner, other staff, task lists, reports, audit trail and data export; students
-- and another organisation get nothing. Rolled back.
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
declare
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ua uuid := gen_random_uuid();
  uc uuid := gen_random_uuid(); us uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); uo2 uuid := gen_random_uuid();
  c1 bigint; c2 bigint; m1 bigint; m2 bigint; i1 bigint; i2 bigint; j1 bigint; t1 bigint; t2 bigint; p bigint[]; r text; n int; j jsonb;
  today date := (now() at time zone 'Asia/Kolkata')::date; u uuid;
begin
  insert into auth.users (id, email, aud, role) values
    (uo, 'qa-mt-owner@example.com', 'authenticated', 'authenticated'), (ug, 'qa-mt-admin@example.com', 'authenticated', 'authenticated'),
    (ua, 'qa-mt-agent@example.com', 'authenticated', 'authenticated'), (uc, 'qa-mt-chair@example.com', 'authenticated', 'authenticated'),
    (us, 'qa-mt-secretary@example.com', 'authenticated', 'authenticated'), (um, 'qa-mt-member@example.com', 'authenticated', 'authenticated'),
    (ux, 'qa-mt-outsider@example.com', 'authenticated', 'authenticated'), (uo2, 'qa-mt-owner2@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample - QA 1090 One'), (o2, 'Sample - QA 1090 Two');
  insert into core.subscription (org_id, product_code, status) values (o1, 'desk', 'active'), (o2, 'desk', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, uo, 'owner', 'active'), (o2, uo2, 'owner', 'active');
  insert into desk.role_grant (org_id, user_id, role) values (o1, ug, 'desk_admin'), (o1, ua, 'agent'),
    (o1, uc, 'committee_member'), (o1, us, 'committee_member'), (o1, um, 'committee_member');
  insert into desk.settings (org_id, display_name) values (o1, 'Sample - QA 1090 One'), (o2, 'Sample - QA 1090 Two');
  insert into desk.committee (org_id, name, kind, quorum) values (o1, 'Academic council', 'generic', 3) returning id into c1;
  insert into desk.committee (org_id, name, kind, quorum) values (o1, 'Internal Complaints Committee', 'icc', 2) returning id into c2;
  insert into desk.committee_member (org_id, committee_id, user_id, name, role) values
    (o1, c1, uc, 'Chair', 'chair'), (o1, c1, us, 'Secretary', 'secretary'), (o1, c1, um, 'Member', 'member'), (o1, c1, null, 'Outside expert', 'external'),
    (o1, c2, uc, 'Chair', 'chair'), (o1, c2, um, 'Member', 'member');

  -- ------------------------------------------------------------ 1. calling
  foreach u in array array[um, ua, ux, uo2] loop
    perform pg_temp.act(u);
    r := pg_temp.try(format('select desk.meeting_save(%L, null, jsonb_build_object(''committee_id'', %s, ''title'', ''x'', ''held_on'', %L, ''starts_at'', ''10:00'', ''place'', ''Hall'', ''items'', jsonb_build_array(''a'')))', o1, c1, today));
    if r = 'ok' then raise exception 'FAIL 1: % called a meeting', u; end if;
    perform pg_temp.su();
  end loop;
  perform pg_temp.act(us);
  m1 := desk.meeting_save(o1, null, jsonb_build_object('committee_id', c1, 'title', 'First meeting', 'held_on', today, 'starts_at', '10:00', 'place', 'Hall', 'items', jsonb_build_array('Calendar', 'Syllabus')));
  r := pg_temp.try(format('insert into desk.meeting_item (org_id, meeting_id, ord, title) values (%L, %s, 9, ''Sneak'')', o1, m1));
  if r not like '%permission denied%' then raise exception 'FAIL 1: direct insert: %', r; end if;
  select id into i1 from desk.meeting_item where meeting_id = m1 and ord = 1;
  select id into i2 from desk.meeting_item where meeting_id = m1 and ord = 2;
  perform desk.meeting_item_move(i2, -1);
  if (select ord from desk.meeting_item where id = i2) <> 1 then raise exception 'FAIL 1: the item did not move'; end if;
  perform pg_temp.su();
  if (select count(*) from desk.meeting_person where meeting_id = m1) <> 4 then raise exception 'FAIL 1: members not called'; end if;
  if (select count(*) from desk.notification where meeting_id = m1 and kind = 'meeting_called' and user_id in (uc, um)) <> 2 then raise exception 'FAIL 1: members not told'; end if;
  if exists (select 1 from desk.notification where meeting_id = m1 and user_id in (ug, uo, ua)) then raise exception 'FAIL 1: a non-member was told'; end if;

  -- ------------------------------------------------------------ 2. who sees a meeting of an ordinary committee
  foreach u in array array[uc, us, um, ug, uo] loop
    perform pg_temp.act(u);
    if (select count(*) from desk.meeting where id = m1) <> 1 then raise exception 'FAIL 2: % cannot see it', u; end if;
    perform pg_temp.su();
  end loop;
  foreach u in array array[ua, ux, uo2] loop
    perform pg_temp.act(u);
    if (select count(*) from desk.meeting) + (select count(*) from desk.meeting_item) + (select count(*) from desk.meeting_person) <> 0 then raise exception 'FAIL 2: % sees rows', u; end if;
    if pg_temp.try(format('select desk.meeting_view(%s)', m1)) not like '%not found%' then raise exception 'FAIL 2: % opened it', u; end if;
    perform pg_temp.su();
  end loop;

  -- ------------------------------------------------------------ 3. attendance, minutes, actions, approval
  perform pg_temp.act(um);
  if pg_temp.try(format('select desk.meeting_minute(%s, ''x'', null)', i1)) not like '%Only the chair%' then raise exception 'FAIL 3: a member wrote minutes'; end if;
  perform pg_temp.su();
  perform pg_temp.act(uc);
  if pg_temp.try(format('select desk.meeting_approve(%s)', m1)) not like '%attendance%' then raise exception 'FAIL 3: approved without attendance'; end if;
  perform pg_temp.su();
  perform pg_temp.act(us);
  select array_agg(id) into p from desk.meeting_person where meeting_id = m1 and role in ('chair', 'secretary', 'member');
  perform desk.meeting_attendance(m1, p);
  perform desk.meeting_minute(i1, 'Discussed.', 'Approved the calendar.');
  t1 := desk.meeting_action_add(i1, 'Publish the calendar', um, today + 5);
  t2 := desk.meeting_action_add(i2, 'Wrong action', us, today + 5);
  perform desk.meeting_action_remove(t2);
  if pg_temp.try(format('select desk.meeting_action_add(%s, ''x'', %L, %L)', i1, ux, today + 5)) not like '%member of this committee%' then raise exception 'FAIL 3: action to an outsider'; end if;
  if pg_temp.try(format('select desk.meeting_action_add(%s, ''x'', null, %L)', i1, today)) not like '%person and a due date%' then raise exception 'FAIL 3: action without a person'; end if;
  if pg_temp.try(format('select desk.meeting_approve(%s)', m1)) not like '%Only the chair%' then raise exception 'FAIL 3: the secretary approved'; end if;
  perform pg_temp.su();
  perform pg_temp.act(uc);
  if pg_temp.try(format('select desk.meeting_approve(%s)', m1)) not like '%Every agenda item%' then raise exception 'FAIL 3: approved with a blank item'; end if;
  perform desk.meeting_minute(i2, 'Deferred.', null);
  if pg_temp.try(format('select desk.meeting_correct(%s, null, ''Too early'')', m1)) not like '%not approved yet%' then raise exception 'FAIL 3: corrected before approval'; end if;
  perform desk.meeting_approve(m1);
  if pg_temp.try(format('select desk.meeting_minute(%s, ''changed'', null)', i1)) not like '%locked%' then raise exception 'FAIL 3: minutes changed after approval'; end if;
  if pg_temp.try(format('select desk.meeting_attendance(%s, ''{}'')', m1)) not like '%locked%' then raise exception 'FAIL 3: attendance changed after approval'; end if;
  if pg_temp.try(format('select desk.meeting_action_remove(%s)', t1)) not like '%locked%' then raise exception 'FAIL 3: action removed after approval'; end if;
  perform desk.meeting_correct(m1, i1, 'The calendar was approved with one change.');
  j := desk.meeting_view(m1);
  if jsonb_array_length(j -> 'corrections') <> 1 or j -> 'items' -> 1 ->> 'decision' <> 'Approved the calendar.' then raise exception 'FAIL 3: view wrong: %', j; end if;
  perform pg_temp.su();
  if pg_temp.try(format('update desk.meeting_item set minutes = ''x'' where id = %s', i1)) not like '%locked%' then raise exception 'FAIL 3: lock trigger'; end if;
  if pg_temp.try('update desk.meeting_correction set body = ''other words''') not like '%cannot be changed%' then raise exception 'FAIL 3: correction edited'; end if;
  if pg_temp.try(format('update desk.task set title = ''Other'' where id = %s', t1)) not like '%cannot be reworded%' then raise exception 'FAIL 3: action reworded'; end if;

  -- the person the action is given to (a committee member, not desk staff) sees it and moves it on; other staff do not see it
  perform pg_temp.act(um);
  if (select count(*) from desk.task_list(o1, 'mine') where id = t1) <> 1 then raise exception 'FAIL 3: not in my tasks'; end if;
  perform desk.task_status(t1, 'in_progress');
  perform desk.task_comment_add(t1, 'Started.');
  perform pg_temp.su();
  if not exists (select 1 from desk.notification where user_id = um and task_id = t1 and kind = 'task_assigned') then raise exception 'FAIL 3: not told of the action'; end if;
  perform pg_temp.act(ua);
  if (select count(*) from desk.task where id = t1) <> 0 or pg_temp.try(format('select desk.task_view(%s)', t1)) not like '%not found%' then raise exception 'FAIL 3: an agent sees a meeting task'; end if;
  perform pg_temp.su();

  -- ------------------------------------------------------------ 4. a confidential committee
  perform pg_temp.act(ug);
  r := pg_temp.try(format('select desk.meeting_save(%L, null, jsonb_build_object(''committee_id'', %s, ''title'', ''x'', ''held_on'', %L, ''starts_at'', ''10:00'', ''place'', ''Room'', ''items'', jsonb_build_array(''a'')))', o1, c2, today));
  if r = 'ok' then raise exception 'FAIL 4: a desk admin called an ICC meeting'; end if;
  perform pg_temp.su();
  perform pg_temp.act(uc);
  m2 := desk.meeting_save(o1, null, jsonb_build_object('committee_id', c2, 'title', 'SECRET-TITLE', 'held_on', today, 'starts_at', '11:00', 'place', 'Room', 'items', jsonb_build_array('SECRET-ITEM')));
  select id into j1 from desk.meeting_item where meeting_id = m2;
  perform desk.meeting_minute(j1, 'SECRET-MINUTES', 'SECRET-DECISION');
  t2 := desk.meeting_action_add(j1, 'SECRET-ACTION', um, today + 2);
  if pg_temp.try(format('select desk.meeting_action_add(%s, ''x'', %L, %L)', j1, ua, today + 2)) not like '%member of this committee%' then raise exception 'FAIL 4: action outside the committee'; end if;
  perform pg_temp.su();
  perform pg_temp.act(um);
  if (select count(*) from desk.meeting where id = m2) <> 1 or (select count(*) from desk.task where id = t2) <> 1 then raise exception 'FAIL 4: a member cannot see it'; end if;
  perform desk.task_comment_add(t2, 'SECRET-COMMENT');
  perform pg_temp.su();
  foreach u in array array[uo, ug, ua, us, ux, uo2] loop
    perform pg_temp.act(u);
    if (select count(*) from desk.meeting where id = m2) + (select count(*) from desk.meeting_item where meeting_id = m2) + (select count(*) from desk.meeting_person where meeting_id = m2)
       + (select count(*) from desk.task where id = t2) + (select count(*) from desk.task_comment where task_id = t2) + (select count(*) from desk.task_assignee where task_id = t2) <> 0 then
      raise exception 'FAIL 4: % sees the confidential meeting', u; end if;
    if pg_temp.try(format('select desk.meeting_view(%s)', m2)) not like '%not found%' then raise exception 'FAIL 4: % opened it', u; end if;
    if pg_temp.try(format('select desk.task_view(%s)', t2)) not like '%not found%' then raise exception 'FAIL 4: % opened the action', u; end if;
    if u <> uo2 and exists (select 1 from desk.meeting_committees(o1) x where x.id = c2) then raise exception 'FAIL 4: % is offered the committee', u; end if;
    perform pg_temp.su();
  end loop;
  perform pg_temp.act(ug);
  if (desk.task_report(o1, today - 1, today + 30) ->> 'due')::int <> 1 then raise exception 'FAIL 4: the report counts the confidential action'; end if;
  select count(*) into n from desk.audit_event e where e.org_id = o1 and to_jsonb(e)::text like '%SECRET-%';
  if n <> 0 then raise exception 'FAIL 4: % audit lines carry the contents', n; end if;
  perform desk.export_begin(o1);
  foreach r in array array['meeting', 'meeting_item', 'meeting_person', 'task', 'task_assignee', 'task_comment', 'notification'] loop
    if desk.export_table(o1, r)::text like '%SECRET-%' then raise exception 'FAIL 4: exported in %', r; end if;
  end loop;
  perform pg_temp.su();
  -- it stays confidential if the committee is later changed
  update desk.committee set kind = 'generic' where id = c2;
  perform pg_temp.act(ug);
  if (select count(*) from desk.meeting where id = m2) <> 0 then raise exception 'FAIL 4: opened by changing the committee'; end if;
  perform pg_temp.su();
  -- removed from the committee: access ends, also to the action
  update desk.committee_member set active = false where committee_id = c2 and user_id = um;
  perform pg_temp.act(um);
  if (select count(*) from desk.meeting where id = m2) + (select count(*) from desk.task where id = t2) <> 0 then raise exception 'FAIL 4: a removed member still sees it'; end if;
  perform pg_temp.su();

  perform pg_temp.act(um);
  if desk.meeting_letterhead(o1) ->> 'name' <> 'Sample - QA 1090 One' then raise exception 'FAIL: no letterhead'; end if;
  if desk.meeting_letterhead(o2) is not null then raise exception 'FAIL: another institution''s letterhead'; end if;
  perform pg_temp.su();

  -- ------------------------------------------------------------ 5. a student on a committee gets nothing
  declare sc bigint; st bigint; up uuid := gen_random_uuid();
  begin
    insert into auth.users (id, email, aud, role) values (up, 'qa-mt-student@example.com', 'authenticated', 'authenticated');
    insert into public.school (name, slug) values ('Sample - QA 1090 School', 'qa-1090-school') returning id into sc;
    insert into public.student (school_id, admission_no, full_name) values (sc, 'QA1090', 'Sample Student') returning id into st;
    insert into public.person_membership (user_id, school_id, role, student_id) values (up, sc, 'student', st);
    insert into desk.role_grant (org_id, user_id, role) values (o1, up, 'committee_member');
    insert into desk.committee_member (org_id, committee_id, user_id, name, role) values (o1, c1, up, 'Student member', 'member');
    if not desk._mtg_learner(up) or desk._mtg_learner(um) then raise exception 'FAIL 5: student not recognised'; end if;
    perform pg_temp.act(us);
    m2 := desk.meeting_save(o1, null, jsonb_build_object('committee_id', c1, 'title', 'With a student member', 'held_on', today + 1, 'starts_at', '10:00', 'link', 'https://example.com/meet', 'items', jsonb_build_array('a')));
    if pg_temp.try(format('select desk.meeting_attendance(%s, ''{}'')', m2)) not like '%on or after the day%' then raise exception 'FAIL 5: attendance before the day'; end if;
    perform pg_temp.su();
    if exists (select 1 from desk.notification where user_id = up) then raise exception 'FAIL 5: the student was told'; end if;
    perform pg_temp.act(up);
    if (select count(*) from desk.meeting) <> 0 or pg_temp.try(format('select desk.meeting_view(%s)', m1)) not like '%not found%' then raise exception 'FAIL 5: the student sees meetings'; end if;
    perform pg_temp.su();
  end;
end $$;
rollback;
