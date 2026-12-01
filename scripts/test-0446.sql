-- Self-test for 0446 (Placement G: M2 erasure, M3 company data, M4/L7/L14 column grants, M6 relay, L1, L2).
--   python scripts/dry-run.py supabase/migrations/0446_plc_g_privacy_hardening.sql scripts/test-0446.sql
do $$
declare
  uh uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); uf uuid := gen_random_uuid(); us uuid := gen_random_uuid(); o1 uuid := gen_random_uuid();
  s1 bigint; c1 bigint; j1 bigint; f1 bigint; tok text; n int; j jsonb; tr bigint;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-plcg6-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[uh, uv, uf, us]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — plc G privacy');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uh, 'owner');
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uv, 'viewer', '{}'), (o1, uf, 'faculty_coordinator', '{"programmes":["BTech"]}');
  insert into plc.student (org_id, roll_number, full_name, email, phone, gender, programme, batch_year, user_id, active_backlogs)
    values (o1, 'PRV1', 'Priya Verma', 'qa-g6-' || substr(us::text, 1, 8) || '@example.com', '9000000000', 'female', 'BTech', 2027, us, 2) returning id into s1;
  insert into plc.company (org_id, name) values (o1, 'Priv Co') returning id into c1;
  insert into plc.contact (org_id, company_id, name, email) values (o1, c1, 'HR head', 'hr@priv.example');
  insert into plc.job (org_id, company_id, title, status, referral_note) values (o1, c1, 'Dev', 'open', 'Referred by an alumnus') returning id into j1;
  insert into plc.exam_qualification (org_id, student_id, exam, year, reg_number) values (o1, s1, 'GATE', 2027, 'GATE123');

  -- ---------------------------------------------------------------- M4, L7, L14, M3 as the head
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  f1 := plc.record_offer(o1, null, s1, c1, 'offer', 'Dev', 700000, '{}', null, null, null, null, 'Off campus, note text');
  begin select email into tok from plc.student where id = s1; raise exception 'FAIL M4a: email readable from the table';
  exception when insufficient_privilege then null; end;
  if (select full_name from plc.student where id = s1) <> 'Priya Verma' then raise exception 'FAIL M4b: other columns'; end if;
  if plc.student_private(o1, s1) ->> 'gender' <> 'female' then raise exception 'FAIL M4c: edit form read'; end if;
  begin select referral_note into tok from plc.job where id = j1; raise exception 'FAIL L7a: referral note readable';
  exception when insufficient_privilege then null; end;
  if plc.job_office_extra(j1) ->> 'referral_note' <> 'Referred by an alumnus' then raise exception 'FAIL L7b: office read'; end if;
  begin select note into tok from plc.offer where id = f1; raise exception 'FAIL L14a: offer note readable';
  exception when insufficient_privilege then null; end;
  if plc.offer_office_detail(f1) ->> 'note' is null then raise exception 'FAIL L14b: office detail'; end if;
  if (select count(*) from plc.contact where org_id = o1) <> 1 then raise exception 'FAIL M3a: head reads contacts'; end if;
  perform plc.log_access_app(o1, 'export', 'report:x', 'Report download');
  begin perform plc.log_access(o1, 'export', 'x:1', 'fake'); raise exception 'FAIL L2a: log_access open';
  exception when insufficient_privilege then null; end;
  begin perform plc.subscribed(o1); raise exception 'FAIL L1a: subscribed open';
  exception when insufficient_privilege then null; end;
  reset role;
  if not exists (select 1 from plc.access_event where org_id = o1 and entity = 'report') then raise exception 'FAIL L2b: app log not written'; end if;
  -- viewer and faculty: no company contacts (M3)
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from plc.contact where org_id = o1) then raise exception 'FAIL M3b: viewer reads contacts'; end if;
  if plc.offer_office_detail(f1) is not null then raise exception 'FAIL L14c: viewer reads office detail (not in scope)'; end if;
  reset role;
  -- the student: L2 refused silently
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.log_access_app(o1, 'export', 'report:fake', 'Misleading line');
  reset role;
  if exists (select 1 from plc.access_event where org_id = o1 and label = 'Misleading line') then raise exception 'FAIL L2c: student wrote the access log'; end if;

  -- ---------------------------------------------------------------- M2
  insert into plc.training (org_id, name, kind) values (o1, 'Aptitude', 'aptitude') returning id into tr;
  insert into plc.training_certificate (org_id, training_id, student_id, token) values (o1, tr, s1, 'tok' || substr(us::text, 1, 12));
  insert into plc.access_event (org_id, actor_id, actor_name, actor_kind, action, entity, entity_id, label) values (o1, uh, 'Head', 'staff', 'view', 'student', s1::text, 'Priya Verma');
  tok := (select verify_token from plc.offer where id = f1);
  perform plc._erase_student(o1, s1);
  if (select verify_token from plc.offer where id = f1) = tok then raise exception 'FAIL M2a: /v token not rotated'; end if;
  if exists (select 1 from plc.training_certificate where student_id = s1) then raise exception 'FAIL M2b: certificate kept'; end if;
  if (select reg_number from plc.exam_qualification where student_id = s1) is not null then raise exception 'FAIL M2c: exam registration kept'; end if;
  if (select gender from plc.student where id = s1) is not null or (select note from plc.offer where id = f1) is not null then raise exception 'FAIL M2d: personal fields kept'; end if;
  if exists (select 1 from plc.access_event where org_id = o1 and label like '%Priya Verma%') then raise exception 'FAIL M2e: name in the access log'; end if;
  if exists (select 1 from plc.audit_event where org_id = o1 and (label like '%Priya Verma%' or old_data::text like '%Priya Verma%' or new_data::text like '%Priya Verma%' or coalesce(diff::text, '') like '%Priya Verma%')) then raise exception 'FAIL M2f: name in the audit trail'; end if;
  -- the append-only rule still holds outside erasure
  begin update plc.access_event set label = 'x' where org_id = o1; raise exception 'FAIL M2g: access log editable';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- ---------------------------------------------------------------- M6: relay required
  if position('X-Relay-Secret' in pg_get_functiondef('plc.webhook_dispatch'::regproc)) = 0 then raise exception 'FAIL M6: dispatch posts directly'; end if;
  raise notice 'test-0446 passed';
end $$;
