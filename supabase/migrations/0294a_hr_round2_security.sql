-- 0294a (Fable round 2, security): claim cannot be taken back once a run has used it, PUBLIC SECURITY DEFINER helpers closed,
-- offer links only for the HR Head or the person who issued the offer, own-data export waits for the final review, internal
-- applications match on the employee record, suspended people lose access, stale team rows, role grants logged.
begin;

CREATE OR REPLACE FUNCTION hr.unqueue_claim(p_claim bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c hr.claim;
begin
  select * into c from hr.claim where id = p_claim for update;
  if not found or auth.uid() is null or not hr._pay_manage(c.org_id) then raise exception 'You cannot do this'; end if;
  if c.status <> 'queued' then raise exception 'This claim is %, not waiting for payroll', c.status; end if;
  -- 0294: once a payroll run has picked the payment up, the payslip holds the line: it cannot be taken back (a paid claim would queue again)
  if exists (select 1 from hr.one_time_pay o join hr.payroll_run r on r.id = o.run_id
              where o.id = any (c.otp_ids) and r.status <> 'reversed') then
    raise exception 'A payroll run has already picked this up. Reverse that run first, or let it be paid there.'; end if;
  perform set_config('hr.flow_ok', 'on', true);
  delete from hr.one_time_pay where id = any (c.otp_ids);
  perform set_config('hr.flow_ok', 'off', true);
  update hr.claim set status = 'approved', otp_ids = '{}', queued_month = null, queued_by = null, queued_at = null where id = c.id;
end $function$;

CREATE OR REPLACE FUNCTION hr.submit_run(p_run bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r hr.payroll_run; v_blocks integer;
begin
  select * into r from hr.payroll_run where id = p_run for update;
  if not found or auth.uid() is null or not hr._pay_manage(r.org_id) then raise exception 'Only Payroll or the HR Head can submit a run'; end if;
  if r.status <> 'calculated' then raise exception 'Calculate the run first (it is %)', r.status; end if;
  if r.employee_count = 0 then raise exception 'The run has no payslips'; end if;
  -- 0294: a payslip line paid from a one-time payment whose row is gone (or changed) would pay money that is no longer owed
  if coalesce((select sum(abs(l.amount)) from hr.payslip_line l join hr.payslip s on s.id = l.payslip_id where s.run_id = p_run and l.source = 'one_time'), 0)
     <> coalesce((select sum(abs(o.amount)) from hr.one_time_pay o where o.run_id = p_run and o.amount <> 0), 0) then
    raise exception 'A one-time payment in this run was removed or changed after it was calculated. Calculate the run again.'; end if;
  select count(*) into v_blocks from hr._run_checks(p_run) c where c.severity = 'block';
  if v_blocks > 0 then raise exception '% problem(s) must be fixed before the run can be submitted. See the checks.', v_blocks; end if;
  update hr.payroll_run set status = 'submitted', submitted_by = auth.uid(), submitted_at = clock_timestamp() where id = p_run;
  perform hr.log_event(r.org_id, 'change', 'submitted', 'payroll_run', p_run::text, to_char(r.month, 'Mon YYYY'));
end $function$;

revoke execute on function hr.request_private_change(uuid, jsonb) from public, anon;
grant execute on function hr.request_private_change(uuid, jsonb) to authenticated;
revoke execute on function hr.payslip_one_live() from public, anon, authenticated;
revoke execute on function hr.module_gate() from public, anon, authenticated;
revoke execute on function hr._tax_deductions(uuid, bigint, date, text, numeric, numeric, numeric, numeric, numeric) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION hr.create_offer_link(p_offer bigint, p_days integer DEFAULT 7)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o hr.offer; v_exp timestamptz; v_token text;
begin
  select * into o from hr.offer where id = p_offer for update;
  if not found or not (hr.can_edit_records(o.org_id) and (coalesce(hr.has_role(o.org_id, 'hr_head'), false) or o.issued_by is not distinct from auth.uid())) then raise exception 'Only the HR Head or the person who issued this offer can share it'; end if;
  if o.status <> 'issued' then raise exception 'Only an offer that is waiting for the candidate can be shared'; end if;
  if p_days is null or p_days < 1 or p_days > 30 then raise exception 'Choose 1 to 30 days'; end if;
  v_exp := now() + make_interval(days => p_days);
  if o.valid_till is not null then
    v_exp := least(v_exp, ((o.valid_till + 1)::timestamp at time zone 'Asia/Kolkata'));
    if v_exp <= now() then raise exception 'The last date to accept has passed'; end if;
  end if;
  update hr.offer_link set expires_at = now() where offer_id = o.id and used_at is null and expires_at > now();
  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  insert into hr.offer_link (org_id, offer_id, token_hash, expires_at)
  values (o.org_id, o.id, encode(extensions.digest(v_token, 'sha256'), 'hex'), v_exp);
  perform hr.log_event(o.org_id, 'change', 'shared', 'offer', o.id::text, o.number, null, jsonb_build_object('expires_at', v_exp));
  return v_token;
end $function$;

CREATE OR REPLACE FUNCTION hr.revoke_offer_links(p_offer bigint)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o hr.offer; n int;
begin
  select * into o from hr.offer where id = p_offer;
  if not found or not (hr.can_edit_records(o.org_id) and (coalesce(hr.has_role(o.org_id, 'hr_head'), false) or o.issued_by is not distinct from auth.uid())) then raise exception 'You cannot change this offer'; end if;
  update hr.offer_link set expires_at = now() where offer_id = o.id and used_at is null and expires_at > now();
  get diagnostics n = row_count;
  return n;
end $function$;

CREATE OR REPLACE FUNCTION hr.decide_offer(p_offer bigint, p_decision text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o hr.offer;
begin
  select * into o from hr.offer where id = p_offer for update;
  if not found or not (hr.can_edit_records(o.org_id) and (coalesce(hr.has_role(o.org_id, 'hr_head'), false) or o.issued_by is not distinct from auth.uid())) then raise exception 'You cannot change this offer'; end if;
  if p_decision not in ('accepted', 'declined', 'withdrawn') then raise exception 'Choose accepted, declined or withdrawn'; end if;
  if o.status not in ('issued', 'accepted') then raise exception 'This offer is already closed'; end if;
  if p_decision = 'accepted' and o.status = 'accepted' then return; end if;
  if exists (select 1 from hr.application a where a.id = o.application_id and a.stage = 'hired') then raise exception 'This candidate has already been hired'; end if;
  update hr.offer set status = p_decision, decided_on = hr.today() where id = o.id;
  if p_decision = 'declined' then
    update hr.application set stage = 'withdrawn', stage_changed_at = now(), reject_reason = 'Declined the offer' where id = o.application_id;
  elsif p_decision = 'withdrawn' then
    update hr.application set stage = 'selected', stage_changed_at = now() where id = o.application_id;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION hr.employee_data_export(p_employee bigint, p_format text DEFAULT 'json'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e hr.employee; v_self boolean; v_pay boolean; v_out jsonb; v_withheld jsonb := '[]'::jsonb;
begin
  select * into e from hr.employee where id = p_employee;
  if not found then raise exception 'Employee not found'; end if;
  v_self := coalesce(e.id = hr.my_employee(e.org_id), false);
  if not (v_self or hr.can_edit_records(e.org_id)) then raise exception 'You cannot export this person''s data'; end if;
  v_pay := hr.can_see_pay(e.org_id, e.id);
  if not v_pay then v_withheld := jsonb_build_array('payslips', 'loans', 'tax_declarations'); end if;
  v_out := jsonb_build_object(
    'about', jsonb_build_object('organisation', (select c.name from core.organisation c where c.id = e.org_id),
                                'generated_at', now(), 'note', 'Statutory numbers (PAN, bank account, IFSC) appear in masked form. Files such as documents are listed, not included.'),
    'employee', to_jsonb(e) - 'org_id' - 'user_id' - 'photo_key',
    'personal', (select to_jsonb(p) - 'org_id' from hr.employee_private p where p.employee_id = e.id),
    'family', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' order by x.id), '[]') from hr.family_member x where x.employee_id = e.id),
    'qualifications', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' order by x.id), '[]') from hr.qualification x where x.employee_id = e.id),
    'past_employment', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' order by x.id), '[]') from hr.past_employment x where x.employee_id = e.id),
    'service_book', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'created_by' order by x.effective_on, x.id), '[]') from hr.service_event x where x.employee_id = e.id),
    'documents', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'storage_key' - 'uploaded_by' - 'verified_by' order by x.id), '[]') from hr.document x where x.employee_id = e.id),
    'letters', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'issued_by' order by x.id), '[]') from hr.letter x where x.employee_id = e.id),
    'leave_requests', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'decided_by' order by x.id), '[]') from hr.leave_request x where x.employee_id = e.id),
    'leave_ledger', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'created_by' order by x.id), '[]') from hr.leave_ledger x where x.employee_id = e.id),
    'attendance', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'updated_by' order by x.day), '[]') from hr.attendance x where x.employee_id = e.id and x.day >= hr.today() - 800),
    'training', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'certificate_key' - 'created_by' - 'verified_by' order by x.id), '[]') from hr.training x where x.employee_id = e.id),
    'appraisals', (select coalesce(jsonb_agg(jsonb_build_object('cycle_id', x.cycle_id, 'status', x.status, 'self_rating', x.self_rating, 'self_comment', x.self_comment,
                     'final_rating', case when x.status = 'final' then x.final_rating end, 'final_comment', case when x.status = 'final' then x.final_comment end) order by x.id), '[]') from hr.review x where x.employee_id = e.id),
    'claims', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'l1_by' - 'l2_by' - 'rejected_by' - 'queued_by' - 'otp_ids' order by x.id), '[]') from hr.claim x where x.employee_id = e.id),
    'payslips', case when v_pay then (select coalesce(jsonb_agg(jsonb_build_object('month', x.month, 'gross', x.gross_pay, 'deductions', x.total_deduction, 'net', x.net_pay, 'paid_days', x.paid_days) order by x.month), '[]')
                                        from hr.payslip x where x.employee_id = e.id) end,
    'loans', case when v_pay then (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'requested_by' - 'sanctioned_by' order by x.id), '[]') from hr.loan x where x.employee_id = e.id) end,
    'tax_declarations', case when v_pay then (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' order by x.id), '[]') from hr.tax_declaration x where x.employee_id = e.id) end,
    'who_opened_private_details', (select coalesce(jsonb_agg(jsonb_build_object('what', x.what, 'at', x.at) order by x.id desc), '[]')
                                    from (select * from hr.private_access_log where employee_id = e.id order by id desc limit 200) x),
    'withheld', v_withheld);
  perform hr.log_event(e.org_id, 'export', 'exported', 'employee_data', e.id::text, e.full_name, null,
                       jsonb_build_object('format', left(coalesce(p_format, 'json'), 8), 'by', case when v_self then 'the person' else 'HR' end));
  return v_out;
