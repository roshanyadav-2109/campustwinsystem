-- Self-test for 0946 (certificates: asked for in CampusTwin, issued in Eternity Desk). Rolled back; raises on failure.
-- A college and a school, each linked (confirmed) to its own help desk.
--  A. a college student sees every kind (migration, provisional degree, medium of instruction too) and asks for a bonafide;
--     it lands in Desk as a "Certificate request" (not on the general form); a double submit makes one; a second open
--     request for the same kind is refused;
--  B. a Desk agent of that help desk sees it, bills a fee (a CampusTwin bill here), issues it with a file from Desk's store:
--     register number BC/yyyy/nnnn, the Desk request closed with a reply, the student sees it and may open the file; another
--     student may not; a file key of another help desk is refused;
--  C. an agent of the other help desk sees nothing; CampusTwin staff cannot write the register any more;
--  D. a school parent asks for their child's TC; migration is refused for a school; a second TC by register number is refused
--     with the duplicate hint; a college parent cannot ask;
--  E. the register in Desk: record an old certificate, import the old register (unknown admission numbers listed), withdraw one;
--     the public QR check still answers; a rejected request is closed with the reason.
do $t$
declare
  uo uuid := gen_random_uuid(); us uuid := gen_random_uuid(); us2 uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  up uuid := gen_random_uuid(); uq uuid := gen_random_uuid(); uf uuid := gen_random_uuid();
  sc bigint; ss bigint; oc uuid; os uuid; dc uuid; ds uuid; yr bigint; yr2 bigint; cls bigint; sec bigint; cls2 bigint; sec2 bigint;
  stu bigint; stu2 bigint; kid bigint; gd bigint; gd2 bigint; v_staff bigint;
  j jsonb; v_req bigint; v_req2 bigint; v_bill bigint; v_cert bigint; v_tok text; v_no text; e text; n int; ok boolean; v_ty bigint; v_tk bigint;
