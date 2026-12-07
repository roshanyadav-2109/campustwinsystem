-- Self-test for 0849 (Desk task management). Needs 0848 (run after it). Builds two organisations of its own (no sample data needed) and checks:
-- who may create and who may give a task to others, status changes, checklist, comments (append-only), changing a task, repeating tasks
-- (daily, weekly with an end date, monthly: the next one is made once, with the checklist cleared), the views (mine, made, team, overdue, done),
-- the done-on-time report and who may read it, the reminders (once each), tasks linked to a confidential file or a request, deleting,
-- viewers read only, and that one organisation never sees or touches another's tasks. Rolled back.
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
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); uo2 uuid := gen_random_uuid(); ua2 uuid := gen_random_uuid();
  t1 bigint; t2 bigint; t3 bigint; t4 bigint; t5 bigint; t6 bigint; t7 bigint; t8 bigint; t9 bigint; t10 bigint; t11 bigint; tl bigint; tn bigint; tt bigint; tx bigint;
  fc bigint; fnorm bigint; tick bigint; it bigint; nx bigint; r text; n int; j jsonb; today date := (now() at time zone 'Asia/Kolkata')::date; d date;
begin
  insert into auth.users (id, email, aud, role) values
    (uo, 'qa-tk-owner@example.com', 'authenticated', 'authenticated'), (ug, 'qa-tk-admin@example.com', 'authenticated', 'authenticated'),
    (ul, 'qa-tk-lead@example.com', 'authenticated', 'authenticated'), (ua, 'qa-tk-agent.one@example.com', 'authenticated', 'authenticated'),
    (ub, 'qa-tk-agent.two@example.com', 'authenticated', 'authenticated'), (uv, 'qa-tk-viewer@example.com', 'authenticated', 'authenticated'),
    (ux, 'qa-tk-outsider@example.com', 'authenticated', 'authenticated'), (uo2, 'qa-tk-owner2@example.com', 'authenticated', 'authenticated'),
    (ua2, 'qa-tk-agent2@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample - QA 0849 One'), (o2, 'Sample - QA 0849 Two');
  insert into core.subscription (org_id, product_code, status) values (o1, 'desk', 'active'), (o2, 'desk', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, uo, 'owner', 'active'), (o2, uo2, 'owner', 'active');
  insert into desk.role_grant (org_id, user_id, role) values (o1, ug, 'desk_admin'), (o1, ul, 'team_lead'), (o1, ua, 'agent'), (o1, ub, 'agent'), (o1, uv, 'viewer'), (o2, ua2, 'agent');
  insert into desk.settings (org_id, display_name) values (o1, 'Sample - QA 0849 One'), (o2, 'Sample - QA 0849 Two');

  -- ------------------------------------------------------------ 1. creating and giving tasks
  perform pg_temp.act(ua);
  t1 := desk.task_create(o1, '{"title": "Prepare the audit folder", "priority": "high"}');   -- no assignee: the maker
  perform pg_temp.su();
  if (select count(*) from desk.task_assignee where task_id = t1 and user_id = ua) <> 1 then raise exception 'FAIL 1: the maker is not the assignee'; end if;
  perform pg_temp.act(ua);
  r := pg_temp.try(format('select desk.task_create(%L, jsonb_build_object(''title'', ''For someone else'', ''assignees'', jsonb_build_array(%L)))', o1, ub));
  if r not like '%give a task to yourself%' then raise exception 'FAIL 1: agent gave a task to another: %', r; end if;
  perform pg_temp.su();
  foreach r in array array[uv::text, ux::text] loop
    perform pg_temp.act(r::uuid);
    if pg_temp.try(format('select desk.task_create(%L, ''{"title": "Not allowed"}'')', o1)) not like '%cannot create tasks%' then raise exception 'FAIL 1: % created a task', r; end if;
    perform pg_temp.su();
  end loop;
  perform pg_temp.act(ul);
  t2 := desk.task_create(o1, jsonb_build_object('title', 'Update the fee notice', 'description', 'Use the new dates.', 'due_date', today + 3, 'assignees', jsonb_build_array(ub, ua), 'items', jsonb_build_array('Draft', 'Review')));
  r := pg_temp.try(format('select desk.task_create(%L, jsonb_build_object(''title'', ''To a viewer'', ''assignees'', jsonb_build_array(%L)))', o1, uv));
  if r not like '%help desk team%' then raise exception 'FAIL 1: given to a viewer: %', r; end if;
  r := pg_temp.try(format('select desk.task_create(%L, jsonb_build_object(''title'', ''To an outsider'', ''assignees'', jsonb_build_array(%L)))', o1, ux));
  if r not like '%help desk team%' then raise exception 'FAIL 1: given to an outsider: %', r; end if;
  r := pg_temp.try(format('select desk.task_create(%L, ''{"title": ""}'')', o1));
  if r not like '%title%' then raise exception 'FAIL 1: empty title: %', r; end if;
  r := pg_temp.try(format('select desk.task_create(%L, ''{"title": "x", "priority": "asap"}'')', o1));
  if r not like '%Unknown priority%' then raise exception 'FAIL 1: bad priority: %', r; end if;
  r := pg_temp.try(format('select desk.task_create(%L, ''{"title": "x", "recur": "daily"}'')', o1));
  if r not like '%needs a due date%' then raise exception 'FAIL 1: repeat without a date: %', r; end if;
  r := pg_temp.try(format('select desk.task_create(%L, jsonb_build_object(''title'', ''x'', ''recur'', ''yearly'', ''due_date'', %L::date))', o1, today));
  if r not like '%daily, weekly or monthly%' then raise exception 'FAIL 1: odd repeat: %', r; end if;
  r := pg_temp.try(format('select desk.task_create(%L, jsonb_build_object(''title'', ''x'', ''recur'', ''daily'', ''due_date'', %L, ''recur_until'', %L))', o1, today, today - 1));
  if r not like '%before the due date%' then raise exception 'FAIL 1: end before start: %', r; end if;
  perform pg_temp.su();
  if (select count(*) from desk.task_assignee where task_id = t2) <> 2 or (select count(*) from desk.task_item where task_id = t2) <> 2 then raise exception 'FAIL 1: assignees or items missing'; end if;
  if not exists (select 1 from desk.notification where user_id = ub and kind = 'task_assigned' and task_id = t2) then raise exception 'FAIL 1: the assignee was not told'; end if;
  if exists (select 1 from desk.notification where user_id = ul and task_id = t2) then raise exception 'FAIL 1: the maker was told about their own task'; end if;
  -- direct writes are refused
  perform pg_temp.act(ua);
  r := pg_temp.try(format('insert into desk.task (org_id, title) values (%L, ''Sneaky'')', o1));
  if r not like '%permission denied%' then raise exception 'FAIL 1: direct insert: %', r; end if;
  r := pg_temp.try(format('update desk.task set title = ''Changed'' where id = %s', t1));
  if r not like '%permission denied%' then raise exception 'FAIL 1: direct update: %', r; end if;
  perform pg_temp.su();

  -- ------------------------------------------------------------ 2. status, checklist, comments
  perform pg_temp.act(uv);
  r := pg_temp.try(format('select desk.task_status(%s, ''done'')', t2));
  if r not like '%cannot change tasks%' then raise exception 'FAIL 2: viewer changed status: %', r; end if;
  r := pg_temp.try(format('select desk.task_comment_add(%s, ''hello'')', t2));
  if r not like '%cannot change tasks%' then raise exception 'FAIL 2: viewer commented: %', r; end if;
  select count(*) into n from desk.task where id = t2;
  if n <> 1 then raise exception 'FAIL 2: viewer cannot read a task'; end if;
  perform pg_temp.su();
  -- an agent it is not given to cannot change its status or checklist (but can comment: they can open it)
  perform pg_temp.act(ul); t3 := desk.task_create(o1, jsonb_build_object('title', 'Only for the second agent', 'assignees', jsonb_build_array(ub), 'items', jsonb_build_array('One'))); perform pg_temp.su();
  perform pg_temp.act(ua);
  r := pg_temp.try(format('select desk.task_status(%s, ''done'')', t3));
  if r not like '%Only the people it is given to%' then raise exception 'FAIL 2: a stranger changed the status: %', r; end if;
  r := pg_temp.try(format('select desk.task_item_add(%s, ''Sneak'')', t3));
  if r not like '%Only the people it is given to%' then raise exception 'FAIL 2: a stranger changed the checklist: %', r; end if;
  perform desk.task_comment_add(t3, 'Can I help with this?');
  perform pg_temp.su();
  perform pg_temp.act(ub);
  r := pg_temp.try(format('select desk.task_status(%s, ''finished'')', t3));
  if r not like '%Unknown status%' then raise exception 'FAIL 2: odd status: %', r; end if;
  perform desk.task_status(t3, 'in_progress');
  perform desk.task_status(t3, 'blocked');
  perform desk.task_status(t3, 'in_progress');
  select id into it from desk.task_item where task_id = t3;
  perform desk.task_item_set(it, true);
  perform desk.task_item_add(t3, 'Two');
  perform pg_temp.su();
  if (select count(*) from desk.task_item where task_id = t3 and done) <> 1 or (select count(*) from desk.task_item where task_id = t3) <> 2 then raise exception 'FAIL 2: checklist'; end if;
  perform pg_temp.act(ub); perform desk.task_item_remove((select id from desk.task_item where task_id = t3 and label = 'Two')); perform desk.task_status(t3, 'done'); perform pg_temp.su();
  if (select status from desk.task where id = t3) <> 'done' or (select completed_at from desk.task where id = t3) is null or (select completed_by from desk.task where id = t3) <> ub then raise exception 'FAIL 2: done not stamped'; end if;
  perform pg_temp.act(ub); perform desk.task_status(t3, 'todo'); perform pg_temp.su();
  if (select completed_at from desk.task where id = t3) is not null then raise exception 'FAIL 2: reopening did not clear the finish time'; end if;
  if not exists (select 1 from desk.notification where user_id = ul and kind = 'task_comment' and task_id = t3) then raise exception 'FAIL 2: the maker was not told about the comment'; end if;
  -- comments cannot be edited or removed
  r := pg_temp.try(format('update desk.task_comment set body = ''x'' where task_id = %s', t3));
  if r not like '%cannot be changed%' then raise exception 'FAIL 2: comment edited: %', r; end if;
  r := pg_temp.try(format('delete from desk.task_comment where task_id = %s', t3));
  if r not like '%cannot be changed%' then raise exception 'FAIL 2: comment deleted: %', r; end if;

  -- ------------------------------------------------------------ 3. changing a task: maker or team lead
  perform pg_temp.act(ub);
  r := pg_temp.try(format('select desk.task_update(%s, ''{"title": "Renamed"}'')', t3));
  if r not like '%maker or a team lead%' then raise exception 'FAIL 3: assignee renamed the task: %', r; end if;
  perform pg_temp.su();
  perform pg_temp.act(ul);
  perform desk.task_update(t3, jsonb_build_object('title', 'Renamed by the lead', 'due_date', today + 9, 'assignees', jsonb_build_array(ub, ua)));
  r := pg_temp.try(format('select desk.task_update(%s, ''{"priority": "asap"}'')', t3));
  if r not like '%Unknown priority%' then raise exception 'FAIL 3: bad priority on update: %', r; end if;
  perform pg_temp.su();
  if (select title from desk.task where id = t3) <> 'Renamed by the lead' or (select count(*) from desk.task_assignee where task_id = t3) <> 2 then raise exception 'FAIL 3: update'; end if;
  -- a maker who is an agent may change their own task but only give it to themselves
  perform pg_temp.act(ua);
  perform desk.task_update(t1, '{"description": "Everything for the auditors."}');
  r := pg_temp.try(format('select desk.task_update(%s, jsonb_build_object(''assignees'', jsonb_build_array(%L)))', t1, ub));
  if r not like '%give a task to yourself%' then raise exception 'FAIL 3: agent maker gave the task to another: %', r; end if;
  perform pg_temp.su();

  -- ------------------------------------------------------------ 4. repeating tasks
  perform pg_temp.act(ul);
  t4 := desk.task_create(o1, jsonb_build_object('title', 'Daily attendance check', 'due_date', today - 3, 'recur', 'daily', 'assignees', jsonb_build_array(ub), 'items', jsonb_build_array('Open register')));
  t5 := desk.task_create(o1, jsonb_build_object('title', 'Weekly report', 'due_date', today, 'recur', 'weekly', 'recur_until', today, 'assignees', jsonb_build_array(ub)));
  t6 := desk.task_create(o1, jsonb_build_object('title', 'Monthly stock count', 'due_date', today - 40, 'recur', 'monthly', 'assignees', jsonb_build_array(ub)));
  perform pg_temp.su();
  perform pg_temp.act(ub);
  perform desk.task_item_set((select id from desk.task_item where task_id = t4), true);
  perform desk.task_status(t4, 'done'); perform desk.task_status(t5, 'done'); perform desk.task_status(t6, 'done');
  perform pg_temp.su();
  select id, due_date into nx, d from desk.task where title = 'Daily attendance check' and id <> t4;
  if nx is null or d <> today then raise exception 'FAIL 4: daily next due % (expected today)', d; end if;
  if (select count(*) from desk.task_item where task_id = nx and not done) <> 1 or (select count(*) from desk.task_assignee where task_id = nx and user_id = ub) <> 1 then raise exception 'FAIL 4: the next one lacks the checklist or the person'; end if;
  if (select created_by from desk.task where id = nx) <> ul or (select status from desk.task where id = nx) <> 'todo' or (select recur from desk.task where id = nx) <> 'daily' then raise exception 'FAIL 4: next task fields'; end if;
  if exists (select 1 from desk.task where title = 'Weekly report' and id <> t5) then raise exception 'FAIL 4: a task was made past the end date'; end if;
  select due_date into d from desk.task where title = 'Monthly stock count' and id <> t6;
  if d is null or d < today or d > today + 31 then raise exception 'FAIL 4: monthly next due %', d; end if;
  -- marking it done again does not make a second one
  perform pg_temp.act(ub); perform desk.task_status(t4, 'todo'); perform desk.task_status(t4, 'done'); perform pg_temp.su();
  if (select count(*) from desk.task where title = 'Daily attendance check') <> 2 then raise exception 'FAIL 4: a second next task was made'; end if;
  if not exists (select 1 from desk.notification where user_id = ub and kind = 'task_assigned' and task_id = nx) then raise exception 'FAIL 4: next task not announced'; end if;

  -- ------------------------------------------------------------ 5. views
  perform pg_temp.act(ul);
  t7 := desk.task_create(o1, jsonb_build_object('title', 'Late one', 'due_date', today - 5, 'assignees', jsonb_build_array(ub)));
  perform pg_temp.su();
  perform pg_temp.act(ub);
  select count(*) into n from desk.task_list(o1, 'mine') where id in (t2, t7, nx);
  if n <> 3 then raise exception 'FAIL 5: my tasks has % of 3', n; end if;
  select count(*) into n from desk.task_list(o1, 'mine') where id = t1;
  if n <> 0 then raise exception 'FAIL 5: someone else''s task in my tasks'; end if;
  select count(*) into n from desk.task_list(o1, 'overdue') where id = t7 and overdue;
  if n <> 1 then raise exception 'FAIL 5: overdue view'; end if;
  select count(*) into n from desk.task_list(o1, 'done') where id in (t5, t6);
  if n <> 2 then raise exception 'FAIL 5: done view'; end if;
  select count(*) into n from desk.task_list(o1, 'team') where id in (t1, t2, t7);
  if n <> 3 then raise exception 'FAIL 5: team view'; end if;
  select count(*) into n from desk.task_list(o1, 'team', ua) where id in (t1, t2, t7);
  if n <> 2 then raise exception 'FAIL 5: team view for one person has % of 2 (t1, t2 are ua''s)', n; end if;
  select count(*) into n from desk.task_list(o1, 'nonsense');
  if n <> 0 then raise exception 'FAIL 5: unknown view'; end if;
  perform pg_temp.su();
  perform pg_temp.act(ul);
  select count(*) into n from desk.task_list(o1, 'made') where id in (t2, t3, t7);
  if n <> 3 then raise exception 'FAIL 5: assigned by me has % of 3', n; end if;
  j := desk.task_view(t2);
  if jsonb_array_length(j -> 'items') <> 2 or jsonb_array_length(j -> 'assignees') <> 2 or not (j ->> 'can_edit')::boolean or not (j ->> 'can_assign_others')::boolean then raise exception 'FAIL 5: task view %', j; end if;
  perform pg_temp.su();
  perform pg_temp.act(ub); j := desk.task_view(t2); perform pg_temp.su();
  if (j ->> 'can_edit')::boolean or not (j ->> 'can_status')::boolean then raise exception 'FAIL 5: view rights of an assignee %', j; end if;
  perform pg_temp.act(uv); j := desk.task_view(t2); perform pg_temp.su();
  if (j ->> 'can_edit')::boolean or (j ->> 'can_status')::boolean or (j ->> 'can_comment')::boolean then raise exception 'FAIL 5: view rights of a viewer %', j; end if;

  -- ------------------------------------------------------------ 6. the done-on-time report (a period of its own, long ago)
  perform pg_temp.act(ul);
  t8  := desk.task_create(o1, jsonb_build_object('title', 'R late', 'due_date', today - 295, 'assignees', jsonb_build_array(ub)));
  t9  := desk.task_create(o1, jsonb_build_object('title', 'R on time', 'due_date', today - 294, 'assignees', jsonb_build_array(ub)));
  t10 := desk.task_create(o1, jsonb_build_object('title', 'R open overdue', 'due_date', today - 293, 'assignees', jsonb_build_array(ub)));
  t11 := desk.task_create(o1, jsonb_build_object('title', 'R on time two', 'due_date', today - 292, 'assignees', jsonb_build_array(ua)));
  perform pg_temp.su();
  perform pg_temp.act(ub); perform desk.task_status(t8, 'done'); perform desk.task_status(t9, 'done'); perform pg_temp.su();
  perform pg_temp.act(ua); perform desk.task_status(t11, 'done'); perform pg_temp.su();
  update desk.task set completed_at = (due_date::timestamp - interval '1 hour') at time zone 'Asia/Kolkata' where id in (t9, t11);
  perform pg_temp.act(ul);
  j := desk.task_report(o1, today - 300, today - 290);
  perform pg_temp.su();
  if (j ->> 'due')::int <> 4 or (j ->> 'done')::int <> 3 or (j ->> 'on_time')::int <> 2 or (j ->> 'late')::int <> 1 or (j ->> 'overdue_open')::int <> 1 or (j ->> 'on_time_pct')::numeric <> 50.0 then raise exception 'FAIL 6: totals %', j; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'by_person') p where p ->> 'name' = 'Qa-Tk-Agent Two' and (p ->> 'due')::int = 3 and (p ->> 'overdue_open')::int = 1 and (p ->> 'on_time_pct')::numeric = 33.3) then raise exception 'FAIL 6: by person %', j; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'by_person') p where p ->> 'name' = 'Qa-Tk-Agent One' and (p ->> 'on_time_pct')::numeric = 100.0) then raise exception 'FAIL 6: by person (agent one) %', j; end if;
  perform pg_temp.act(uv); j := desk.task_report(o1, today - 300, today - 290); perform pg_temp.su();
  perform pg_temp.act(ua);
  if pg_temp.try(format('select desk.task_report(%L, current_date - 10, current_date)', o1)) not like '%Only team leads%' then raise exception 'FAIL 6: an agent read the report'; end if;
  perform pg_temp.su();
  perform pg_temp.act(uo2);
  if pg_temp.try(format('select desk.task_report(%L, current_date - 10, current_date)', o1)) not like '%Only team leads%' then raise exception 'FAIL 6: another organisation read the report'; end if;
  perform pg_temp.su();
  perform pg_temp.act(ul);
  if pg_temp.try(format('select desk.task_report(%L, current_date, current_date - 10)', o1)) not like '%Choose a period%' then raise exception 'FAIL 6: backwards period'; end if;
  perform pg_temp.su();

  -- ------------------------------------------------------------ 7. reminders, once each
  perform pg_temp.act(ul);
  tt := desk.task_create(o1, jsonb_build_object('title', 'Due tomorrow', 'due_date', today + 1, 'assignees', jsonb_build_array(ub)));
  perform pg_temp.su();
  n := desk.task_sweep();
  if n < 2 then raise exception 'FAIL 7: sweep reminded %', n; end if;
  if not exists (select 1 from desk.notification where user_id = ub and kind = 'task_due_soon' and task_id = tt) then raise exception 'FAIL 7: no due-soon reminder'; end if;
  if not exists (select 1 from desk.notification where user_id = ub and kind = 'task_overdue' and task_id = t7) then raise exception 'FAIL 7: no overdue reminder to the assignee'; end if;
  if not exists (select 1 from desk.notification where user_id = ul and kind = 'task_overdue' and task_id = t7) then raise exception 'FAIL 7: no overdue reminder to the maker'; end if;
  if exists (select 1 from desk.notification where kind in ('task_due_soon', 'task_overdue') and task_id in (t5, t6, t9)) then raise exception 'FAIL 7: reminder for a finished task'; end if;
  if desk.task_sweep() <> 0 then raise exception 'FAIL 7: reminded twice'; end if;
  perform pg_temp.act(ul); perform desk.task_update(tt, jsonb_build_object('due_date', today + 2)); perform pg_temp.su();
  if (select reminded_due_on from desk.task where id = tt) is not null then raise exception 'FAIL 7: a new due date did not start the reminder again'; end if;

  -- ------------------------------------------------------------ 8. linked to a request or a file (confidential files stay confidential)
  insert into desk.ticket (org_id, subject, description, kind, requester_name) values (o1, 'Hostel complaint', 'Details', 'request', 'Student A') returning id into tick;
  perform pg_temp.act(ua);
  tn := desk.task_create(o1, jsonb_build_object('title', 'Follow up the complaint', 'ticket_id', tick));
  fnorm := desk.eo_file_create(o1, '{"subject": "Ordinary file for tasks"}');
  perform desk.task_update(tn, jsonb_build_object('file_id', fnorm));
  j := desk.task_view(tn);
  if (j -> 'ticket' ->> 'id')::bigint <> tick or (j -> 'file' ->> 'id')::bigint <> fnorm then raise exception 'FAIL 8: links not shown %', j; end if;
  perform pg_temp.su();
  perform pg_temp.act(ua2);
  r := pg_temp.try(format('select desk.task_create(%L, jsonb_build_object(''title'', ''Cross'', ''ticket_id'', %s))', o2, tick));
  if r not like '%Request not found%' then raise exception 'FAIL 8: another organisation linked this request: %', r; end if;
  perform pg_temp.su();
  -- confidential file: ua made it and sent it to ub and ul; ug (desk admin) is not in the trail
  perform pg_temp.act(ua);
  fc := desk.eo_file_create(o1, '{"subject": "Disciplinary file", "confidential": true}');
  perform desk.eo_forward(fc, ub, null, 'comments');
  perform pg_temp.su();
  perform pg_temp.act(ub); perform desk.eo_forward(fc, ul, null, 'information'); perform pg_temp.su();
  perform pg_temp.act(ul);
  tl := desk.task_create(o1, jsonb_build_object('title', 'Reply on the disciplinary file', 'file_id', fc, 'assignees', jsonb_build_array(ub)));
  r := pg_temp.try(format('select desk.task_update(%s, jsonb_build_object(''assignees'', jsonb_build_array(%L)))', tl, ug));
  if r not like '%confidential file%' then raise exception 'FAIL 8: given to someone outside the trail: %', r; end if;
  r := pg_temp.try(format('select desk.task_create(%L, jsonb_build_object(''title'', ''Outside'', ''file_id'', %s, ''assignees'', jsonb_build_array(%L)))', o1, fc, uo));
  if r not like '%confidential file%' then raise exception 'FAIL 8: created for someone outside the trail: %', r; end if;
  perform pg_temp.su();
  foreach r in array array[ua::text, ub::text, ul::text, ug::text, uo::text] loop
    perform pg_temp.act(r::uuid);
    select count(*) into n from desk.task where id = tl;
    if n <> 1 then raise exception 'FAIL 8: % cannot see the task on the confidential file', r; end if;
    perform pg_temp.su();
  end loop;
  foreach r in array array[uv::text, ux::text, ua2::text, uo2::text] loop
    perform pg_temp.act(r::uuid);
    select count(*) into n from desk.task where id = tl;
    if n <> 0 then raise exception 'FAIL 8: % sees the task on the confidential file', r; end if;
    select count(*) into n from desk.task_assignee where task_id = tl;
    if n <> 0 then raise exception 'FAIL 8: % sees its assignees', r; end if;
    select count(*) into n from desk.task_list(o1, 'team') where id = tl;
    if n <> 0 then raise exception 'FAIL 8: % lists it', r; end if;
    if pg_temp.try(format('select desk.task_view(%s)', tl)) not like '%Task not found%' then raise exception 'FAIL 8: % opened it', r; end if;
    perform pg_temp.su();
  end loop;
  -- a desk admin outside the trail can open the file, so may link a task to it, but only for people in the trail
  perform pg_temp.act(ug);
  perform desk.task_create(o1, jsonb_build_object('title', 'Admin task on the file', 'file_id', fc, 'assignees', jsonb_build_array(ub)));
  r := pg_temp.try(format('select desk.task_create(%L, jsonb_build_object(''title'', ''Admin for self'', ''file_id'', %s, ''assignees'', jsonb_build_array(%L)))', o1, fc, ug));
  if r not like '%confidential file%' then raise exception 'FAIL 8: admin outside the trail gave themselves a task on the file: %', r; end if;
  perform pg_temp.su();

  -- ------------------------------------------------------------ 9. deleting
  perform pg_temp.act(ub);
  r := pg_temp.try(format('select desk.task_delete(%s)', t3));
  if r not like '%maker or a team lead%' then raise exception 'FAIL 9: assignee deleted a task: %', r; end if;
  perform pg_temp.su();
  perform pg_temp.act(ua); perform desk.task_delete(t1); perform pg_temp.su();
  if exists (select 1 from desk.task where id = t1) then raise exception 'FAIL 9: maker could not delete'; end if;
  perform pg_temp.act(ul); perform desk.task_delete(t3); perform pg_temp.su();
  if exists (select 1 from desk.task where id = t3) or exists (select 1 from desk.task_comment where task_id = t3) then raise exception 'FAIL 9: team lead could not delete'; end if;
  perform pg_temp.act(uv);
  if pg_temp.try(format('select desk.task_delete(%s)', t2)) not like '%cannot change tasks%' then raise exception 'FAIL 9: viewer deleted a task'; end if;
  perform pg_temp.su();

  -- ------------------------------------------------------------ 10. isolation
  perform pg_temp.act(ua2);
  select count(*) into n from desk.task where org_id = o1;
  if n <> 0 then raise exception 'FAIL 10: another organisation reads tasks'; end if;
  select count(*) into n from desk.task_list(o1, 'team');
  if n <> 0 then raise exception 'FAIL 10: another organisation lists tasks'; end if;
  foreach r in array array[format('select desk.task_view(%s)', t2), format('select desk.task_status(%s, ''done'')', t2), format('select desk.task_comment_add(%s, ''hi'')', t2),
                           format('select desk.task_item_add(%s, ''x'')', t2), format('select desk.task_delete(%s)', t2), format('select desk.task_update(%s, ''{"title": "x"}'')', t2)] loop
    if pg_temp.try(r) not like '%Task not found%' then raise exception 'FAIL 10: another organisation: % -> %', r, pg_temp.try(r); end if;
  end loop;
  perform pg_temp.su();
  perform pg_temp.act(ug);
  select count(*) into n from desk.task where org_id = o2;
  if n <> 0 then raise exception 'FAIL 10: a desk admin of one organisation reads the other''s tasks'; end if;
  perform pg_temp.su();

  raise notice 'test-0849 OK: roles, status, checklist, comments, repeats, views, done-on-time report, reminders, links to confidential files and requests, delete, isolation';
end $$;
rollback;