end $function$;

CREATE OR REPLACE FUNCTION hr._challan_ok(p_org uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (auth.uid() is null and session_user <> 'authenticator') or (auth.uid() is not null and coalesce(hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head') or hr.has_role(p_org, 'accounts'), false))
$function$;

CREATE OR REPLACE FUNCTION hr._stat_write_ok(p_org uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (auth.uid() is null and session_user <> 'authenticator') or (auth.uid() is not null and coalesce(hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head'), false))
$function$;

CREATE OR REPLACE FUNCTION hr._hr_users(p_org uuid)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select g.user_id from hr.role_grant g where g.org_id = p_org and g.role in ('hr_head', 'hr_exec')
  union
  select t.user_id from hr.team t where t.org_id = p_org
    and exists (select 1 from core.membership m where m.org_id = t.org_id and m.user_id = t.user_id and m.status = 'active')
$function$;

CREATE OR REPLACE FUNCTION hr.who_to_contact(p_org uuid)
 RETURNS TABLE(role text, name text, email text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select x.role, coalesce(e.full_name, nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, coalesce(e.email, u.email)::text
  from (select g.user_id, case g.role when 'hr_head' then 'HR Head' when 'hr_exec' then 'HR' else 'Payroll' end as role,
               case g.role when 'hr_head' then 1 when 'hr_exec' then 2 else 3 end as o
        from hr.role_grant g where g.org_id = p_org and g.role in ('hr_head', 'hr_exec', 'payroll')
        union
        select t.user_id, 'HR Head', 1 from hr.team t where t.org_id = p_org
          and exists (select 1 from core.membership m where m.org_id = t.org_id and m.user_id = t.user_id and m.status = 'active')) x
  join auth.users u on u.id = x.user_id
  left join hr.employee e on e.org_id = p_org and e.user_id = x.user_id
  where p_org in (select hr.my_orgs())
  order by x.o, 2 limit 30
$function$;

alter table hr.applicant add column if not exists employee_id bigint references hr.employee(id) on delete set null;
create unique index if not exists applicant_internal_employee on hr.applicant (org_id, employee_id) where employee_id is not null;
update hr.applicant a set employee_id = e.id from hr.employee e
 where a.source = 'internal' and a.employee_id is null and e.org_id = a.org_id and lower(coalesce(nullif(btrim(e.email), ''), nullif(btrim(e.personal_email), ''))) = lower(a.email)
   and (select count(*) from hr.employee e2 where e2.org_id = a.org_id and lower(coalesce(nullif(btrim(e2.email), ''), nullif(btrim(e2.personal_email), ''))) = lower(a.email)) = 1;

CREATE OR REPLACE FUNCTION hr.apply_internal(p_opening bigint, p_cover text DEFAULT NULL::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare op hr.opening; e hr.employee; v_emp bigint; v_email text; v_ap bigint; v_app bigint;
begin
  select * into op from hr.opening where id = p_opening;
  if not found or op.status <> 'open' or (op.closes_on is not null and op.closes_on < hr.today()) then raise exception 'This post is not open'; end if;
  v_emp := hr.my_employee(op.org_id);
  if v_emp is null then raise exception 'Only current employees can apply here'; end if;
  if not hr.module_on(op.org_id, 'recruitment') then raise exception 'Recruitment is not part of this organisation''s plan'; end if;
  if char_length(coalesce(p_cover, '')) > 2000 then raise exception 'The note is too long'; end if;
  select * into e from hr.employee where id = v_emp;
  v_email := hr._my_email(op.org_id);
  if v_email is null then raise exception 'Add your email address in My profile before applying'; end if;
  select id into v_ap from hr.applicant where org_id = op.org_id and employee_id = v_emp;
  if v_ap is null then
    insert into hr.applicant (org_id, employee_id, full_name, email, phone, source, consent_at, consent_text)
    values (op.org_id, v_emp, left(btrim(e.full_name), 150), v_email, left(nullif(btrim(e.phone), ''), 20), 'internal', now(),
            'Internal application by a current employee. The details are taken from the employee record.')
    returning id into v_ap;
  end if;
  begin
    insert into hr.application (org_id, opening_id, applicant_id, cover_note)
    values (op.org_id, op.id, v_ap, nullif(btrim(p_cover), '')) returning id into v_app;
  exception when unique_violation then
    raise exception 'You have already applied for this post';
  end;
  return v_app;
end $function$;

CREATE OR REPLACE FUNCTION hr.internal_openings(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_email text; v_emp bigint := hr.my_employee(p_org);
begin
  if hr.my_employee(p_org) is null or not hr.module_on(p_org, 'recruitment') then return '[]'::jsonb; end if;
  v_email := hr._my_email(p_org);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', op.id, 'title', op.title, 'department', d.name, 'location', l.name, 'type', op.employment_type,
        'closes_on', op.closes_on, 'description', op.description, 'requirements', op.requirements, 'public', op.is_public,
        'my_stage', (select a.stage from hr.application a join hr.applicant ap on ap.id = a.applicant_id
                      where a.opening_id = op.id and v_emp is not null and ap.employee_id = v_emp)) order by op.created_at desc)
      from hr.opening op
      left join hr.department d on d.org_id = op.org_id and d.id = op.department_id
      left join hr.location l on l.org_id = op.org_id and l.id = op.location_id
     where op.org_id = p_org and op.status = 'open' and (op.closes_on is null or op.closes_on >= hr.today())), '[]'::jsonb);
end $function$;

CREATE OR REPLACE FUNCTION hr.my_employee(p_org uuid)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select e.id from hr.employee e
  where e.org_id = p_org and e.user_id = auth.uid() and e.status <> 'left'
    and hr.subscribed(p_org)
    and not exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'suspended')
  limit 1
$function$;

CREATE OR REPLACE FUNCTION hr.grant_role(p_org uuid, p_email text, p_role text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_user uuid; v_member uuid;
begin
  if p_role not in ('hr_head', 'hr_exec', 'payroll', 'accounts') then raise exception 'Unknown role'; end if;
  if not (hr.has_role(p_org, 'owner') or (hr.has_role(p_org, 'hr_head') and p_role <> 'hr_head')) then
    raise exception 'Only the account owner can make an HR Head; HR Heads give the other roles';
  end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email));
  if v_user is null then return; end if;
  insert into core.membership (org_id, user_id) values (p_org, v_user)
    on conflict (org_id, user_id) do nothing;
  select m.id into v_member from core.membership m where m.org_id = p_org and m.user_id = v_user;
  update core.membership set status = 'active' where id = v_member and status = 'invited';
  insert into core.product_access (membership_id, product_code) values (v_member, 'hr') on conflict do nothing;
  insert into hr.role_grant (org_id, user_id, role, granted_by) values (p_org, v_user, p_role, auth.uid()) on conflict do nothing;
  perform hr.log_event(p_org, 'change', case when v_user = auth.uid() then 'granted_self' else 'granted' end, 'role_grant', v_user::text,
    case when v_user = auth.uid() then 'The caller gave themselves ' || p_role else 'Role ' || p_role || ' given' end, null,
    jsonb_build_object('role', p_role, 'to_self', v_user = auth.uid()));
end $function$;

commit;
