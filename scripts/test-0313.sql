-- Self-test for 0313 (HR chat). Run via scripts/dry-run.py (rolls back).
create or replace function pg_temp.as_(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'oauth')))::text, true)
$$;
do $$
declare
  uw uuid; uh uuid; um uuid; ue uuid; uf uuid; uo uuid; o uuid; o2 uuid; em bigint; ee bigint; ef bigint; eh bigint; eo bigint; lt bigint; lr bigint;
  dm bigint; dk bigint; an bigint; gr bigint; m1 bigint; m2 bigint; m3 bigint; j jsonb; n int; rv uuid; sysc bigint; cardid bigint; fk text;
begin
  select id into uw from auth.users order by created_at limit 1;
  select id into uh from auth.users where id <> uw order by created_at limit 1;
  select id into um from auth.users where id not in (uw, uh) order by created_at limit 1;
  select id into ue from auth.users where id not in (uw, uh, um) order by created_at limit 1;
  select id into uf from auth.users where id not in (uw, uh, um, ue) order by created_at limit 1;
  select id into uo from auth.users where id not in (uw, uh, um, ue, uf) order by created_at limit 1;
  if uo is null then raise exception 'SETUP: need six logins'; end if;
  insert into core.organisation (name, kind) values ('Sample - HR chat', 'business') returning id into o;
  insert into core.organisation (name, kind) values ('Sample - HR chat other', 'business') returning id into o2;
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active'), (o2, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o, uw, 'owner');
  insert into hr.settings (org_id, brand_name, default_state) values (o, 'Chat', 'Karnataka'), (o2, 'Chat2', 'Karnataka');
  insert into hr.role_grant (org_id, user_id, role) values (o, uh, 'hr_head');
  insert into hr.employee (org_id, code, full_name, user_id, date_of_joining) values (o, 'H1', 'Hema HR', uh, '2020-01-01') returning id into eh;
  insert into hr.employee (org_id, code, full_name, user_id, date_of_joining) values (o, 'M1', 'Manu Manager', um, '2020-01-01') returning id into em;
  insert into hr.employee (org_id, code, full_name, user_id, manager_id, date_of_joining) values (o, 'E1', 'Esha Employee', ue, em, '2020-01-01') returning id into ee;
  insert into hr.employee (org_id, code, full_name, user_id, manager_id, date_of_joining) values (o, 'F1', 'Farid Friend', uf, em, '2020-01-01') returning id into ef;
  insert into hr.employee (org_id, code, full_name, user_id, date_of_joining) values (o2, 'O1', 'Other Org', uo, '2020-01-01') returning id into eo;
  insert into hr.leave_type (org_id, code, name, annual_quota, is_paid, allow_negative) values (o, 'CL', 'Casual', 12, true, true) returning id into lt;

  -- A. direct chat, membership, isolation
  perform pg_temp.as_(ue);
  j := hr.chat_inbox(o);
  if jsonb_array_length(j -> 'items') <> 2 then raise exception 'FAIL A1: announcements and notices expected, got %', j; end if;
  dm := hr.chat_start_direct(o, um);
  if hr.chat_start_direct(o, um) <> dm then raise exception 'FAIL A2: same chat twice'; end if;
  m1 := hr.chat_send(o, dm, 'Hello manager', null, array[um]);
  perform pg_temp.as_(um);
  j := hr.chat_inbox(o);
  if (select (x ->> 'unread')::int from jsonb_array_elements(j -> 'items') x where (x ->> 'kind') = 'direct') <> 1 then raise exception 'FAIL A3: unread %', j; end if;
  if (hr.chat_unread(o) ->> 'unread')::int <> 1 or (hr.my_bell(o) ->> 'chat')::int <> 1 then raise exception 'FAIL A3b: bell/sidebar count'; end if;
  j := hr.chat_open(o, dm);
  if jsonb_array_length(j -> 'messages') <> 1 or (hr.chat_unread(o) ->> 'unread')::int <> 0 then raise exception 'FAIL A4: open should read'; end if;
  if not exists (select 1 from hr.notification where user_id = um and kind = 'chat_mention') then raise exception 'FAIL A5: mention'; end if;
  foreach rv in array array[uf, uo, uh, uw] loop
    perform pg_temp.as_(rv);
    begin perform hr.chat_open(o, dm); raise exception 'FAIL A6: % read a private chat', rv; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
    begin perform hr.chat_send(o, dm, 'sneak'); raise exception 'FAIL A7: % wrote in a private chat', rv; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
    begin perform hr.chat_export(o, dm); raise exception 'FAIL A8: % exported a private chat', rv; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  end loop;
  -- row security directly (HR head, owner, other employee see nothing)
  foreach rv in array array[uh, uw, uf] loop
    perform pg_temp.as_(rv); set local role authenticated;
    if (select count(*) from hr.chat_message where conv_id = dm) <> 0 or (select count(*) from hr.chat_conv where id = dm) <> 0 or (select count(*) from hr.chat_member where conv_id = dm) <> 0 then raise exception 'FAIL A9: RLS leak to %', rv; end if;
    reset role;
  end loop;
  perform pg_temp.as_(ue); set local role authenticated;
  if (select count(*) from hr.chat_message where conv_id = dm) <> 1 then raise exception 'FAIL A10: member cannot read'; end if;
  reset role;
  perform pg_temp.as_(uo);
  begin perform hr.chat_inbox(o); raise exception 'FAIL A11: other org opens chat'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.chat_start_direct(o, ue); raise exception 'FAIL A12'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- B. announcements
  perform pg_temp.as_(uh); j := hr.chat_inbox(o);
  an := (select (x ->> 'id')::bigint from jsonb_array_elements(j -> 'items') x where (x ->> 'kind') = 'announce');
  perform hr.chat_send(o, an, 'Holiday on Friday');
  perform pg_temp.as_(ue); j := hr.chat_inbox(o);
  if (select (x ->> 'unread')::int from jsonb_array_elements(j -> 'items') x where (x ->> 'kind') = 'announce') <> 1 then raise exception 'FAIL B1: announcement unread'; end if;
  begin perform hr.chat_send(o, an, 'I post too'); raise exception 'FAIL B2: employee posted'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform pg_temp.as_(uw); j := hr.chat_open(o, an);
  if jsonb_array_length(j -> 'messages') <> 1 then raise exception 'FAIL B3: owner reads announcements'; end if;

  -- C. Ask HR desk
  perform pg_temp.as_(ue); dk := hr.chat_desk_open(o); perform hr.chat_send(o, dk, 'Need a letter');
  foreach rv in array array[um, uf, uw] loop
    perform pg_temp.as_(rv);
    begin perform hr.chat_open(o, dk); raise exception 'FAIL C1: % read the desk thread', rv; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  end loop;
  perform pg_temp.as_(uh);
  if jsonb_array_length(hr.chat_desk_inbox(o)) <> 1 or (hr.chat_unread(o) ->> 'desk')::int <> 1 then raise exception 'FAIL C2: desk inbox'; end if;
  perform hr.chat_open(o, dk); perform hr.chat_send(o, dk, 'Sure');
  if (select assigned_to from hr.chat_conv where id = dk) <> uh then raise exception 'FAIL C3: assigned'; end if;
  perform hr.chat_desk_set(o, dk, 'close');
  if (select status from hr.chat_conv where id = dk) <> 'closed' then raise exception 'FAIL C4'; end if;
  perform pg_temp.as_(um);
  begin perform hr.chat_desk_set(o, dk, 'reopen'); raise exception 'FAIL C5: non-HR reopened'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform pg_temp.as_(ue); perform hr.chat_send(o, dk, 'Thanks, one more thing');
  if (select status from hr.chat_conv where id = dk) <> 'open' then raise exception 'FAIL C6: reopen on message'; end if;

  -- D. edit and delete window, files
  perform pg_temp.as_(ue);
  m2 := hr.chat_send(o, dm, 'typo');
  perform hr.chat_edit(m2, 'fixed');
  j := hr.chat_poll(o, dm, 0);
  if not exists (select 1 from jsonb_array_elements(j -> 'messages') x where (x ->> 'body') = 'fixed' and (x ->> 'edited')::boolean) then raise exception 'FAIL D1: edited'; end if;
  perform pg_temp.as_(um);
  begin perform hr.chat_edit(m2, 'mine now'); raise exception 'FAIL D2: edited someone else'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.chat_delete(m2); raise exception 'FAIL D2b'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform pg_temp.as_(ue);
  fk := 'hr/' || o || '/chat/' || dm || '/' || gen_random_uuid() || '.pdf';
  m3 := hr.chat_send(o, dm, '', null, '{}', jsonb_build_object('key', fk, 'name', 'a.pdf', 'type', 'application/pdf', 'size', 1000));
  begin perform hr.chat_send(o, dm, '', null, '{}', jsonb_build_object('key', 'hr/' || o || '/other/x.pdf', 'name', 'a.pdf', 'type', 'application/pdf', 'size', 1000)); raise exception 'FAIL D3: bad key'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.chat_send(o, dm, '', null, '{}', jsonb_build_object('key', fk, 'name', 'a.exe', 'type', 'application/x-msdownload', 'size', 1000)); raise exception 'FAIL D4: bad type'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  update hr.chat_message set created_at = now() - interval '20 minutes' where id = m2;
  begin perform hr.chat_edit(m2, 'late'); raise exception 'FAIL D5: edit after window'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.chat_delete(m2); raise exception 'FAIL D6: delete after window'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  if hr.chat_delete(m3) <> fk then raise exception 'FAIL D7: file key returned'; end if;
  if not exists (select 1 from hr.storage_purge where storage_key = fk and kind = 'delete') then raise exception 'FAIL D8: file not queued'; end if;
  j := hr.chat_poll(o, dm, 0);
  if not exists (select 1 from jsonb_array_elements(j -> 'messages') x where (x ->> 'id')::bigint = m3 and (x ->> 'deleted')::boolean and (x ->> 'body') is null) then raise exception 'FAIL D9: deleted shown'; end if;

  -- E. approval cards: only the decider sees buttons, decisions go through the web functions
  perform pg_temp.as_(ue);
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o, ee, lt, current_date + 30, current_date + 31, 'Family') returning id into lr;
  select id into sysc from hr.chat_conv where org_id = o and key = 'sys:' || um::text;
  if sysc is null then raise exception 'FAIL E1: no notices channel for the manager'; end if;
  perform pg_temp.as_(um); j := hr.chat_open(o, sysc);
  select (x ->> 'id')::bigint into cardid from jsonb_array_elements(j -> 'messages') x where (x ->> 'kind') = 'card';
  if cardid is null or not ((select x -> 'card' ->> 'can_act' from jsonb_array_elements(j -> 'messages') x where (x ->> 'kind') = 'card')::boolean) then raise exception 'FAIL E2: card or buttons missing %', j; end if;
  perform pg_temp.as_(uf);
  begin perform hr.decide_leave(lr, true, null); raise exception 'FAIL E3: stranger decided'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  if exists (select 1 from hr.chat_message x join hr.chat_conv c on c.id = x.conv_id where x.kind = 'card' and c.key = 'sys:' || ue::text) then raise exception 'FAIL E4: requester got a card'; end if;
  perform pg_temp.as_(um); perform hr.decide_leave(lr, true, 'ok');
  j := hr.chat_poll(o, sysc, (hr.chat_open(o, sysc) ->> 'rev')::bigint, array[cardid]);
  if (j -> 'cards' -> cardid::text ->> 'status') <> 'approved' or (j -> 'cards' -> cardid::text ->> 'can_act')::boolean then raise exception 'FAIL E5: card not updated %', j; end if;
  perform pg_temp.as_(ue); j := hr.chat_open(o, (select id from hr.chat_conv where org_id = o and key = 'sys:' || ue::text));
  if not exists (select 1 from jsonb_array_elements(j -> 'messages') x where (x ->> 'kind') = 'notice') then raise exception 'FAIL E6: decision notice'; end if;

  -- F. block, report, export
  perform pg_temp.as_(um); perform hr.chat_block(o, ue, true);
  perform pg_temp.as_(ue);
  begin perform hr.chat_send(o, dm, 'still there?'); raise exception 'FAIL F1: blocked sender'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform pg_temp.as_(um); perform hr.chat_block(o, ue, false);
  perform pg_temp.as_(ue); perform hr.chat_send(o, dm, 'back');
  perform pg_temp.as_(um); perform hr.chat_report(o, m1, 'rude');
  perform pg_temp.as_(uh); j := hr.chat_reports(o);
  if jsonb_array_length(j) <> 1 or (j -> 0 ->> 'text') <> 'Hello manager' then raise exception 'FAIL F2: report'; end if;
  begin perform hr.chat_open(o, dm); raise exception 'FAIL F3'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform pg_temp.as_(um);
  if jsonb_array_length(hr.chat_export(o, dm) -> 'rows') < 3 then raise exception 'FAIL F4: export'; end if;

  -- G. groups, DM scope, team groups
  perform pg_temp.as_(ue);
  begin perform hr.chat_group_create(o, 'Mine', array[uf]); raise exception 'FAIL G1: employee made group'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform pg_temp.as_(uh); gr := hr.chat_group_create(o, 'Annual day', array[ue, um]);
  perform pg_temp.as_(ue); perform hr.chat_send(o, gr, 'in');
  perform pg_temp.as_(uf);
  begin perform hr.chat_open(o, gr); raise exception 'FAIL G2: non-member read group'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform pg_temp.as_(uh); perform hr.chat_setting_save(o, 'limited', true, true, 1);
  perform pg_temp.as_(ue);
  begin perform hr.chat_start_direct(o, uf); raise exception 'FAIL G3: limited scope'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform hr.chat_start_direct(o, uh);
  perform pg_temp.as_(uh); n := hr.chat_sync_teams(o);
  if n < 1 then raise exception 'FAIL G4: team groups'; end if;
  perform pg_temp.as_(ue); j := hr.chat_inbox(o);
  if not exists (select 1 from jsonb_array_elements(j -> 'items') x where (x ->> 'kind') = 'team') then raise exception 'FAIL G5: team group missing'; end if;
  begin perform hr.chat_setting_save(o, 'anyone', false, true, null); raise exception 'FAIL G6'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- H. retention
  update hr.chat_message set created_at = now() - interval '3 months' where conv_id = dm;
  perform pg_temp.as_(uh); n := hr.chat_purge_now(o);
  if n < 3 or exists (select 1 from hr.chat_message where conv_id = dm) then raise exception 'FAIL H1: purge %', n; end if;
  if exists (select 1 from hr.chat_message where conv_id = an) is not true then raise exception 'FAIL H2: recent kept'; end if;
  raise notice 'test-0313 OK';
end $$;
