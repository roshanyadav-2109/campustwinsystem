-- Self-test for 0848 (Desk e-office file movement). Builds two organisations of its own (no sample data needed) and checks:
-- file numbers (prefix, year, running number, per organisation), who may create, note, link, forward, return, decide, close, reopen, archive;
-- that only the holder acts; notings and links cannot be changed, the trail cannot be edited, files cannot be deleted;
-- confidential files (only the trail and desk admins, a desk admin outside the trail is logged, tasks and children follow);
-- the boxes (inbox, pending N days, sent, overdue, closed, archived), the dashboard and who may read it, the hourly overdue alert,
-- the link to a request, and that one organisation never sees or touches another's files. Rolled back.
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
  uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); ucm uuid := gen_random_uuid(); uo2 uuid := gen_random_uuid(); ua2 uuid := gen_random_uuid();
  pos bigint; f1 bigint; f2 bigint; fc bigint; f3 bigint; fx bigint; fd bigint; tk1 bigint; tk2 bigint; mv bigint;
  r text; n int; j jsonb; yr text := to_char(now() at time zone 'Asia/Kolkata', 'YYYY');
begin
  insert into auth.users (id, email, aud, role) values
    (uo, 'qa-eo-owner@example.com', 'authenticated', 'authenticated'), (ug, 'qa-eo-admin@example.com', 'authenticated', 'authenticated'),
    (ul, 'qa-eo-lead@example.com', 'authenticated', 'authenticated'), (ua, 'qa-eo-agent.one@example.com', 'authenticated', 'authenticated'),
    (ub, 'qa-eo-agent.two@example.com', 'authenticated', 'authenticated'), (uv, 'qa-eo-viewer@example.com', 'authenticated', 'authenticated'),
    (ux, 'qa-eo-outsider@example.com', 'authenticated', 'authenticated'), (ucm, 'qa-eo-committee@example.com', 'authenticated', 'authenticated'),
    (uo2, 'qa-eo-owner2@example.com', 'authenticated', 'authenticated'), (ua2, 'qa-eo-agent2@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample - QA 0848 One'), (o2, 'Sample - QA 0848 Two');
  insert into core.subscription (org_id, product_code, status) values (o1, 'desk', 'active'), (o2, 'desk', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, uo, 'owner', 'active'), (o2, uo2, 'owner', 'active');
  insert into desk.role_grant (org_id, user_id, role) values
    (o1, ug, 'desk_admin'), (o1, ul, 'team_lead'), (o1, ua, 'agent'), (o1, ub, 'agent'), (o1, uv, 'viewer'), (o1, ucm, 'committee_member'), (o2, ua2, 'agent');
  insert into desk.settings (org_id, display_name) values (o1, 'Sample - QA 0848 One'), (o2, 'Sample - QA 0848 Two');

  -- ------------------------------------------------------------ 1. settings and posts (desk admin only)
  perform pg_temp.act(ua);
  r := pg_temp.try(format('select desk.eo_setting_set(%L, ''reg'', 3)', o1));
  if r not like '%Only a desk admin%' then raise exception 'FAIL 1: agent changed the settings: %', r; end if;
  r := pg_temp.try(format('select desk.eo_position_set(%L, null, ''Registrar'', %L)', o1, ub));
  if r not like '%Only a desk admin%' then raise exception 'FAIL 1: agent made a post: %', r; end if;
  perform pg_temp.su(); perform pg_temp.act(ug);
  perform desk.eo_setting_set(o1, 'reg', 3);
  r := pg_temp.try(format('select desk.eo_setting_set(%L, ''bad prefix!'', 3)', o1));
  if r not like '%prefix%' then raise exception 'FAIL 1: bad prefix accepted: %', r; end if;
  r := pg_temp.try(format('select desk.eo_setting_set(%L, ''REG'', 0)', o1));
  if r not like '%between 1 and 365%' then raise exception 'FAIL 1: zero days accepted: %', r; end if;
  pos := desk.eo_position_set(o1, null, 'Registrar', ub);
  r := pg_temp.try(format('select desk.eo_position_set(%L, null, ''Registrar'', %L)', o1, ub));
  if r not like '%already exists%' then raise exception 'FAIL 1: duplicate post accepted: %', r; end if;
  r := pg_temp.try(format('select desk.eo_position_set(%L, null, ''Viewer post'', %L)', o1, uv));
  if r not like '%help desk team%' then raise exception 'FAIL 1: a viewer can hold a post: %', r; end if;
  perform pg_temp.su();
  if (select file_prefix from desk.eo_setting where org_id = o1) <> 'REG' then raise exception 'FAIL 1: prefix not upper-cased'; end if;

  -- ------------------------------------------------------------ 2. creating files and numbers
  perform pg_temp.act(ua);
  f1 := desk.eo_file_create(o1, jsonb_build_object('subject', 'Purchase of lab equipment', 'category', 'Purchase', 'priority', 'high', 'note', 'Please see the quotation.',
          'link_title', 'Quotation', 'link_url', 'https://example.com/quote.pdf'));
  f2 := desk.eo_file_create(o1, '{"subject": "Leave of Prof. Rao"}');
  perform pg_temp.su();
  if (select file_no from desk.eo_file where id = f1) <> 'REG/' || yr || '/0001' or (select file_no from desk.eo_file where id = f2) <> 'REG/' || yr || '/0002' then
    raise exception 'FAIL 2: file numbers %, %', (select file_no from desk.eo_file where id = f1), (select file_no from desk.eo_file where id = f2); end if;
  if (select count(*) from desk.eo_move where file_id = f1 and action = 'originate' and to_user = ua) <> 1 then raise exception 'FAIL 2: no first stay'; end if;
  if (select author_name from desk.eo_note where file_id = f1) <> 'Qa-Eo-Agent One' then raise exception 'FAIL 2: noting not signed with a name: %', (select author_name from desk.eo_note where file_id = f1); end if;
  -- a second organisation numbers on its own, with the default prefix
  perform pg_temp.act(ua2);
  fx := desk.eo_file_create(o2, '{"subject": "Other organisation file"}');
  perform pg_temp.su();
  if (select file_no from desk.eo_file where id = fx) <> 'FILE/' || yr || '/0001' then raise exception 'FAIL 2: second organisation numbering: %', (select file_no from desk.eo_file where id = fx); end if;
  -- who may create
  foreach r in array array[ux::text, uv::text, ucm::text] loop
    perform pg_temp.act(r::uuid);
    if pg_temp.try(format('select desk.eo_file_create(%L, ''{"subject": "Not allowed here"}'')', o1)) not like '%cannot create files%' then raise exception 'FAIL 2: % created a file', r; end if;
    perform pg_temp.su();
  end loop;
  perform pg_temp.act(ua);
  r := pg_temp.try(format('select desk.eo_file_create(%L, ''{"subject": "x"}'')', o1));
  if r not like '%3 to 250%' then raise exception 'FAIL 2: short subject accepted: %', r; end if;
  r := pg_temp.try(format('select desk.eo_file_create(%L, ''{"subject": "Bad priority file", "priority": "now"}'')', o1));
  if r not like '%Unknown priority%' then raise exception 'FAIL 2: bad priority accepted: %', r; end if;
  r := pg_temp.try(format('select desk.eo_file_create(%L, jsonb_build_object(''subject'', ''Wrong org request'', ''ticket_id'', 999999999))', o1));
  if r not like '%not found%' then raise exception 'FAIL 2: unknown request accepted: %', r; end if;
  -- direct writes are refused (everything goes through the functions)
  r := pg_temp.try(format('insert into desk.eo_file (org_id, file_no, subject) values (%L, ''X/1'', ''Sneaky file'')', o1));
  if r not like '%permission denied%' then raise exception 'FAIL 2: direct insert: %', r; end if;
  r := pg_temp.try(format('update desk.eo_file set subject = ''Changed'' where id = %s', f1));
  if r not like '%permission denied%' then raise exception 'FAIL 2: direct update: %', r; end if;

  -- ------------------------------------------------------------ 3. notings and links: only the holder, append-only
  perform desk.eo_note_add(f1, 'Second noting by the creator.');
  r := pg_temp.try(format('select desk.eo_link_add(%s, ''Bad'', ''javascript:alert(1)'')', f1));
  if r not like '%http://%' then raise exception 'FAIL 3: non-http link accepted: %', r; end if;
  perform desk.eo_link_add(f1, 'Second quote', 'https://example.com/q2');
  perform pg_temp.su();
  if (select count(*) from desk.eo_note where file_id = f1) <> 2 or (select count(*) from desk.eo_link where file_id = f1) <> 2 then raise exception 'FAIL 3: notings or links missing'; end if;
  r := pg_temp.try(format('update desk.eo_note set body = ''edited'' where file_id = %s', f1));
  if r not like '%cannot be changed%' then raise exception 'FAIL 3: a noting was edited: %', r; end if;
  r := pg_temp.try(format('delete from desk.eo_note where file_id = %s', f1));
  if r not like '%cannot be changed%' then raise exception 'FAIL 3: a noting was deleted: %', r; end if;
  r := pg_temp.try(format('delete from desk.eo_link where file_id = %s', f1));
  if r not like '%cannot be changed%' then raise exception 'FAIL 3: a link was deleted: %', r; end if;
  r := pg_temp.try(format('delete from desk.eo_file where id = %s', f1));
  if r not like '%cannot be deleted%' then raise exception 'FAIL 3: a file was deleted: %', r; end if;
  perform pg_temp.act(ub);
  r := pg_temp.try(format('select desk.eo_note_add(%s, ''I do not hold it'')', f1));
  if r not like '%File not found%' and r not like '%do not hold%' then raise exception 'FAIL 3: non-holder noted: %', r; end if;
  perform pg_temp.su();

  -- ------------------------------------------------------------ 4. forwarding: to a post, with an action; the holder changes
  perform pg_temp.act(uv);
  r := pg_temp.try(format('select desk.eo_forward(%s, %L, null, ''approval'')', f1, ub));
  if r not like '%cannot change files%' then raise exception 'FAIL 4: viewer forwarded: %', r; end if;
  perform pg_temp.su(); perform pg_temp.act(ua);
  r := pg_temp.try(format('select desk.eo_forward(%s, %L, null, ''approval'')', f1, ua));
  if r not like '%already hold%' then raise exception 'FAIL 4: sent to self: %', r; end if;
  r := pg_temp.try(format('select desk.eo_forward(%s, %L, null, ''approval'')', f1, uv));
  if r not like '%help desk team%' then raise exception 'FAIL 4: sent to a viewer: %', r; end if;
  r := pg_temp.try(format('select desk.eo_forward(%s, %L, null, ''approval'')', f1, ux));
  if r not like '%help desk team%' then raise exception 'FAIL 4: sent to an outsider: %', r; end if;
  r := pg_temp.try(format('select desk.eo_forward(%s, %L, %s, ''approval'')', f1, ub, pos));
  if r not like '%person or a post%' then raise exception 'FAIL 4: both person and post accepted: %', r; end if;
  r := pg_temp.try(format('select desk.eo_forward(%s, null, null, ''approval'')', f1));
  if r not like '%person or a post%' then raise exception 'FAIL 4: nobody accepted: %', r; end if;
  r := pg_temp.try(format('select desk.eo_forward(%s, %L, null, ''sign it'')', f1, ub));
  if r not like '%Choose what is needed%' then raise exception 'FAIL 4: bad action accepted: %', r; end if;
  mv := desk.eo_forward(f1, null, pos, 'approval', 'For your approval please', 'Forwarding with my recommendation.');
  perform pg_temp.su();
  if (select with_user from desk.eo_file where id = f1) <> ub or (select with_position from desk.eo_file where id = f1) <> 'Registrar' then raise exception 'FAIL 4: holder not changed'; end if;
  if (select count(*) from desk.eo_move where file_id = f1 and done_at is not null) <> 1 or (select count(*) from desk.eo_move where file_id = f1) <> 2 then raise exception 'FAIL 4: trail rows'; end if;
  if (select count(*) from desk.eo_note where file_id = f1) <> 3 then raise exception 'FAIL 4: the noting sent with the file is missing'; end if;
  if not exists (select 1 from desk.notification where user_id = ub and kind = 'file_received' and file_id = f1) then raise exception 'FAIL 4: no notification to the new holder'; end if;
  -- the sender no longer holds it
  perform pg_temp.act(ua);
  r := pg_temp.try(format('select desk.eo_note_add(%s, ''still mine?'')', f1));
  if r not like '%do not hold%' then raise exception 'FAIL 4: the sender still acts: %', r; end if;
  r := pg_temp.try(format('select desk.eo_close(%s, ''approved'', ''closing it'')', f1));
  if r not like '%do not hold%' then raise exception 'FAIL 4: the sender closed it: %', r; end if;
  perform pg_temp.su();
  -- the trail itself cannot be edited
  r := pg_temp.try(format('update desk.eo_move set sent_at = now() - interval ''5 days'' where file_id = %s and seq = 2', f1));
  if r not like '%cannot be edited%' then raise exception 'FAIL 4: trail edited: %', r; end if;
  r := pg_temp.try(format('delete from desk.eo_move where file_id = %s', f1));
  if r not like '%cannot be edited%' then raise exception 'FAIL 4: trail deleted: %', r; end if;

  -- ------------------------------------------------------------ 5. decisions and return
  perform pg_temp.act(ub);
  r := pg_temp.try(format('select desk.eo_decide(%s, ''rejected'')', f1));
  if r not like '%Say why%' then raise exception 'FAIL 5: reject without reason: %', r; end if;
  r := pg_temp.try(format('select desk.eo_decide(%s, ''maybe'', ''x'')', f1));
  if r not like '%approved or rejected%' then raise exception 'FAIL 5: odd decision: %', r; end if;
  perform desk.eo_decide(f1, 'approved', 'Approved up to 2 lakh.');
  r := pg_temp.try(format('select desk.eo_decide(%s, ''rejected'', ''changed my mind'')', f1));
  if r not like '%already recorded%' then raise exception 'FAIL 5: decision replaced: %', r; end if;
  r := pg_temp.try(format('select desk.eo_return(%s, ''x'')', f1));
  if r not like '%why%' then raise exception 'FAIL 5: return without reason: %', r; end if;
  perform desk.eo_return(f1, 'Please attach the budget head.');
  perform pg_temp.su();
  if (select with_user from desk.eo_file where id = f1) <> ua then raise exception 'FAIL 5: not back with the sender'; end if;
  if (select action from desk.eo_move where file_id = f1 and seq = 3) <> 'return' then raise exception 'FAIL 5: return not on the trail'; end if;
  if (select decision from desk.eo_move where file_id = f1 and seq = 2) <> 'approved' then raise exception 'FAIL 5: the earlier decision was lost'; end if;
  if not exists (select 1 from desk.eo_note where file_id = f1 and kind = 'decision' and body like 'Approved%') then raise exception 'FAIL 5: decision not noted'; end if;
  if not exists (select 1 from desk.notification where user_id = ua and kind = 'file_returned' and file_id = f1) then raise exception 'FAIL 5: no return notice'; end if;
  -- a file that started with you cannot be returned
  perform pg_temp.act(ua);
  r := pg_temp.try(format('select desk.eo_return(%s, ''nobody above me'')', f2));
  if r not like '%no one to return%' then raise exception 'FAIL 5: returned to nobody: %', r; end if;
  perform pg_temp.su();

  -- ------------------------------------------------------------ 6. confidential files
  perform pg_temp.act(ua);
  fc := desk.eo_file_create(o1, '{"subject": "Disciplinary matter, Mr Z", "confidential": true, "note": "Private details of the matter."}');
  perform desk.eo_forward(fc, ub, null, 'comments');
  perform pg_temp.su();
  foreach r in array array[ua::text, ub::text, ug::text, uo::text] loop
    perform pg_temp.act(r::uuid);
    select count(*) into n from desk.eo_file where id = fc;
    if n <> 1 then raise exception 'FAIL 6: % cannot see the confidential file', r; end if;
    perform pg_temp.su();
  end loop;
  foreach r in array array[ul::text, uv::text, ux::text, ucm::text, ua2::text, uo2::text] loop
    perform pg_temp.act(r::uuid);
    select count(*) into n from desk.eo_file where id = fc;
    if n <> 0 then raise exception 'FAIL 6: % sees the confidential file', r; end if;
    select count(*) into n from desk.eo_note where file_id = fc;
    if n <> 0 then raise exception 'FAIL 6: % reads its notings', r; end if;
    select count(*) into n from desk.eo_move where file_id = fc;
    if n <> 0 then raise exception 'FAIL 6: % reads its trail', r; end if;
    select count(*) into n from desk.eo_list(o1, 'open') where id = fc;
    if n <> 0 then raise exception 'FAIL 6: % lists it', r; end if;
    if pg_temp.try(format('select desk.eo_file_view(%s)', fc)) not like '%File not found%' then raise exception 'FAIL 6: % opened it', r; end if;
    perform pg_temp.su();
  end loop;
  -- a desk admin outside the trail may open it, and that is logged; a person in the trail opening it is not
  perform pg_temp.act(ug);
  j := desk.eo_file_view(fc);
  perform pg_temp.su();
  if jsonb_array_length(j -> 'notes') <> 1 then raise exception 'FAIL 6: admin does not read the noting'; end if;
  if not exists (select 1 from desk.access_event where org_id = o1 and entity = 'eo_file' and entity_id = fc::text and actor_id = ug) then raise exception 'FAIL 6: admin read not logged'; end if;
  perform pg_temp.act(ub); j := desk.eo_file_view(fc); perform pg_temp.su();
  if exists (select 1 from desk.access_event where org_id = o1 and entity = 'eo_file' and actor_id = ub) then raise exception 'FAIL 6: a trail member was logged'; end if;
  -- the normal file stays open to every reader, viewers included
  perform pg_temp.act(uv);
  select count(*) into n from desk.eo_file where id = f1;
  if n <> 1 then raise exception 'FAIL 6: viewer cannot read a normal file'; end if;
  perform pg_temp.su();
  -- sending a confidential file to the team lead puts them in the trail
  perform pg_temp.act(ub); perform desk.eo_forward(fc, ul, null, 'information'); perform pg_temp.su();
  perform pg_temp.act(ul);
  select count(*) into n from desk.eo_file where id = fc;
  if n <> 1 then raise exception 'FAIL 6: a person it was sent to cannot read it'; end if;
  perform pg_temp.su();
  perform pg_temp.act(ub);   -- ub sent it on and stays in the trail
  select count(*) into n from desk.eo_file where id = fc;
  if n <> 1 then raise exception 'FAIL 6: the sender lost sight of the file'; end if;
  perform pg_temp.su();

  -- ------------------------------------------------------------ 7. boxes: inbox, sent, pending N days, overdue
  perform pg_temp.act(ua);
  select count(*) into n from desk.eo_list(o1, 'inbox') where id in (f1, f2);
  if n <> 2 then raise exception 'FAIL 7: inbox has % of 2', n; end if;
  select count(*) into n from desk.eo_list(o1, 'sent') where id = fc;
  if n <> 1 then raise exception 'FAIL 7: sent box'; end if;
  select count(*) into n from desk.eo_list(o1, 'pending', 3) where id in (f1, f2);
  if n <> 0 then raise exception 'FAIL 7: fresh files are pending 3 days'; end if;
  select count(*) into n from desk.eo_list(o1, 'inbox', null, 'rao') where id = f2;
  if n <> 1 then raise exception 'FAIL 7: search by subject'; end if;
  select count(*) into n from desk.eo_list(o1, 'inbox', null, 'REG/' || yr || '/0001') where id = f1;
  if n <> 1 then raise exception 'FAIL 7: search by number'; end if;
  perform pg_temp.su();
  update desk.eo_file set since = now() - interval '5 days' where id = f2;      -- limit is 3 days
  perform pg_temp.act(ua);
  select count(*) into n from desk.eo_list(o1, 'pending', 3) where id = f2;
  if n <> 1 then raise exception 'FAIL 7: pending 3 days'; end if;
  select count(*) into n from desk.eo_list(o1, 'overdue') where id = f2 and overdue;
  if n <> 1 then raise exception 'FAIL 7: overdue box'; end if;
  perform pg_temp.su();
  perform pg_temp.act(ua2);
  select count(*) into n from desk.eo_list(o1, 'open');
  if n <> 0 then raise exception 'FAIL 7: another organisation lists these files'; end if;
  select count(*) into n from desk.eo_list(o2, 'open');
  if n <> 1 then raise exception 'FAIL 7: own organisation list'; end if;
  perform pg_temp.su();

  -- ------------------------------------------------------------ 8. the hourly overdue alert
  n := desk.eo_sweep();
  if n < 1 then raise exception 'FAIL 8: nothing alerted'; end if;
  if not exists (select 1 from desk.notification where user_id = ua and kind = 'file_overdue' and file_id = f2) then raise exception 'FAIL 8: holder not told'; end if;
  if not exists (select 1 from desk.notification where user_id = ul and kind = 'file_overdue' and file_id = f2) then raise exception 'FAIL 8: team lead not told'; end if;
  if desk.eo_sweep() <> 0 then raise exception 'FAIL 8: the same file alerted twice'; end if;

  -- ------------------------------------------------------------ 9. dashboard and who reads it
  perform pg_temp.act(ua);
  if pg_temp.try(format('select desk.eo_report(%L)', o1)) not like '%Only team leads%' then raise exception 'FAIL 9: an agent read the dashboard'; end if;
  perform pg_temp.su(); perform pg_temp.act(ul);
  j := desk.eo_report(o1);
  perform pg_temp.su();
  if (j ->> 'open')::int <> 3 or (j ->> 'overdue')::int <> 1 or (j ->> 'sla_days')::int <> 3 then raise exception 'FAIL 9: counts %', j; end if;
  if jsonb_array_length(j -> 'by_person') < 2 then raise exception 'FAIL 9: pending by person %', j; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'by_desk') d where d ->> 'desk' = 'Registrar') then raise exception 'FAIL 9: desk-wise time %', j; end if;
  if j::text like '%Purchase of lab%' or j::text like '%Disciplinary%' then raise exception 'FAIL 9: the dashboard shows a subject'; end if;
  perform pg_temp.act(uv); j := desk.eo_report(o1); perform pg_temp.su();
  perform pg_temp.act(uo2);
  if pg_temp.try(format('select desk.eo_report(%L)', o1)) not like '%Only team leads%' then raise exception 'FAIL 9: another organisation read the dashboard'; end if;
  perform pg_temp.su();

  -- ------------------------------------------------------------ 10. close, archive, reopen
  perform pg_temp.act(ua);
  r := pg_temp.try(format('select desk.eo_close(%s, ''approved'', '''')', f1));
  if r not like '%closing remarks%' then raise exception 'FAIL 10: closed without remarks: %', r; end if;
  r := pg_temp.try(format('select desk.eo_close(%s, ''maybe'', ''because'')', f1));
  if r not like '%Close with%' then raise exception 'FAIL 10: odd closing decision: %', r; end if;
  perform desk.eo_close(f1, 'approved', 'Purchase sanctioned.');
  r := pg_temp.try(format('select desk.eo_note_add(%s, ''after closing'')', f1));
  if r not like '%closed%' then raise exception 'FAIL 10: noted on a closed file: %', r; end if;
  select count(*) into n from desk.eo_list(o1, 'closed') where id = f1 and decision = 'approved';
  if n <> 1 then raise exception 'FAIL 10: closed box'; end if;
  r := pg_temp.try(format('select desk.eo_reopen(%s, ''closed by mistake'')', f1));
  if r not like '%Only a desk admin%' then raise exception 'FAIL 10: agent reopened: %', r; end if;
  perform desk.eo_archive(f1);
  select count(*) into n from desk.eo_list(o1, 'archived') where id = f1;
  if n <> 1 then raise exception 'FAIL 10: archived box'; end if;
  perform pg_temp.su(); perform pg_temp.act(ub);
  r := pg_temp.try(format('select desk.eo_archive(%s)', f1));
  if r not like '%Only a desk admin, or the person%' then raise exception 'FAIL 10: a trail member who did not close or make it archived: %', r; end if;
  perform pg_temp.su();
  perform pg_temp.act(ug);
  perform desk.eo_reopen(f1, 'closed by mistake');
  perform pg_temp.su();
  if (select status from desk.eo_file where id = f1) <> 'open' or (select with_user from desk.eo_file where id = f1) <> ua or (select archived_at from desk.eo_file where id = f1) is not null then
    raise exception 'FAIL 10: reopen'; end if;
  if (select count(*) from desk.eo_move where file_id = f1) <> 4 then raise exception 'FAIL 10: reopen is not on the trail'; end if;

  -- ------------------------------------------------------------ 11. a request linked to a file
  insert into desk.ticket (org_id, subject, description, kind, requester_name) values (o1, 'Lab equipment request', 'Details', 'request', 'Dr Rao') returning id into n;
  perform pg_temp.act(ua);
  f3 := desk.eo_file_create(o1, jsonb_build_object('subject', 'File on the equipment request', 'ticket_id', n));
  j := desk.eo_file_view(f3);
  if (j -> 'ticket' ->> 'id')::bigint <> n then raise exception 'FAIL 11: request not linked %', j; end if;
  perform pg_temp.su();
  perform pg_temp.act(ua2);
  r := pg_temp.try(format('select desk.eo_file_create(%L, jsonb_build_object(''subject'', ''Cross organisation'', ''ticket_id'', %s))', o2, n));
  if r not like '%not found%' then raise exception 'FAIL 11: another organisation linked this request: %', r; end if;
  perform pg_temp.su();

  -- ------------------------------------------------------------ 11b. a post changes hands: its open files move to the new holder
  perform pg_temp.act(ug);
  n := desk.eo_position_set(o1, null, 'Dean QA', ub);
  perform pg_temp.su();
  perform pg_temp.act(ua);
  fd := desk.eo_file_create(o1, jsonb_build_object('subject', 'File for the dean post'));
  perform desk.eo_forward(fd, null, n, 'approval', 'Please approve');
  perform pg_temp.su();
  if (select with_user from desk.eo_file where id = fd) <> ub then raise exception 'FAIL 11b: file did not reach the post holder'; end if;
  perform pg_temp.act(ug);
  perform desk.eo_position_set(o1, n, 'Dean QA', ul);
  perform pg_temp.su();
  if (select with_user from desk.eo_file where id = fd) <> ul then raise exception 'FAIL 11b: file did not move to the new holder'; end if;
  if (select count(*) from desk.eo_move where file_id = fd) <> 3 then raise exception 'FAIL 11b: the handover is not on the trail'; end if;
  if (select action from desk.eo_move where file_id = fd order by seq desc limit 1) <> 'approval' then raise exception 'FAIL 11b: the action asked was not kept'; end if;

  -- ------------------------------------------------------------ 12. isolation
  perform pg_temp.act(ua2);
  if pg_temp.try(format('select desk.eo_file_view(%s)', f1)) not like '%File not found%' then raise exception 'FAIL 12: another organisation opened a file'; end if;
  if pg_temp.try(format('select desk.eo_forward(%s, %L, null, ''comments'')', f1, ua2)) not like '%File not found%' then raise exception 'FAIL 12: another organisation forwarded a file'; end if;
  if pg_temp.try(format('select desk.eo_setting_set(%L, ''HACK'', 1)', o1)) not like '%Only a desk admin%' then raise exception 'FAIL 12: another organisation changed settings'; end if;
  select count(*) into n from desk.eo_position where org_id = o1;
  if n <> 0 then raise exception 'FAIL 12: another organisation reads posts'; end if;
  perform pg_temp.su();
  perform pg_temp.act(ug);
  select count(*) into n from desk.eo_file where org_id = o2;
  if n <> 0 then raise exception 'FAIL 12: a desk admin of one organisation reads the other''s files'; end if;
  perform pg_temp.su();

  raise notice 'test-0848 OK: numbering, roles, holder-only actions, append-only notings and trail, confidential files, boxes, alerts, dashboard, close/reopen/archive, isolation';
end $$;
rollback;
