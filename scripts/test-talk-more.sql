-- Self-test for 0244 (TALK address, mentions, unread, edit and delete). Westbridge University (campuses 14 North, 15 City)
-- shares one TALK; Meridian (11, a college) has its own; Greenfield (8) is a school with no TALK. Rolled back.
begin;
do $$ declare
  su1 uuid := gen_random_uuid(); su2 uuid := gen_random_uuid(); su5 uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); tu uuid := gen_random_uuid();
  k1 bigint; k2 bigint; k5 bigint; v_o bigint; v_t bigint; v_wb bigint; v_mit bigint; v_cat bigint; th bigint; th2 bigint; rp bigint; rp2 bigint;
  j jsonb; ok boolean; n int; v_host text; v_txt text; v_wbhost text;
begin
  select st.id into k1 from public.student st where st.school_id = 14 and st.status = 'active' and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  select st.id into k2 from public.student st where st.school_id = 15 and st.status = 'active' and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  select st.id into k5 from public.student st where st.school_id = 11 and st.status = 'active' and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  if k1 is null or k2 is null or k5 is null then raise exception 'FAIL sample people missing'; end if;
  insert into auth.users (id, email, aud, role) select x, 'qa-talk2-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[su1, su2, su5, ou, tu]) x;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Talk2 North Office', 'qa-talk2-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (15, 'Qzx Talk2 City Teacher', 'qa-talk2-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.profile (id, role, full_name, school_id, student_id) values (su1, 'student', 'QA2 T1', 14, k1), (su2, 'student', 'QA2 T2', 15, k2), (su5, 'student', 'QA2 T5', 11, k5);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Talk2 North Office', 14, v_o), (tu, 'staff', 'Qzx Talk2 City Teacher', 15, v_t);
  select id into v_wb from public.talk_space where university_id = 2;
  select id into v_mit from public.talk_space where school_id = 11;

  -- 1. addresses: every TALK has one, unique; reserved words and institution slugs are refused; a school has none
  if exists (select 1 from public.talk_space where host_label is null) then raise exception 'FAIL a TALK has no address'; end if;
  select host_label into v_host from public.talk_space where id = v_mit;
  if v_host !~ '^talk[a-z0-9]+$' then raise exception 'FAIL Meridian address %', v_host; end if;
  if app.talk_host_taken('www', v_wb) is null then raise exception 'FAIL www allowed'; end if;
  if app.talk_host_taken('meridian', v_wb) is null then raise exception 'FAIL a school slug allowed'; end if;
  if app.talk_host_taken('westbridge', v_mit) is null then raise exception 'FAIL a university slug allowed'; end if;
  if app.talk_host_taken(v_host, v_wb) is null then raise exception 'FAIL another TALK''s address allowed'; end if;
  if app.talk_host_taken(v_host, v_mit) is not null then raise exception 'FAIL own address refused'; end if;
  if app.talk_host_taken('Bad_Label', v_wb) is null or app.talk_host_taken('ab', v_wb) is null then raise exception 'FAIL bad format allowed'; end if;
  ok := false; begin update public.school set slug = v_host where id = 8; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a school took a TALK address'; end if;
  if (select talk_host from public.school where id = 15) is distinct from (select host_label from public.talk_space where id = v_wb) then raise exception 'FAIL campus row lacks the address'; end if;
  if (select talk_host from public.school where id = 8) is not null then raise exception 'FAIL a school has a TALK address'; end if;
  if not exists (select 1 from public.talk_hosts() h where h = v_host) then raise exception 'FAIL talk_hosts misses it'; end if;

  select host_label into v_wbhost from public.talk_space where id = v_wb;
  -- entry: signed out sees the name only; a member gets their campus; someone from elsewhere is not a member
  j := public.talk_host_entry(v_wbhost);
  if (j ->> 'exists')::boolean is not true or (j ->> 'signed_in')::boolean or j ? 'school' then raise exception 'FAIL signed-out entry %', j; end if;
  if (public.talk_host_entry('talknowhere-xyz') ->> 'exists')::boolean then raise exception 'FAIL unknown address exists'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', su2, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.talk_host_entry(v_wbhost);
  reset role;
  if (j ->> 'member')::boolean is not true or j ->> 'school' <> (select slug from public.school where id = 15) then raise exception 'FAIL City student entry %', j; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', su5, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.talk_host_entry(v_wbhost);
  reset role;
  if (j ->> 'member')::boolean or j ? 'school' or j ->> 'reason' not like 'You''re not a member of %' then raise exception 'FAIL Meridian student let into Westbridge %', j; end if;

  -- the admin changes the address (validated)
  update public.talk_space set host_label = 'talkwbtest' where id = v_wb;
  ok := false; begin update public.talk_space set host_label = 'talkwbtest' where id = v_mit; exception when unique_violation then ok := true; end;
  if not ok then raise exception 'FAIL two TALKs share an address'; end if;

  -- 2. mentions: only people of this TALK
  perform set_config('request.jwt.claims', json_build_object('sub', su1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.talk_home();
  select (c ->> 'id')::bigint into v_cat from jsonb_array_elements(public.talk_home() -> 'categories') c where c ->> 'name' = 'General';
  th := public.talk_post_thread(v_cat, 'QA mention test', 'Hello @[st:' || k2 || '] and @[sf:' || v_t || ']', '{}', '{}');
  ok := false; begin perform public.talk_post_thread(v_cat, 'QA mention bad', 'Hi @[st:' || k5 || ']', '{}', '{}'); exception when others then ok := sqlerrm like '%only mention people in this TALK%'; end;
  if not ok then raise exception 'FAIL mentioned someone outside the TALK'; end if;
  ok := false; begin perform public.talk_post_reply(th, 'Hi @[st:' || k5 || ']'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL reply mentioned an outsider'; end if;
  select count(*) into n from public.talk_mention_search('Qzx Talk2');
  if n <> 1 then raise exception 'FAIL mention search found % for a City teacher', n; end if;
  select count(*) into n from public.talk_mention_search('QA Talk MIT');
  if n <> 0 then raise exception 'FAIL mention search leaked another institution'; end if;
  j := public.talk_thread_view(th);
  if j -> 'people' ->> ('st:' || k2) is null or j -> 'people' ->> ('sf:' || v_t) <> 'Qzx Talk2 City Teacher' then raise exception 'FAIL mention names %', j -> 'people'; end if;
  reset role;
  if (select count(*) from public.talk_mention where thread_id = th) <> 2 then raise exception 'FAIL mentions not recorded'; end if;

  -- 4. edit: the writer within the window; not after; not on a locked thread; a moderator always; history kept
  perform set_config('request.jwt.claims', json_build_object('sub', su1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.talk_edit(th, null, 'QA mention test (edited)', 'Hello again @[st:' || k2 || ']');
  reset role;
  if (select edited_at from public.talk_thread where id = th) is null then raise exception 'FAIL edit not marked'; end if;
  if (select count(*) from public.talk_post_edit where thread_id = th and kind = 'edit') <> 1 then raise exception 'FAIL no history'; end if;
  if (select count(*) from public.talk_mention where thread_id = th) <> 1 then raise exception 'FAIL a removed mention stayed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', su2, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.talk_edit(th, null, 'Not mine', 'Not mine'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL someone else edited the post'; end if;
  rp := public.talk_post_reply(th, 'A reply from City');
  reset role;
  update public.talk_thread set created_at = now() - interval '25 hours' where id = th;
  perform set_config('request.jwt.claims', json_build_object('sub', su1, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.talk_edit(th, null, 'Too late', 'Too late'); exception when others then ok := sqlerrm like '%can be edited for 24 hours%'; end;
  if not ok then raise exception 'FAIL edited outside the window'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.talk_edit(th, null, 'Moderator tidied the title', 'Hello again @[st:' || k2 || ']');
  if (select count(*) from public.talk_post_history(th, null)) <> 2 then raise exception 'FAIL moderator history'; end if;
  perform public.talk_moderate(th, null, 'lock');
  reset role;
  update public.talk_thread set created_at = now() where id = th;
  perform set_config('request.jwt.claims', json_build_object('sub', su1, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.talk_edit(th, null, 'Locked edit', 'Locked edit'); exception when others then ok := sqlerrm like '%locked%'; end;
  if not ok then raise exception 'FAIL edited a locked thread'; end if;
  ok := false; begin perform public.talk_post_history(th, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a writer saw the moderator history'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.talk_moderate(th, null, 'unlock');
  reset role;

  -- 3. unread: City replies on T1's thread; T1 sees it unread in the list and the menu count, until read
  update public.talk_seen set seen_at = now() - interval '1 hour' where uid = su1;
  update public.talk_read set read_at = now() - interval '1 hour' where uid = su1;
  perform set_config('request.jwt.claims', json_build_object('sub', su1, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.talk_unread_count() < 1 then raise exception 'FAIL unread count %', public.talk_unread_count(); end if;
  if not exists (select 1 from public.talk_threads(null, null, null, 'latest', null, 0, null) x where x.id = th and x.unread) then raise exception 'FAIL thread not unread'; end if;
  perform public.talk_mark_read(th);
  if exists (select 1 from public.talk_threads(null, null, null, 'latest', null, 0, null) x where x.id = th and x.unread) then raise exception 'FAIL still unread after reading'; end if;
  if public.talk_unread_count() <> 0 then raise exception 'FAIL unread count after reading %', public.talk_unread_count(); end if;

  -- 4. delete: someone else cannot; the writer can; the thread keeps its reply; the text is gone for others
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su2, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.talk_delete(th, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL someone else deleted the thread'; end if;
  rp2 := public.talk_post_reply(th, 'Second reply, then deleted');
  perform public.talk_delete(null, rp2);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.talk_delete(th, null);
  if not exists (select 1 from public.talk_threads(null, null, null, 'latest', null, 0, null) x where x.id = th and x.deleted) then raise exception 'FAIL a deleted thread with replies vanished'; end if;
  th2 := public.talk_post_thread(v_cat, 'QA lonely thread', 'No replies here', '{}', '{}');
  perform public.talk_delete(th2, null);
  if exists (select 1 from public.talk_threads(null, null, null, 'latest', null, 0, null) x where x.id = th2) then raise exception 'FAIL a deleted thread with no replies still listed'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su2, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.talk_thread_view(th);
  if (j ->> 'deleted')::boolean is not true or j ->> 'body' <> '' or j ->> 'title' <> 'Deleted thread' then raise exception 'FAIL deleted thread shows %', j ->> 'title'; end if;
  if jsonb_array_length(j -> 'replies') <> 2 then raise exception 'FAIL replies not kept'; end if;
  select r ->> 'body' into v_txt from jsonb_array_elements(j -> 'replies') r where (r ->> 'id')::bigint = rp2;
  if v_txt <> '' then raise exception 'FAIL deleted reply text shown'; end if;
  ok := false; begin perform public.talk_post_reply(th, 'reply to a deleted thread'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL replied to a deleted thread'; end if;
  reset role;
  if (select count(*) from public.talk_post_edit where thread_id = th and kind = 'delete') <> 2 then raise exception 'FAIL delete history not kept'; end if;

  -- a guest of another institution still gets nothing
  perform set_config('request.jwt.claims', json_build_object('sub', su5, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.talk_thread_view(th); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL Meridian read a Westbridge thread'; end if;
  reset role;
  raise notice 'TALK MORE OK';
end $$;
rollback;
