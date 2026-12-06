-- Self-test for 0835 (live signals). A notification signals its recipient's login; a TALK reply signals the thread and its
-- followers; a thread change signals its space; an HRMS chat message, a read receipt, a conversation change and a member
-- leaving signal the conversation's members (the leaver too); a receipt that did not move signals nothing; in a conversation of
-- more than 10 a receipt reaches only the reader.
-- live_take hands them out once, oldest first, and only the service role may call it. Rolled back.
begin;
do $$
declare v_staff bigint; v_school bigint; v_uid uuid; v_nid bigint; t record; v_conv bigint; v_org uuid; v_members uuid[]; j jsonb; e jsonb;
begin
  if has_function_privilege('authenticated', 'public.live_take(int)', 'execute') or has_function_privilege('anon', 'public.live_take(int)', 'execute')
     or not has_function_privilege('service_role', 'public.live_take(int)', 'execute')
     or has_table_privilege('authenticated', 'app.live_event', 'select') then
    raise exception 'FAIL live signals reachable by the wrong roles'; end if;
  if not exists (select 1 from cron.job where jobname = 'live-purge') then raise exception 'FAIL live-purge not scheduled'; end if;
  perform public.live_take(5000);   -- start from an empty list

  -- a notification for a member of staff
  select m.staff_id, m.school_id, m.user_id into v_staff, v_school, v_uid from public.person_membership m where m.staff_id is not null order by m.id limit 1;
  insert into comms.notification (school_id, staff_id, event_key, title, body, dedupe_key) values (v_school, v_staff, 'test', 'test-0835', 'test-0835', 'test-0835-' || gen_random_uuid()) returning id into v_nid;
  update comms.notification set read_at = now() where id = v_nid;
  j := public.live_take(100);
  if jsonb_array_length(j) <> 2 or j->0->>'t' <> 'notif' or j->0->'u' <> jsonb_build_array(v_uid) or j->1->>'t' <> 'notif' then
    raise exception 'FAIL notification signals: %', j; end if;
  if jsonb_array_length(public.live_take(100)) <> 0 then raise exception 'FAIL signals handed out twice'; end if;

  -- a TALK reply on a followed thread
  select th.id, th.space_id, th.author_school, w.uid into t from talk.talk_thread th join talk.talk_watch w on w.thread_id = th.id order by th.id limit 1;
  if t.id is null then raise notice 'test-0835 SKIP TALK: no followed thread on this copy';
  else
    insert into talk.talk_reply (space_id, thread_id, author_uid, author_school, body) values (t.space_id, t.id, t.uid, t.author_school, 'test-0835');
    j := public.live_take(100);
    if not j @> jsonb_build_array(jsonb_build_object('t', 'talk:' || t.id, 'u', null))
       or not exists (select 1 from jsonb_array_elements(j) x where x->>'t' = 'talk' and x->'u' @> jsonb_build_array(t.uid)) then
      raise exception 'FAIL TALK reply signals: %', j; end if;
    update talk.talk_thread set pinned = not coalesce(pinned, false) where id = t.id;
    j := public.live_take(100);
    if not j @> jsonb_build_array(jsonb_build_object('t', 'talk:space:' || t.space_id, 'u', null), jsonb_build_object('t', 'talk:' || t.id, 'u', null)) then
      raise exception 'FAIL TALK thread signals: %', j; end if;
  end if;

  -- an HRMS chat message and a read receipt
  select c.conv_id, c.org_id, array_agg(c.user_id order by c.user_id) into v_conv, v_org, v_members
    from hr.chat_member c where c.conv_id = (select conv_id from hr.chat_member m where hr.writable(m.org_id) order by conv_id limit 1)
   group by c.conv_id, c.org_id;
  if v_conv is null then raise notice 'test-0835 SKIP chat: no conversation on this copy';
  else
    insert into hr.chat_message (org_id, conv_id, sender_id, kind, body) values (v_org, v_conv, v_members[1], 'text', 'test-0835');
    j := public.live_take(100);
    e := (select x from jsonb_array_elements(j) x where x->>'t' = 'chat:' || v_conv);
    if e is null or (select array_agg(u::uuid order by u::uuid) from jsonb_array_elements_text(e->'u') u) <> v_members then
      raise exception 'FAIL chat signal: % (members %)', j, v_members; end if;
    update hr.chat_member set last_read_id = (select max(id) from hr.chat_message where conv_id = v_conv) where conv_id = v_conv and user_id = v_members[1];
    j := public.live_take(100);
    if jsonb_array_length(j) <> 1 or j->0->>'t' <> 'chat:' || v_conv
       or (select array_agg(u::uuid order by u::uuid) from jsonb_array_elements_text(j->0->'u') u) <> v_members then
      raise exception 'FAIL read receipt signal (small conversation: every member): %', j; end if;
    update hr.chat_member set last_read_id = last_read_id where conv_id = v_conv and user_id = v_members[1];
    if jsonb_array_length(public.live_take(100)) <> 0 then raise exception 'FAIL a receipt that did not move signalled'; end if;
    update hr.chat_conv set title = coalesce(title, '') where id = v_conv;
    if not public.live_take(100) @> jsonb_build_array(jsonb_build_object('t', 'chat:' || v_conv)) then raise exception 'FAIL conversation change signal'; end if;
    delete from hr.chat_member where conv_id = v_conv and user_id = v_members[1];
    j := public.live_take(100);
    if not exists (select 1 from jsonb_array_elements(j) x where x->>'t' = 'chat:' || v_conv and x->'u' @> to_jsonb(v_members)) then
      raise exception 'FAIL a member leaving signals everyone, the leaver too: %', j; end if;
    -- a conversation of more than 10: a read receipt reaches only the reader's own tabs
    insert into hr.chat_member (conv_id, org_id, user_id)
    select v_conv, v_org, u.id from auth.users u
     where not exists (select 1 from hr.chat_member m where m.conv_id = v_conv and m.user_id = u.id) order by u.id limit 11;
    if (select count(*) from hr.chat_member where conv_id = v_conv) <= 10 then raise exception 'FAIL setup: could not make a big conversation'; end if;
    j := public.live_take(100);
    if not exists (select 1 from jsonb_array_elements(j) x where x->>'t' = 'chat:' || v_conv) then raise exception 'FAIL members joining signal'; end if;
    select user_id into v_uid from hr.chat_member where conv_id = v_conv order by user_id limit 1;
    update hr.chat_member set last_read_id = last_read_id + 1 where conv_id = v_conv and user_id = v_uid;
    j := public.live_take(100);
    if j <> jsonb_build_array(jsonb_build_object('t', 'chat:' || v_conv, 'u', jsonb_build_array(v_uid))) then
      raise exception 'FAIL read receipt in a big conversation (reader only): %', j; end if;
  end if;
  raise notice 'test-0835 OK: notifications, TALK and chat signal the right people and topics, once';
end $$;
rollback;
