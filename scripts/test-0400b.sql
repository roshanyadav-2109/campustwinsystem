-- Self-test for 0400b (Placement sign-up with the C1 rule, the sign-in gate, billing, console, sign-in help). Run through:
--   python scripts/dry-run.py supabase/migrations/0400b_plc_billing_signup_gate.sql scripts/test-0400b.sql
-- Rolled back; any failure raises 'FAIL ...'. Needs B's 0402 live for the claim part.
do $$
declare
  uo uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); uq uuid := gen_random_uuid();
  o1 uuid; o2 uuid := gen_random_uuid(); sid bigint; j jsonb; v_code text := 'ABCD2345'; n int;
begin
  -- 1. C1: a password self-sign-up is refused for an email on a placement record; other inserts pass
  insert into auth.users (id, email, aud, role, raw_app_meta_data) values (uo, 'qa-plc0b-owner@example.com', 'authenticated', 'authenticated', '{}');
  insert into auth.users (id, email, aud, role, raw_app_meta_data) values (gen_random_uuid(), 'qa-plc0b-plain@example.com', 'authenticated', 'authenticated', '{}');
  insert into auth.users (id, email, aud, role, raw_app_meta_data) values (uq, 'qa-plc0b-free@example.com', 'authenticated', 'authenticated', '{"pw_signup":true}');
  if (select raw_app_meta_data ->> 'email_proven' from auth.users where id = uq) <> 'false' then raise exception 'FAIL 1: core trigger did not mark unproven'; end if;

  o1 := plc.signup_organisation('Sample — plc A0b college', 'college', 'qa-plc0b-owner@example.com');
  begin perform plc.signup_organisation('Sample school', 'school', 'qa-plc0b-owner@example.com'); raise exception 'FAIL 1: school signed up';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if not exists (select 1 from core.subscription where org_id = o1 and product_code = 'placement' and status = 'trial')
     or not exists (select 1 from plc.role_grant where org_id = o1 and user_id = uo and role = 'tpo_head')
     or not exists (select 1 from plc.settings where org_id = o1 and org_kind = 'college')
     or not exists (select 1 from plc.billing_event where org_id = o1 and kind = 'trial_started') then raise exception 'FAIL 1: sign-up rows'; end if;

  if to_regclass('plc.student') is not null then
    execute 'insert into plc.student (org_id, roll_number, full_name, email, programme, status) values ($1, ''R-001'', ''Sample Student'', ''qa-plc0b-stu@example.com'', ''BTECH'', ''active'') returning id' into sid using o1;
    begin
      insert into auth.users (id, email, aud, role, raw_app_meta_data) values (gen_random_uuid(), 'qa-plc0b-stu@example.com', 'authenticated', 'authenticated', '{"pw_signup":true}');
      raise exception 'FAIL 1: password sign-up for a student email';
    exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    if plc.user_id_for_email('qa-plc0b-stu@example.com') <> '00000000-0000-0000-0000-000000000000'::uuid then raise exception 'FAIL 1: sign-up check'; end if;
    if plc.user_id_for_email('qa-plc0b-nobody@example.com') is not null then raise exception 'FAIL 1: free email reported taken'; end if;

    -- 2. claim gate: right roll + code -> ok, code not used up; wrong code counts; membership only for a proven login
    execute 'insert into plc.claim_code (org_id, student_id, code_hash) values ($1, $2, encode(sha256(convert_to($1::text || '':'' || $3, ''UTF8'')), ''hex''))' using o1, sid, v_code;
    j := plc.claim_gate('qa-plc0b-stu@example.com', 'R-001', 'WRONG123');
    if (j ->> 'ok')::boolean then raise exception 'FAIL 2: wrong code passed'; end if;
    execute 'select attempts from plc.claim_code where student_id = $1' into n using sid;
    if n <> 1 then raise exception 'FAIL 2: wrong code not counted'; end if;
    j := plc.claim_gate(' QA-plc0b-stu@example.com', 'r-001', lower(v_code));
    if not (j ->> 'ok')::boolean or j ->> 'state' <> 'none' or (j ->> 'org_id')::uuid <> o1 then raise exception 'FAIL 2: right code %', j; end if;
    execute 'select count(*) from plc.claim_code where student_id = $1 and used_at is null' into n using sid;
    if n <> 1 then raise exception 'FAIL 2: gate used the code'; end if;
    insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at) values (us, 'qa-plc0b-stu@example.com', 'authenticated', 'authenticated', '{}', now());
    if not plc.gate_member(o1, 'qa-plc0b-stu@example.com') then raise exception 'FAIL 2: gate_member'; end if;
    if not exists (select 1 from core.membership m join core.product_access a on a.membership_id = m.id and a.product_code = 'placement'
                   where m.org_id = o1 and m.user_id = us and m.role = 'member' and m.status = 'active') then raise exception 'FAIL 2: membership'; end if;
    if core.login_for_email('qa-plc0b-stu@example.com') is distinct from us then raise exception 'FAIL 2: shared sign-in would not admit the student'; end if;
    -- the member membership gives no office right
    perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
    set local role authenticated;
    if plc.role(o1) is not null or plc.has_role(o1, 'viewer') or plc.my_student(o1) is not null then raise exception 'FAIL 2: member has rights'; end if;
    -- B's claim after sign-in links the record
    j := plc.claim_my_record('R-001', v_code);
    if not (j ->> 'ok')::boolean or plc.my_student(o1) is distinct from sid or plc.role(o1) is not null then raise exception 'FAIL 2: claim after gate %', j; end if;
    if (plc.my_context(o1) ->> 'student_id')::bigint is distinct from sid then raise exception 'FAIL 2: context student'; end if;
    reset role;
    -- an unproven login never gets the membership
    if plc.gate_member(o1, 'qa-plc0b-free@example.com') then raise exception 'FAIL 2: unproven login gated'; end if;
  else raise notice 'NOTE: plc.student not live, claim part skipped'; end if;
  j := plc.invite_gate('rinv_' || repeat('0', 48));
  if (j ->> 'ok')::boolean then raise exception 'FAIL 2: invite gate with no invitation'; end if;

  -- 3. billing and console
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := plc.billing_state(o1);
  if j ->> 'status' <> 'trial' or (j ->> 'is_owner')::boolean is not true or jsonb_array_length(j -> 'plans') < 2 then raise exception 'FAIL 3: billing state %', j; end if;
  perform plc.choose_plan(o1, 'plc_large');
  begin perform plc.console_orgs(); raise exception 'FAIL 3: owner opened the console';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if plc.person_access(o1, uo, 'reset_2step') is null then raise exception 'FAIL 3: own reset allowed'; end if;
  reset role;
  if (select p.code from core.subscription s join core.plan p on p.id = s.plan_id where s.org_id = o1 and s.product_code = 'placement') <> 'plc_large' then raise exception 'FAIL 3: plan'; end if;
  sid := plc._raise_invoice(o1, current_date);
  if sid is null or not exists (select 1 from plc.invoice where id = sid and status = 'open') then raise exception 'FAIL 3: invoice % %', sid, (select count(*) from plc.invoice); end if;
  begin update plc.billing_event set detail = '{}' where org_id = o1; raise exception 'FAIL 3: billing history edited';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- a stranger sees no billing
  insert into auth.users (id, email, aud, role) values (ux, 'qa-plc0b-x@example.com', 'authenticated', 'authenticated');
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from plc.invoice) <> 0 or (select count(*) from plc.billing_event) <> 0 then raise exception 'FAIL 3: stranger reads billing'; end if;
  begin perform plc.billing_state(o1); raise exception 'FAIL 3: stranger billing state';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if has_function_privilege('authenticated', 'plc.claim_gate(text,text,text)', 'execute') or has_function_privilege('authenticated', 'plc.signup_organisation(text,text,text)', 'execute')
     or has_function_privilege('authenticated', 'plc.gate_member(uuid,text)', 'execute') then raise exception 'FAIL 3: service functions open to users'; end if;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0400b OK';
end $$;