begin
  insert into auth.users (id, email, aud, role) values
    (uo, 'qa-946-o-' || uo || '@example.com', 'authenticated', 'authenticated'), (us, 'qa-946-s-' || us || '@example.com', 'authenticated', 'authenticated'),
    (us2, 'qa-946-t-' || us2 || '@example.com', 'authenticated', 'authenticated'), (ua, 'qa-946-a-' || ua || '@example.com', 'authenticated', 'authenticated'),
    (ub, 'qa-946-b-' || ub || '@example.com', 'authenticated', 'authenticated'), (up, 'qa-946-p-' || up || '@example.com', 'authenticated', 'authenticated'),
    (uq, 'qa-946-q-' || uq || '@example.com', 'authenticated', 'authenticated'), (uf, 'qa-946-f-' || uf || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 946 College', 'qa-946-c-' || substr(md5(random()::text), 1, 8), true, 'college') returning id, org_id into sc, oc;
  insert into public.school (name, slug, is_sample) values ('QA 946 School', 'qa-946-s-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into ss, os;
  dc := desk.signup_organisation('QA 946 Desk College', 'college', 'qa-946-o-' || uo || '@example.com');
  ds := desk.signup_organisation('QA 946 Desk School', 'school', 'qa-946-o-' || uo || '@example.com');
  perform core.account_move_org(dc, core.account_of_org(oc), 'qa@example.com');
  perform core.account_move_org(ds, core.account_of_org(os), 'qa@example.com');
  insert into core.campus_link (account_id, school_id, product, target_org, confirmed) values
    (core.account_of_org(oc), sc, 'desk', dc, true), (core.account_of_org(os), ss, 'desk', ds, true)
  on conflict (school_id, product) do update set target_org = excluded.target_org, confirmed = true, account_id = excluded.account_id;
  insert into desk.role_grant (org_id, user_id, role) values (dc, ua, 'agent'), (ds, ub, 'agent');

  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (sc, 'QA 946', current_date - 30, current_date + 300, true) returning id into yr;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (ss, 'QA 946', current_date - 30, current_date + 300, true) returning id into yr2;
  insert into public.class (school_id, name, level, stage) values (sc, 'QA 946 B.Sc 3', 15, 'senior') returning id into cls;
  insert into public.section (school_id, class_id, name) values (sc, cls, 'A') returning id into sec;
  insert into public.class (school_id, name, level, stage) values (ss, 'QA 946 Class 10', 10, 'senior') returning id into cls2;
  insert into public.section (school_id, class_id, name) values (ss, cls2, 'A') returning id into sec2;
  insert into public.student (school_id, full_name, admission_no) values (sc, 'QA 946 Student', 'QA946C1') returning id into stu;
  insert into public.student (school_id, full_name, admission_no) values (sc, 'QA 946 Other', 'QA946C2') returning id into stu2;
  insert into public.student (school_id, full_name, admission_no) values (ss, 'QA 946 Child', 'QA946S1') returning id into kid;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, status) values (sc, stu, yr, sec, 'active'), (sc, stu2, yr, sec, 'active'), (ss, kid, yr2, sec2, 'active');
  insert into public.profile (id, role, full_name, school_id, student_id) values (us, 'student', 'QA 946 Student', sc, stu), (us2, 'student', 'QA 946 Other', sc, stu2);
  insert into public.guardian (school_id, full_name) values (ss, 'QA 946 Parent') returning id into gd;
  insert into public.guardian_student (school_id, guardian_id, student_id) values (ss, gd, kid);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (up, 'guardian', 'QA 946 Parent', ss, gd);
  insert into public.person_membership (user_id, school_id, role, guardian_id) values (up, ss, 'guardian', gd) on conflict (user_id, school_id, role) do update set guardian_id = excluded.guardian_id;
  insert into public.guardian (school_id, full_name) values (sc, 'QA 946 College Parent') returning id into gd2;
  insert into public.guardian_student (school_id, guardian_id, student_id) values (sc, gd2, stu);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (uq, 'guardian', 'QA 946 College Parent', sc, gd2);
  insert into public.person_membership (user_id, school_id, role, guardian_id) values (uq, sc, 'guardian', gd2) on conflict (user_id, school_id, role) do update set guardian_id = excluded.guardian_id;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 946 Office', 'qa-946-f-' || uf || '@example.com', 'office') returning id into v_staff;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (uf, 'staff', 'QA 946 Office', sc, v_staff);

  -- A. the college student asks
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := public.cert_home();
  if not (j ->> 'can')::boolean or not (j ->> 'on')::boolean or jsonb_array_length(j -> 'kinds') <> 8 then raise exception '0946 A1 home %', j; end if;
  j := public.cert_request_new(stu, 'bonafide', 2, 'Bank loan', 'idem-946-aaaa');
  v_req := (j ->> 'id')::bigint;
  if v_req is null or j ->> 'ref' is null then raise exception '0946 A2 request %', j; end if;
  if (public.cert_request_new(stu, 'bonafide', 2, 'Bank loan', 'idem-946-aaaa') ->> 'id')::bigint <> v_req then raise exception '0946 A3 double submit'; end if;
  e := null; begin perform public.cert_request_new(stu, 'bonafide', 1, null, 'idem-946-bbbb'); exception when others then e := sqlerrm; end;
  if e is null or e not like '%already asked%' then raise exception '0946 A4 second open request (%)', e; end if;
  e := null; begin perform public.cert_request_new(kid, 'bonafide', 1, null, 'idem-946-cccc'); exception when others then e := sqlerrm; end;
  if e is null then raise exception '0946 A5 asked for another campus''s student'; end if;
  reset role;
  select r.ticket_id into v_tk from desk.cert_request r where r.id = v_req;
  select t.type_id into v_ty from desk.ticket t where t.id = v_tk and t.org_id = dc and t.requester_person_ref = 'campustwin:student:' || stu;
  if v_ty is null or not exists (select 1 from desk.ticket_type ty where ty.id = v_ty and ty.system_key = 'certificate' and not ty.public) then raise exception '0946 A6 Desk request type'; end if;

  -- B. the Desk agent: fee, issue with a file
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := desk.cert_queue(dc);
  if not (j ->> 'can_work')::boolean or jsonb_array_length(j -> 'rows') <> 1 or j -> 'rows' -> 0 ->> 'student' <> 'QA 946 Student' then raise exception '0946 B1 queue %', j; end if;
  v_bill := desk.cert_fee(dc, v_req, 150);
  reset role;
  if not exists (select 1 from fees.bill b where b.id = v_bill and b.student_id = stu and b.amount = 150 and b.status = 'due') then raise exception '0946 B2 fee bill'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  e := null; begin perform desk.cert_issue(dc, v_req, null, null, 'desk/' || ds || '/certificates/x.pdf', null); exception when others then e := sqlerrm; end;
  if e is null then raise exception '0946 B3 another help desk''s file accepted'; end if;
  v_cert := desk.cert_issue(dc, v_req, null, null, 'desk/' || dc || '/certificates/bona.pdf', 'Signed by the Registrar');
  reset role;
  select number, verify_token into v_no, v_tok from public.certificate where id = v_cert;
  if v_no not like 'BC/%' or not exists (select 1 from public.certificate where id = v_cert and file_store = 'desk' and issued_in = 'desk' and request_id = v_req and school_id = sc) then
    raise exception '0946 B4 register row %', v_no; end if;
  if (select status from desk.ticket where id = v_tk) <> 'closed' or (select status from desk.cert_request where id = v_req) <> 'issued' then raise exception '0946 B5 not closed'; end if;
  if not exists (select 1 from desk.message m where m.ticket_id = v_tk and not m.internal and m.body like '%is issued%') then raise exception '0946 B6 no reply on the request'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := public.cert_home();
  if jsonb_array_length(j -> 'certificates') <> 1 or j -> 'certificates' -> 0 ->> 'number' <> v_no or j -> 'requests' -> 0 ->> 'status' <> 'issued' then raise exception '0946 B7 student view %', j; end if;
  j := public.my_certificate_file(v_cert);
  if j ->> 'store' <> 'desk' or j ->> 'key' not like 'desk/' || dc || '/%' then raise exception '0946 B8 file %', j; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us2, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if public.my_certificate_file(v_cert) is not null then raise exception '0946 B9 another student opened the file'; end if;
  reset role;

  -- C. strangers
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  ok := false; begin perform desk.cert_queue(dc); exception when others then ok := true; end;
  if not ok then raise exception '0946 C1 another help desk read the queue'; end if;
  if jsonb_array_length(desk.cert_register(ds)) <> 0 then raise exception '0946 C2 school desk sees college certificates'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  ok := false; begin insert into public.certificate (school_id, student_id, kind, source, issued_on, content) values (sc, stu, 'character', 'uploaded', current_date, '{}'); exception when others then ok := true; end;
  if not ok then raise exception '0946 C3 CampusTwin office still writes the register'; end if;
  if not exists (select 1 from public.certificate where id = v_cert) then raise exception '0946 C4 CampusTwin office cannot read the register'; end if;
  reset role;

  -- D. the school parent
  perform set_config('request.jwt.claims', json_build_object('sub', up, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := public.cert_home();
  if not (j ->> 'can')::boolean or j ->> 'kind' <> 'parent' or jsonb_array_length(j -> 'kinds') <> 5 then raise exception '0946 D1 parent home %', j; end if;
  e := null; begin perform public.cert_request_new(kid, 'migration', 1, null, 'idem-946-dddd'); exception when others then e := sqlerrm; end;
  if e is null then raise exception '0946 D2 migration certificate asked for at a school'; end if;
  v_req2 := (public.cert_request_new(kid, 'transfer', 1, 'Moving city', 'idem-946-eeee') ->> 'id')::bigint;
  reset role;
  insert into public.certificate (school_id, student_id, kind, source, content) values (ss, kid, 'transfer', 'issued', '{}');
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  e := null; begin perform desk.cert_issue(ds, v_req2, null, null, null, null); exception when others then e := sqlerrm; end;
  if e is null or e not like '%duplicate%' then raise exception '0946 D3 second original TC (%)', e; end if;
  v_cert := desk.cert_issue(ds, v_req2, 'TC-DUP-77', current_date, null, 'Duplicate copy');
  if (select source from public.certificate where id = v_cert) <> 'uploaded' then raise exception '0946 D4 typed number'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uq, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if (public.cert_home() ->> 'can')::boolean then raise exception '0946 D5 a college parent can ask'; end if;
  reset role;

  -- E. the register in Desk, the QR check, a rejection
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  v_cert := desk.cert_record(dc, sc, 'qa946c2', 'character', 'CC-OLD-1', current_date - 400, null);
  if (select source from public.certificate where id = v_cert) <> 'imported' then raise exception '0946 E1 record'; end if;
  j := desk.cert_import(dc, sc, '[{"admission_no":"QA946C1","kind":"conduct","number":"OLD-9","issued_on":"2024-03-01"},{"admission_no":"NOPE1","kind":"conduct","number":"OLD-10","issued_on":"2024-03-01"}]'::jsonb);
  if (j ->> 'added')::int <> 1 or jsonb_array_length(j -> 'unknown') <> 1 then raise exception '0946 E2 import %', j; end if;
  perform desk.cert_cancel(dc, v_cert, 'Entered twice');
  if (select status from public.certificate where id = v_cert) <> 'cancelled' then raise exception '0946 E3 cancel'; end if;
  if jsonb_array_length(desk.cert_register(dc)) <> 3 then raise exception '0946 E4 register %', desk.cert_register(dc); end if;
  reset role;
  set local role anon;
  select count(*) into n from public.verify_certificate(v_tok) where status = 'issued';
  if n <> 1 then raise exception '0946 E5 QR check'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  v_req := (public.cert_request_new(stu, 'migration', 1, null, 'idem-946-ffff') ->> 'id')::bigint;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  perform desk.cert_reject(dc, v_req, 'Results not declared yet');
  reset role;
  if (select status || ':' || reply from desk.cert_request where id = v_req) <> 'rejected:Results not declared yet' then raise exception '0946 E6 reject'; end if;
  if (select t.status from desk.ticket t join desk.cert_request r on r.ticket_id = t.id where r.id = v_req) <> 'closed' then raise exception '0946 E7 rejected request not closed'; end if;
  raise notice 'test-0946 OK';
end $t$;
