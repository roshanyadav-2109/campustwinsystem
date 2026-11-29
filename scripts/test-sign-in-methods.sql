-- Self-test for 0239 on Greenfield (8, a school) and Meridian (11, a college). Rolled back.
--  * every institution starts with Google and Microsoft on;
--  * files follow sign-in by default where hand-ins go to the student's own Drive (the school), not at the college;
--  * the public sign-in page can read the options for an address before anyone signs in;
--  * only the principal / office can change them; at least one method must stay on; unknown methods are dropped;
--  * an explicit choice wins over the default.
begin;
do $$ declare tu uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); v_t bigint; v_o bigint; r jsonb; ok boolean; v_slug text; m_slug text;
begin
  select slug into v_slug from public.school where id = 8;
  select slug into m_slug from public.school where id = 11;
  update public.school set sign_in_methods = default, storage_follows_sign_in = null where id in (8, 11);
  delete from public.file_policy where school_id in (8, 11);

  if (select methods from public.sign_in_options(v_slug)) <> array['google', 'microsoft'] then raise exception 'FAIL default methods'; end if;
  if not (select storage_follows from public.sign_in_options(v_slug)) then raise exception 'FAIL a school should have files follow sign-in by default'; end if;
  if (select storage_follows from public.sign_in_options(m_slug)) then raise exception 'FAIL a college should not have files follow sign-in by default'; end if;
  if (select count(*) from public.sign_in_options('no-such-place')) <> 0 then raise exception 'FAIL unknown address'; end if;

  -- readable before signing in
  set local role anon;
  if (select count(*) from public.sign_in_options(v_slug)) <> 1 then raise exception 'FAIL anon cannot read sign-in options'; end if;
  ok := false; begin perform public.sign_in_settings_get(); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL anon read the settings'; end if;
  reset role;

  insert into auth.users (id, email, aud, role) values (tu, 'qa-si-t@example.com', 'authenticated', 'authenticated'),
    (ou, 'qa-si-o@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA SI Teacher', 'qa-si-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA SI Office', 'qa-si-o@example.com', 'office') returning id into v_o;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (tu, 'staff', 'QA SI Teacher', 8, v_t), (ou, 'staff', 'QA SI Office', 8, v_o);

  -- a teacher cannot change it
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.sign_in_settings_get();
  if (r ->> 'can_edit')::boolean then raise exception 'FAIL a teacher may edit'; end if;
  ok := false; begin perform public.sign_in_settings_set(array['google'], null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher changed sign-in methods'; end if;
  reset role;

  -- the office can; never zero methods; unknown values dropped; an explicit choice wins
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.sign_in_settings_get();
  if not (r ->> 'can_edit')::boolean or not (r ->> 'storage_follows')::boolean or (r ->> 'storage_follows_set')::boolean then raise exception 'FAIL office settings read: %', r; end if;
  ok := false; begin perform public.sign_in_settings_set(array[]::text[], null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL zero methods accepted'; end if;
  ok := false; begin perform public.sign_in_settings_set(array['facebook'], null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL only unknown methods accepted'; end if;
  perform public.sign_in_settings_set(array['microsoft', 'facebook'], false);
  r := public.sign_in_settings_get();
  if r -> 'methods' <> '["microsoft"]'::jsonb or (r ->> 'storage_follows')::boolean then raise exception 'FAIL save: %', r; end if;
  reset role;
  if (select storage_follows from public.sign_in_options(v_slug)) then raise exception 'FAIL explicit off ignored'; end if;
  if (select methods from public.sign_in_options(m_slug)) <> array['google', 'microsoft'] then raise exception 'FAIL another institution changed'; end if;

  raise notice 'sign-in methods OK';
end $$;
rollback;
