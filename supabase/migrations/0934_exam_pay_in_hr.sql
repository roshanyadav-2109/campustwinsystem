-- 0934 Exam pay moves to Eternity HR (owner, 10 Dec 2026). The exam cell stays in CampusTwin and records DUTIES only;
-- rates, amounts, approval and payment live in HR; Finance gets the accounting record through the existing HR -> Finance link.
--
-- CampusTwin (exam cell, no money any more)
--   exam._duty_counts(session)          per person: invigilation by role, scripts evaluated, papers set, papers moderated
--   public.exam_duty_summary(session)   the exam cell's duty statement (counts only; replaces exam_remuneration)
--   public.exam_duties_send_hr(session) the Controller of Examinations (or a deputy) certifies the duties once the last paper
--                                       is over: event exam.duties_sent (link campustwin_hr_exam_pay). Can be sent again; HR
--                                       updates what it has not approved yet and flags changes to what it has.
--   public.exam_duties_hr_status(...)   link on?, campus linked?, last sent, and HR's progress (counts, no amounts)
--   Removed: exam.exam_rate, exam.exam_remuneration_paid (both empty on live; rows, if any, are carried over / kept renamed),
--            public.exam_remuneration, public.mark_remuneration_paid, public.set_exam_rates.
-- HR
--   hr.exam_pay_setting / hr.exam_pay_rate   per HR organisation: paid with the next payroll run (default) or as a separate
--                                            payout; one rate per duty type
--   hr.exam_pay_batch / hr.exam_pay_item     what each campus sent, per exam; items matched to employees only through
--                                            core.link_staff (confirmed staff links); campus -> HR organisation only through a
--                                            confirmed core.campus_link (no name matching)
--   Approval: Payroll or the HR Head (not their own pay). Payroll mode: an "Exam duty pay" (EXAM_PAY) one-time earning in the
--   next open payroll month, so payslip, TDS and the existing payroll -> Finance posting carry it. Separate mode: "Mark paid"
--   records a payout and emits hr.exam_payout_paid; Finance (link hr_finance_payroll) posts Dr exam duty pay / Cr salary bank.
--   hr.my_exam_pay: a teacher's own "Exam duties and pay" in HR self-service.
-- Edition: the link is off until an institution switches it on (all editions; schools usually leave it off).
-- Self-test: scripts/test-0934.sql. Idempotent.
begin;

select core.link_register('campustwin_hr_exam_pay', 'campustwin', 'hr', 'Exam duties to HR pay',
  'The exam cell records duties (invigilation, scripts evaluated, papers set and moderated) and sends them to HR once the exam is over. HR sets the rates, approves and pays them with payroll or as a separate payout; Finance gets the record through "Payroll into Finance". Usually off for schools.',
  '{}'::jsonb, 45::smallint);

-- ============================================================ HR tables
create table if not exists hr.exam_pay_setting (
  org_id     uuid primary key references core.organisation(id) on delete cascade,
  pay_mode   text not null default 'payroll' check (pay_mode in ('payroll', 'separate')),
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);
create table if not exists hr.exam_pay_rate (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  duty_type  text not null check (duty_type in ('invigilation', 'chief', 'squad', 'relieving', 'evaluation', 'paper_setting', 'moderation')),
  amount     numeric(10,2) not null check (amount >= 0 and amount <= 100000),
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (org_id, duty_type)
);
create table if not exists hr.exam_pay_batch (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  campus_id     bigint not null,            -- the CampusTwin campus (no foreign key: HR also stands alone)
  campus_name   text not null,
  session_ref   bigint not null,            -- the CampusTwin exam
  session_name  text not null,
  first_paper   date,
  last_paper    date,
  sent_by_email text,
  last_event_id bigint,
  received_at   timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (org_id, campus_id, session_ref)
);
create table if not exists hr.exam_payout (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  batch_id   bigint not null references hr.exam_pay_batch(id) on delete cascade,
  paid_on    date not null,
  reference  text check (reference is null or char_length(reference) <= 80),
  amount     numeric(14,2) not null check (amount > 0),
  items      integer not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists exam_payout_batch on hr.exam_payout (batch_id);
create table if not exists hr.exam_pay_item (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  batch_id     bigint not null references hr.exam_pay_batch(id) on delete cascade,
  staff_ref    bigint not null,             -- the CampusTwin staff record
  employee_id  bigint,                      -- null until the person is matched to an HR employee
  person_name  text not null,
  person_code  text,
  duty_type    text not null check (duty_type in ('invigilation', 'chief', 'squad', 'relieving', 'evaluation', 'paper_setting', 'moderation')),
  qty          numeric(10,2) not null check (qty >= 0),
  latest_qty   numeric(10,2) not null check (latest_qty >= 0),   -- what CampusTwin sent last (differs from qty once approved)
  status       text not null default 'pending' check (status in ('pending', 'approved', 'paid')),
  unit_rate    numeric(10,2),
  amount       numeric(12,2),
  approved_by  uuid,
  approved_at  timestamptz,
  pay_month    date,
  one_time_id  bigint references hr.one_time_pay(id) on delete set null,
  payout_id    bigint references hr.exam_payout(id),
  unique (batch_id, staff_ref, duty_type),
  foreign key (org_id, employee_id) references hr.employee(org_id, id) on delete set null (employee_id)
);
create index if not exists exam_pay_item_emp on hr.exam_pay_item (org_id, employee_id) where employee_id is not null;
create index if not exists exam_pay_item_otp on hr.exam_pay_item (one_time_id) where one_time_id is not null;
create index if not exists exam_pay_item_payout on hr.exam_pay_item (payout_id) where payout_id is not null;

do $r$
declare t text;
begin
  foreach t in array array['exam_pay_setting', 'exam_pay_rate', 'exam_pay_batch', 'exam_payout', 'exam_pay_item'] loop
    execute format('alter table hr.%I enable row level security', t);
    execute format('drop policy if exists org_scope on hr.%I', t);
    execute format('create policy org_scope on hr.%I as restrictive for all to authenticated using (org_id in (select hr.my_orgs())) with check (org_id in (select hr.my_orgs()))', t);
    execute format('revoke all on hr.%I from public, anon, authenticated', t);
    execute format('grant all on hr.%I to service_role', t);
  end loop;
end $r$;

-- ============================================================ CampusTwin: duty counts, no money
create table if not exists exam.exam_duty_hr_send (
  session_id      bigint primary key references exam.exam_session(id) on delete cascade,
  school_id       bigint not null references public.school(id) on delete cascade,
  sends           integer not null default 0,
  last_sent_at    timestamptz,
  last_sent_by    uuid,
  last_sent_email text,
  last_event_id   bigint
);
alter table exam.exam_duty_hr_send enable row level security;
drop policy if exists tenant_isolation on exam.exam_duty_hr_send;
create policy tenant_isolation on exam.exam_duty_hr_send as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
revoke all on exam.exam_duty_hr_send from public, anon, authenticated;
grant all on exam.exam_duty_hr_send to service_role;

-- every duty of an exam, per person and duty type (no access check: internal)
create or replace function exam._duty_counts(p_session bigint)
returns table (staff_id bigint, duty_type text, n integer)
language sql stable security definer set search_path = '' as $f$
  select x.sid, x.dt, sum(x.c)::int from (
    select d.staff_id sid, case d.role when 'invigilator' then 'invigilation' else d.role end dt, 1 c
      from exam.exam_duty d where d.session_id = p_session
    union all
    select s.evaluator_id, 'evaluation', 1 from exam.exam_script s join exam.exam_paper p on p.id = s.paper_id
     where p.session_id = p_session and s.evaluator_id is not null and not s.is_absent and s.status in ('marked', 'decoded')
    union all
    select q.setter_id, 'paper_setting', 1 from exam.question_paper q join exam.exam_paper p on p.id = q.paper_id
     where p.session_id = p_session and q.status in ('submitted', 'approved')
    union all
    select q.moderator_id, 'moderation', 1 from exam.question_paper q join exam.exam_paper p on p.id = q.paper_id
     where p.session_id = p_session and q.moderator_id is not null and q.status = 'approved'
  ) x
  where x.dt in ('invigilation', 'chief', 'squad', 'relieving', 'evaluation', 'paper_setting', 'moderation')
  group by x.sid, x.dt
$f$;

create or replace function public.exam_duty_summary(p_session bigint)
returns table (staff_id bigint, staff_name text, employee_code text, invigilation integer, chief integer, squad integer, relieving integer,
               scripts integer, papers_set integer, papers_moderated integer)
language sql stable security definer set search_path = '' as $f$
  select st.id, st.full_name, st.employee_code,
    coalesce(sum(c.n) filter (where c.duty_type = 'invigilation'), 0)::int, coalesce(sum(c.n) filter (where c.duty_type = 'chief'), 0)::int,
    coalesce(sum(c.n) filter (where c.duty_type = 'squad'), 0)::int, coalesce(sum(c.n) filter (where c.duty_type = 'relieving'), 0)::int,
    coalesce(sum(c.n) filter (where c.duty_type = 'evaluation'), 0)::int, coalesce(sum(c.n) filter (where c.duty_type = 'paper_setting'), 0)::int,
    coalesce(sum(c.n) filter (where c.duty_type = 'moderation'), 0)::int
  from exam._duty_counts(p_session) c join public.staff st on st.id = c.staff_id
  where (select app.is_exams())
    and exists (select 1 from exam.exam_session es where es.id = p_session and es.school_id = (select public.current_school_id()))
    and st.school_id = (select public.current_school_id())
  group by st.id, st.full_name, st.employee_code
  order by st.full_name
$f$;

-- what HR reads for one exam (internal: the HR handler calls it)
create or replace function exam.link_duties(p_school bigint, p_session bigint) returns jsonb
language sql stable security definer set search_path = '' as $f$
  select jsonb_build_object('campus_name', s.name, 'session_name', es.name,
    'first_paper', (select min(p.exam_date) from exam.exam_paper p where p.session_id = es.id),
    'last_paper', (select max(p.exam_date) from exam.exam_paper p where p.session_id = es.id),
    'sent_by', (select h.last_sent_email from exam.exam_duty_hr_send h where h.session_id = es.id),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('staff_id', c.staff_id, 'name', st.full_name, 'code', st.employee_code,
                                                          'duty_type', c.duty_type, 'qty', c.n) order by st.full_name, c.duty_type)
                        from exam._duty_counts(es.id) c join public.staff st on st.id = c.staff_id and st.school_id = es.school_id), '[]'::jsonb))
  from exam.exam_session es join public.school s on s.id = es.school_id
  where es.id = p_session and es.school_id = p_school
$f$;

create or replace function public.exam_duties_send_hr(p_session bigint) returns text
language plpgsql security definer set search_path = '' as $f$
declare v_school bigint := public.current_school_id(); v_acc uuid; v_hr uuid; v_last date; v_end time; v_lines int; v_no int; v_ev bigint;
        v_today date := (now() at time zone 'Asia/Kolkata')::date; v_now time := (now() at time zone 'Asia/Kolkata')::time;
begin
  if auth.uid() is null or not app.is_exams_lead() then raise exception 'Only the Controller of Examinations (or a deputy) can send duties to HR'; end if;
  if not exists (select 1 from exam.exam_session where id = p_session and school_id = v_school) then raise exception 'Unknown exam'; end if;
  v_acc := core.account_of_school(v_school);
  if v_acc is null or not core.link_on(v_acc, 'campustwin_hr_exam_pay') then
    raise exception 'Switch on "Exam duties to HR pay" in Settings > Linked products first'; end if;
  v_hr := core.campus_org_pref(v_acc, 'hr', v_school);
  if v_hr is null then raise exception 'Link this campus to its HR organisation in Settings > Campus links first'; end if;
  select max(exam_date) into v_last from exam.exam_paper where session_id = p_session;
  if v_last is null then raise exception 'This exam has no papers'; end if;
  select max(ends_at) into v_end from exam.exam_paper where session_id = p_session and exam_date = v_last;
  if v_last > v_today or (v_last = v_today and coalesce(v_end, time '23:59') > v_now) then
    raise exception 'Send the duties once the last paper is over (%)', to_char(v_last, 'DD Mon YYYY'); end if;
  select count(*) into v_lines from exam._duty_counts(p_session);
  if v_lines = 0 then raise exception 'No duties, papers set or scripts evaluated in this exam yet'; end if;
  insert into exam.exam_duty_hr_send (session_id, school_id) values (p_session, v_school) on conflict (session_id) do nothing;
  update exam.exam_duty_hr_send set sends = sends + 1, last_sent_at = now(), last_sent_by = auth.uid(),
         last_sent_email = (select u.email from auth.users u where u.id = auth.uid())
   where session_id = p_session returning sends into v_no;
  v_ev := core.emit_link_event_school(v_school, 'campustwin', 'exam.duties_sent', jsonb_build_object('session_id', p_session),
                                      'exam.duties_sent:' || p_session || ':' || v_no);
  if v_ev is null then raise exception 'HR could not be reached for this campus. Check Settings > Linked products'; end if;
  update exam.exam_duty_hr_send set last_event_id = v_ev where session_id = p_session;
  return 'Sent ' || v_lines || ' duty lines to HR. HR sees them within a minute.';
end $f$;

-- ============================================================ HR helpers
create or replace function hr._exam_duty_label(p_type text) returns text
language sql immutable set search_path = '' as $f$
  select case p_type when 'invigilation' then 'Invigilation' when 'chief' then 'Chief superintendent' when 'squad' then 'Squad duty'
    when 'relieving' then 'Relieving duty' when 'evaluation' then 'Scripts evaluated' when 'paper_setting' then 'Papers set'
    when 'moderation' then 'Papers moderated' else p_type end
$f$;

-- unmatched | pending | approved (to pay) | in_payroll | paid | nil (approved at rate 0)
create or replace function hr._exam_pay_state(p_status text, p_employee bigint, p_one_time bigint, p_amount numeric) returns text
language sql stable set search_path = '' as $f$
  select case
    when p_status = 'paid' then 'paid'
    when p_status = 'pending' and p_employee is null then 'unmatched'
    when p_status = 'pending' then 'pending'
    when coalesce(p_amount, 0) = 0 then 'nil'
    when p_one_time is null then 'approved'
    else coalesce((select case r.status when 'paid' then 'paid' else 'in_payroll' end
                     from hr.one_time_pay o join hr.payroll_run r on r.id = o.run_id
                    where o.id = p_one_time and r.status <> 'reversed'), 'approved') end
$f$;

-- the first month whose payroll is not yet submitted, approved or paid (approved exam pay waits there)
create or replace function hr._exam_pay_month(p_org uuid) returns date
language plpgsql stable security definer set search_path = '' as $f$
declare v date := date_trunc('month', hr.today())::date; i int;
begin
  for i in 1 .. 24 loop
    exit when not exists (select 1 from hr.payroll_run r where r.org_id = p_org and r.month = v and r.status in ('submitted', 'approved', 'paid'));
    v := (v + interval '1 month')::date;
  end loop;
  return v;
end $f$;

create or replace function hr._exam_campus_ok(p_org uuid, p_campus bigint) returns boolean
language sql stable security definer set search_path = '' as $f$
  select p_org <> all (hr._campus_limited()) or (p_org::text || ':' || p_campus) = any (hr._campus_keys())
$f$;

-- ============================================================ HR handler: duties arrive from CampusTwin
create or replace function hr.link_exam_duties(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare v_school bigint := p_event.school_id; v_ses bigint := (p_event.payload ->> 'session_id')::bigint; v_org uuid; d jsonb; v_batch bigint; v_n int;
begin
  if v_school is null or v_ses is null then return jsonb_build_object('skipped', 'no campus or exam'); end if;
  v_org := core.campus_org_pref(p_event.account_id, 'hr', v_school);
  if v_org is null then
    raise exception 'This campus is not linked to an HR organisation. Link it in Settings > Campus links, then press Retry.'; end if;
  d := exam.link_duties(v_school, v_ses);
  if d is null then return jsonb_build_object('skipped', 'exam not found'); end if;
  insert into hr.exam_pay_batch as b (org_id, campus_id, campus_name, session_ref, session_name, first_paper, last_paper, sent_by_email, last_event_id)
  values (v_org, v_school, left(d ->> 'campus_name', 200), v_ses, left(d ->> 'session_name', 200), (d ->> 'first_paper')::date,
          (d ->> 'last_paper')::date, d ->> 'sent_by', p_event.id)
  on conflict (org_id, campus_id, session_ref) do update
    set campus_name = excluded.campus_name, session_name = excluded.session_name, first_paper = excluded.first_paper,
        last_paper = excluded.last_paper, sent_by_email = excluded.sent_by_email, last_event_id = excluded.last_event_id, updated_at = now()
  returning b.id into v_batch;

  with r as (
    select (x ->> 'staff_id')::bigint sid, left(x ->> 'name', 200) nm, left(x ->> 'code', 40) cd, x ->> 'duty_type' dt, (x ->> 'qty')::numeric q
      from jsonb_array_elements(d -> 'rows') x),
  m as (
    select r.*, (select ls.employee_id from core.link_staff ls join hr.employee e on e.org_id = v_org and e.id = ls.employee_id
                  where ls.staff_id = r.sid and ls.hr_org = v_org) emp from r)
  insert into hr.exam_pay_item as it (org_id, batch_id, staff_ref, employee_id, person_name, person_code, duty_type, qty, latest_qty)
  select v_org, v_batch, m.sid, m.emp, coalesce(m.nm, 'Staff ' || m.sid), m.cd, m.dt, m.q, m.q from m
  on conflict (batch_id, staff_ref, duty_type) do update
    set latest_qty = excluded.latest_qty,
        qty = case when it.status = 'pending' then excluded.qty else it.qty end,
        employee_id = case when it.status = 'pending' then coalesce(excluded.employee_id, it.employee_id) else it.employee_id end,
        person_name = excluded.person_name, person_code = excluded.person_code;
  get diagnostics v_n = row_count;
  -- lines CampusTwin no longer has: dropped while waiting, flagged (0) once approved
  delete from hr.exam_pay_item i where i.batch_id = v_batch and i.status = 'pending'
     and not exists (select 1 from jsonb_array_elements(d -> 'rows') x where (x ->> 'staff_id')::bigint = i.staff_ref and x ->> 'duty_type' = i.duty_type);
  update hr.exam_pay_item i set latest_qty = 0 where i.batch_id = v_batch and i.status <> 'pending' and i.latest_qty <> 0
     and not exists (select 1 from jsonb_array_elements(d -> 'rows') x where (x ->> 'staff_id')::bigint = i.staff_ref and x ->> 'duty_type' = i.duty_type);
  return jsonb_build_object('batch', v_batch, 'lines', v_n);
end $f$;

-- ============================================================ HR screens
create or replace function hr.exam_pay_settings(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
begin
  if auth.uid() is null or not (hr._pay_view(p_org) or hr.has_role(p_org, 'owner')) then raise exception 'Only payroll can see exam pay'; end if;
  return jsonb_build_object(
    'mode', coalesce((select s.pay_mode from hr.exam_pay_setting s where s.org_id = p_org), 'payroll'),
    'rates', coalesce((select jsonb_object_agg(r.duty_type, r.amount) from hr.exam_pay_rate r where r.org_id = p_org), '{}'::jsonb),
    'link_on', core.link_on_org(p_org, 'campustwin_hr_exam_pay'),
    'finance_on', core.link_on_org(p_org, 'hr_finance_payroll'),
    'next_month', hr._exam_pay_month(p_org),
    'can_manage', hr._pay_manage(p_org));
end $f$;

create or replace function hr.exam_pay_save(p_org uuid, p_mode text, p_rates jsonb) returns void
language plpgsql security definer set search_path = '' as $f$
declare k text; v text;
begin
  if auth.uid() is null or not hr._pay_manage(p_org) then raise exception 'Only Payroll or the HR Head can change exam pay'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  if coalesce(p_mode, '') not in ('payroll', 'separate') then raise exception 'Choose how exam pay is paid'; end if;
  if p_rates is null or jsonb_typeof(p_rates) <> 'object' then raise exception 'Rates must be a set of amounts'; end if;
  for k, v in select x.key, btrim(x.value) from jsonb_each_text(p_rates) x loop
    if k not in ('invigilation', 'chief', 'squad', 'relieving', 'evaluation', 'paper_setting', 'moderation') then raise exception 'Unknown duty %', k; end if;
    if v <> '' and (v !~ '^\d{1,6}(\.\d{1,2})?$' or v::numeric > 100000) then raise exception 'The rate for % must be an amount in rupees', hr._exam_duty_label(k); end if;
  end loop;
  insert into hr.exam_pay_setting (org_id, pay_mode, updated_by, updated_at) values (p_org, p_mode, auth.uid(), now())
  on conflict (org_id) do update set pay_mode = excluded.pay_mode, updated_by = excluded.updated_by, updated_at = now();
  delete from hr.exam_pay_rate r where r.org_id = p_org and btrim(coalesce(p_rates ->> r.duty_type, '')) = '';
  insert into hr.exam_pay_rate (org_id, duty_type, amount, updated_by, updated_at)
  select p_org, x.key, btrim(x.value)::numeric, auth.uid(), now() from jsonb_each_text(p_rates) x where btrim(x.value) <> ''
  on conflict (org_id, duty_type) do update set amount = excluded.amount, updated_by = excluded.updated_by, updated_at = now();
  perform hr.log_event(p_org, 'change', 'updated', 'exam_pay', p_org::text, 'Exam pay rates', null, jsonb_build_object('mode', p_mode, 'rates', p_rates));
end $f$;

create or replace function hr.exam_pay_batches(p_org uuid)
returns table (id bigint, campus_name text, session_name text, first_paper date, last_paper date, received_at timestamptz, people integer,
               unmatched integer, pending integer, approved integer, in_payroll integer, paid integer, amount_approved numeric, amount_paid numeric)
language plpgsql stable security definer set search_path = '' as $f$
begin
  if auth.uid() is null or not hr._pay_view(p_org) then raise exception 'Only payroll can see exam pay'; end if;
  return query
  select b.id, b.campus_name, b.session_name, b.first_paper, b.last_paper, b.received_at,
         count(distinct i.staff_ref)::int,
         count(*) filter (where s.st = 'unmatched')::int, count(*) filter (where s.st = 'pending')::int,
         count(*) filter (where s.st = 'approved')::int, count(*) filter (where s.st = 'in_payroll')::int,
         count(*) filter (where s.st in ('paid', 'nil'))::int,
         coalesce(sum(i.amount) filter (where s.st in ('approved', 'in_payroll')), 0), coalesce(sum(i.amount) filter (where s.st = 'paid'), 0)
    from hr.exam_pay_batch b
    left join hr.exam_pay_item i on i.batch_id = b.id
    left join lateral (select case when i.id is not null then hr._exam_pay_state(i.status, i.employee_id, i.one_time_id, i.amount) end st) s on true
   where b.org_id = p_org and hr._exam_campus_ok(p_org, b.campus_id)
   group by b.id
   order by coalesce(b.last_paper, b.received_at::date) desc, b.id desc
   limit 200;
end $f$;

create or replace function hr.exam_pay_items(p_org uuid, p_batch bigint)
returns table (id bigint, employee_id bigint, person_name text, person_code text, duty_type text, duty_label text, qty numeric, latest_qty numeric,
               rate numeric, amount numeric, state text, pay_month date, paid_on date, reference text, is_me boolean)
language plpgsql stable security definer set search_path = '' as $f$
begin
  if auth.uid() is null or not hr._pay_view(p_org) then raise exception 'Only payroll can see exam pay'; end if;
  if not exists (select 1 from hr.exam_pay_batch b where b.id = p_batch and b.org_id = p_org and hr._exam_campus_ok(p_org, b.campus_id)) then
    raise exception 'Exam not found'; end if;
  return query
  select i.id, coalesce(i.employee_id, (select ls.employee_id from core.link_staff ls join hr.employee e on e.org_id = p_org and e.id = ls.employee_id
                                          where ls.staff_id = i.staff_ref and ls.hr_org = p_org)),
         i.person_name, i.person_code, i.duty_type, hr._exam_duty_label(i.duty_type), i.qty, i.latest_qty,
         coalesce(i.unit_rate, r.amount), coalesce(i.amount, round(i.qty * r.amount)),
         hr._exam_pay_state(i.status, coalesce(i.employee_id, (select ls.employee_id from core.link_staff ls where ls.staff_id = i.staff_ref and ls.hr_org = p_org)), i.one_time_id, i.amount),
         i.pay_month, po.paid_on, po.reference, coalesce(hr._is_me(p_org, i.employee_id), false)
    from hr.exam_pay_item i
    left join hr.exam_pay_rate r on r.org_id = p_org and r.duty_type = i.duty_type
    left join hr.exam_payout po on po.id = i.payout_id
   where i.org_id = p_org and i.batch_id = p_batch
   order by i.person_name, i.staff_ref, i.duty_type;
end $f$;

create or replace function hr.exam_pay_approve(p_org uuid, p_items bigint[]) returns integer
language plpgsql security definer set search_path = '' as $f$
declare v_mode text; v_comp bigint; v_month date; v_n int := 0; it record; v_rate numeric; v_amt numeric; v_otp bigint;
begin
  if auth.uid() is null or not hr._pay_manage(p_org) then raise exception 'Only Payroll or the HR Head can approve exam pay'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  v_mode := coalesce((select s.pay_mode from hr.exam_pay_setting s where s.org_id = p_org), 'payroll');
  -- people matched in HR since the duties arrived
  update hr.exam_pay_item i set employee_id = ls.employee_id
    from core.link_staff ls
   where i.id = any (p_items) and i.org_id = p_org and i.status = 'pending' and i.employee_id is null
     and ls.staff_id = i.staff_ref and ls.hr_org = p_org and exists (select 1 from hr.employee e where e.org_id = p_org and e.id = ls.employee_id);
  if v_mode = 'payroll' then
    v_comp := hr._sys_component(p_org, 'EXAM_PAY', 'Exam duty pay', 'earning', true);
    v_month := hr._exam_pay_month(p_org);
  end if;
  for it in
    select i.id, i.employee_id, i.person_name, i.duty_type, i.status, i.qty, i.latest_qty, b.session_name
      from hr.exam_pay_item i join hr.exam_pay_batch b on b.id = i.batch_id
     where i.id = any (p_items) and i.org_id = p_org and hr._exam_campus_ok(p_org, b.campus_id)
       and (i.status = 'pending'
            or (v_mode = 'payroll' and i.status = 'approved' and i.one_time_id is null and i.payout_id is null and coalesce(i.amount, 0) > 0))
     order by i.id
     for update of i
  loop
    if it.employee_id is null then
      raise exception '% is not matched to an HR employee yet. Link them in Employees (CampusTwin staff), then approve.', it.person_name; end if;
    if hr._is_me(p_org, it.employee_id) then
      raise exception 'You cannot approve your own exam pay. Ask another person in payroll or the HR Head.'; end if;
    select r.amount into v_rate from hr.exam_pay_rate r where r.org_id = p_org and r.duty_type = it.duty_type;
    if v_rate is null then raise exception 'Set the rate for "%" first', hr._exam_duty_label(it.duty_type); end if;
    v_amt := round(it.qty * v_rate);
    v_otp := null;
    if v_mode = 'payroll' and v_amt > 0 then
      insert into hr.one_time_pay (org_id, employee_id, month, component_id, qty, unit_amount, note)
      values (p_org, it.employee_id, v_month, v_comp, it.qty, v_rate, left(it.session_name || ': ' || hr._exam_duty_label(it.duty_type), 200))
      returning id into v_otp;
    end if;
    update hr.exam_pay_item set status = 'approved', unit_rate = v_rate, amount = v_amt, approved_by = auth.uid(), approved_at = now(),
           pay_month = case when v_otp is not null then v_month end, one_time_id = v_otp
     where id = it.id;
    v_n := v_n + 1;
  end loop;
  if v_n > 0 then
    perform hr.log_event(p_org, 'change', 'approved', 'exam_pay', array_to_string(p_items, ','), 'Exam pay approved', null,
                         jsonb_build_object('items', v_n, 'mode', v_mode, 'month', v_month));
  end if;
  return v_n;
end $f$;

create or replace function hr.exam_pay_unapprove(p_org uuid, p_items bigint[]) returns integer
language plpgsql security definer set search_path = '' as $f$
declare v_n int := 0; it record;
begin
  if auth.uid() is null or not hr._pay_manage(p_org) then raise exception 'Only Payroll or the HR Head can change exam pay'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  for it in
    select i.id, i.employee_id, i.one_time_id from hr.exam_pay_item i join hr.exam_pay_batch b on b.id = i.batch_id
     where i.id = any (p_items) and i.org_id = p_org and i.status = 'approved' and i.payout_id is null and hr._exam_campus_ok(p_org, b.campus_id)
     for update of i
  loop
    if hr._is_me(p_org, it.employee_id) then raise exception 'You cannot change your own exam pay'; end if;
    if it.one_time_id is not null then
      if exists (select 1 from hr.one_time_pay o join hr.payroll_run r on r.id = o.run_id
                  where o.id = it.one_time_id and r.status in ('submitted', 'approved', 'paid')) then
        raise exception 'It is already in a submitted or approved payroll run'; end if;
      delete from hr.one_time_pay where id = it.one_time_id;
    end if;
    update hr.exam_pay_item set status = 'pending', qty = latest_qty, unit_rate = null, amount = null, approved_by = null, approved_at = null,
           pay_month = null, one_time_id = null
     where id = it.id;
    v_n := v_n + 1;
  end loop;
  if v_n > 0 then
    perform hr.log_event(p_org, 'change', 'unapproved', 'exam_pay', array_to_string(p_items, ','), 'Exam pay approval undone', null, jsonb_build_object('items', v_n));
  end if;
  return v_n;
end $f$;

create or replace function hr.exam_pay_mark_paid(p_org uuid, p_batch bigint, p_paid_on date, p_ref text) returns bigint
language plpgsql security definer set search_path = '' as $f$
declare v_id bigint; v_amt numeric; v_n int;
begin
  if auth.uid() is null or not hr._pay_manage(p_org) then raise exception 'Only Payroll or the HR Head can record a payout'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  if not exists (select 1 from hr.exam_pay_batch b where b.id = p_batch and b.org_id = p_org and hr._exam_campus_ok(p_org, b.campus_id)) then
    raise exception 'Exam not found'; end if;
  if p_paid_on is null or p_paid_on > hr.today() or p_paid_on < hr.today() - 400 then raise exception 'Choose the date of payment (not in the future)'; end if;
  perform 1 from hr.exam_pay_item i where i.batch_id = p_batch and i.org_id = p_org and i.status = 'approved' and i.one_time_id is null
     and i.payout_id is null and i.amount > 0 for update;
  if exists (select 1 from hr.exam_pay_item i where i.batch_id = p_batch and i.org_id = p_org and i.status = 'approved' and i.one_time_id is null
                and i.payout_id is null and i.amount > 0 and hr._is_me(p_org, i.employee_id)) then
    raise exception 'Your own exam pay is in this payout. Ask another person in payroll or the HR Head to record it.'; end if;
  select coalesce(sum(i.amount), 0), count(*) into v_amt, v_n from hr.exam_pay_item i
   where i.batch_id = p_batch and i.org_id = p_org and i.status = 'approved' and i.one_time_id is null and i.payout_id is null and i.amount > 0;
  if v_n = 0 then raise exception 'Nothing approved is waiting to be paid separately in this exam'; end if;
  insert into hr.exam_payout (org_id, batch_id, paid_on, reference, amount, items)
  values (p_org, p_batch, p_paid_on, left(nullif(btrim(p_ref), ''), 80), v_amt, v_n) returning id into v_id;
  update hr.exam_pay_item i set status = 'paid', payout_id = v_id
   where i.batch_id = p_batch and i.org_id = p_org and i.status = 'approved' and i.one_time_id is null and i.payout_id is null and i.amount > 0;
  if core.link_on_org(p_org, 'hr_finance_payroll') then
    perform core.emit_link_event(p_org, 'hr', 'hr.exam_payout_paid', jsonb_build_object('payout_id', v_id), 'hr.exam_payout_paid:' || v_id);
  end if;
  perform hr.log_event(p_org, 'change', 'paid', 'exam_payout', v_id::text, 'Exam pay paid', null,
                       jsonb_build_object('amount', v_amt, 'items', v_n, 'paid_on', p_paid_on, 'reference', p_ref));
  return v_id;
end $f$;

-- a teacher's own exam duties and pay (HR self-service)
create or replace function hr.my_exam_pay(p_org uuid)
returns table (id bigint, campus_name text, session_name text, last_paper date, duty_type text, duty_label text, qty numeric,
               rate numeric, amount numeric, state text, pay_month date, paid_on date)
language plpgsql security definer set search_path = '' as $f$
declare v_emp bigint := hr.my_employee(p_org);
begin
  if auth.uid() is null or v_emp is null then raise exception 'You do not have an employee record here'; end if;
  perform hr.log_view(p_org, 'my_exam_pay', v_emp::text, 'My exam duties and pay');
  return query
  select i.id, b.campus_name, b.session_name, b.last_paper, i.duty_type, hr._exam_duty_label(i.duty_type), i.qty,
         case when i.status <> 'pending' then i.unit_rate end, case when i.status <> 'pending' then i.amount end,
         hr._exam_pay_state(i.status, i.employee_id, i.one_time_id, i.amount), i.pay_month, po.paid_on
    from hr.exam_pay_item i join hr.exam_pay_batch b on b.id = i.batch_id
    left join hr.exam_payout po on po.id = i.payout_id
   where i.org_id = p_org and i.employee_id = v_emp
   order by coalesce(b.last_paper, b.received_at::date) desc, b.id desc, i.duty_type;
end $f$;

-- what Finance reads for a separate payout (internal)
create or replace function hr.link_exam_payout_info(p_payout bigint) returns jsonb
language sql stable security definer set search_path = '' as $f$
  select jsonb_build_object('payout_id', po.id, 'org_id', po.org_id, 'campus_id', b.campus_id, 'campus_name', b.campus_name,
                            'session_name', b.session_name, 'paid_on', po.paid_on, 'reference', po.reference, 'amount', po.amount)
    from hr.exam_payout po join hr.exam_pay_batch b on b.id = po.batch_id where po.id = p_payout
$f$;

-- CampusTwin: is the link on, and how far HR has got (counts only, no amounts)
create or replace function public.exam_duties_hr_status(p_session bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare v_school bigint := public.current_school_id(); v_acc uuid; v_hr uuid; v_on boolean; h exam.exam_duty_hr_send; j jsonb;
begin
  if auth.uid() is null or not app.is_exams() then return null; end if;
  if not exists (select 1 from exam.exam_session where id = p_session and school_id = v_school) then return null; end if;
  v_acc := core.account_of_school(v_school);
  v_on := v_acc is not null and core.link_on(v_acc, 'campustwin_hr_exam_pay');
  if v_on then v_hr := core.campus_org_pref(v_acc, 'hr', v_school); end if;
  select * into h from exam.exam_duty_hr_send where session_id = p_session;
  if v_hr is not null then
    select jsonb_build_object('received_at', b.received_at,
             'people', (select count(distinct i.staff_ref) from hr.exam_pay_item i where i.batch_id = b.id),
             'waiting', (select count(*) from hr.exam_pay_item i where i.batch_id = b.id and i.status = 'pending'),
             'approved', (select count(*) from hr.exam_pay_item i where i.batch_id = b.id and i.status <> 'pending'),
             'paid', (select count(*) from hr.exam_pay_item i where i.batch_id = b.id
                         and hr._exam_pay_state(i.status, i.employee_id, i.one_time_id, i.amount) in ('paid', 'nil')))
      into j from hr.exam_pay_batch b where b.org_id = v_hr and b.campus_id = v_school and b.session_ref = p_session;
  end if;
  return jsonb_build_object('link_on', v_on, 'campus_linked', v_hr is not null, 'can_send', app.is_exams_lead(),
    'sends', coalesce(h.sends, 0), 'last_sent_at', h.last_sent_at, 'last_sent_email', h.last_sent_email, 'hr', j);
end $f$;

-- HR context: show the exam pay pages when the link is on or anything has arrived
create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $p$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  execute replace(d, p_find, p_repl);
end $p$;
select pg_temp._patch('hr.my_context(uuid)',
  $a$'onboarding_step', coalesce(s.onboarding_step, 0));$a$,
  $a$'onboarding_step', coalesce(s.onboarding_step, 0),
    'exam_pay', exists (select 1 from hr.exam_pay_batch eb where eb.org_id = p_org) or core.link_on_org(p_org, 'campustwin_hr_exam_pay'));$a$);

-- ============================================================ Finance: a separate payout is posted like salary paid
create or replace function fin.link_exam_payout(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare s jsonb; v_hr uuid; v_org uuid; v_amt numeric; v_res jsonb; v_campus bigint;
begin
  s := hr.link_exam_payout_info((p_event.payload ->> 'payout_id')::bigint);
  if s is null then return jsonb_build_object('skipped', 'payout not found'); end if;
  v_hr := (s ->> 'org_id')::uuid;
  if core.account_of_org(v_hr) is distinct from p_event.account_id then raise exception 'Exam payout is not in this institution'; end if;
  v_amt := (s ->> 'amount')::numeric;
  if coalesce(v_amt, 0) <= 0 then return jsonb_build_object('skipped', 'nothing paid'); end if;
  v_org := fin._link_books(p_event, 'org:' || v_hr, core.link_fin_source_name('org:' || v_hr));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  v_res := fin.link_post(p_event, v_org, 'hr_finance_payroll', 'exam_payout', s ->> 'payout_id', 'payment', 'paid', v_amt,
    jsonb_build_object('kind', 'journal', 'date', s ->> 'paid_on',
      'reference', left('HR-EXAM-' || (s ->> 'payout_id') || coalesce(' ' || (s ->> 'reference'), ''), 80),
      'narration', left('Exam duty pay: ' || (s ->> 'session_name') || ', ' || (s ->> 'campus_name') || ' (HR exam payout ' || (s ->> 'payout_id') || ')', 500),
      'lines', jsonb_build_array(
        jsonb_build_object('account_id', fin._link_payroll_acct(v_org, 'expense:comp:EXAM_PAY', 'Exam duty pay'), 'debit', v_amt, 'memo', 'Exam duty pay'),
        jsonb_build_object('account_id', fin._link_payroll_acct(v_org, 'bank', 'Salary bank'), 'credit', v_amt, 'memo', 'Exam duty pay bank payment'))));
  v_campus := (s ->> 'campus_id')::bigint;
  if v_res ? 'voucher' and v_campus is not null
     and exists (select 1 from core.link_fin_route r where r.account_id = p_event.account_id and r.source_ref = 'school:' || v_campus and r.org_id = v_org) then
    insert into fin.voucher_campus (voucher_id, org_id, school_id) values ((v_res ->> 'voucher')::bigint, v_org, v_campus)
    on conflict (voucher_id) do update set school_id = excluded.school_id;
  end if;
  return v_res;
end $f$;

select core.link_register_handler('exam.duties_sent', 'campustwin_hr_exam_pay', 'hr', 'hr.link_exam_duties');
select core.link_register_handler('hr.exam_payout_paid', 'hr_finance_payroll', 'finance', 'fin.link_exam_payout');

-- ============================================================ grants
revoke all on function exam._duty_counts(bigint), exam.link_duties(bigint, bigint), hr._exam_pay_month(uuid), hr._exam_campus_ok(uuid, bigint),
  hr._exam_pay_state(text, bigint, bigint, numeric), hr._exam_duty_label(text), hr.link_exam_payout_info(bigint)
  from public, anon, authenticated;
revoke all on function hr.link_exam_duties(core.link_event), fin.link_exam_payout(core.link_event) from public, anon, authenticated, service_role;
revoke all on function public.exam_duty_summary(bigint), public.exam_duties_send_hr(bigint), public.exam_duties_hr_status(bigint),
  hr.exam_pay_settings(uuid), hr.exam_pay_save(uuid, text, jsonb), hr.exam_pay_batches(uuid), hr.exam_pay_items(uuid, bigint),
  hr.exam_pay_approve(uuid, bigint[]), hr.exam_pay_unapprove(uuid, bigint[]), hr.exam_pay_mark_paid(uuid, bigint, date, text), hr.my_exam_pay(uuid)
  from public, anon;
grant execute on function public.exam_duty_summary(bigint), public.exam_duties_send_hr(bigint), public.exam_duties_hr_status(bigint),
  hr.exam_pay_settings(uuid), hr.exam_pay_save(uuid, text, jsonb), hr.exam_pay_batches(uuid), hr.exam_pay_items(uuid, bigint),
  hr.exam_pay_approve(uuid, bigint[]), hr.exam_pay_unapprove(uuid, bigint[]), hr.exam_pay_mark_paid(uuid, bigint, date, text), hr.my_exam_pay(uuid)
  to authenticated;

-- ============================================================ CampusTwin's old money side goes
-- Rates carry over to HR where the campus is linked (confirmed) to an HR organisation; anything else is kept under an
-- _old name rather than lost (live had no rows on 10 Dec 2026).
insert into hr.exam_pay_rate (org_id, duty_type, amount)
select distinct on (l.target_org, k.dt) l.target_org, k.dt, r.amount
  from exam.exam_rate r
  join core.campus_link l on l.school_id = r.school_id and l.product = 'hr' and l.confirmed
  join (values ('duty', 'invigilation'), ('chief', 'chief'), ('squad', 'squad'), ('relieving', 'relieving'), ('script', 'evaluation')) k(kind, dt) on k.kind = r.kind
 where r.session_id is null
 order by l.target_org, k.dt, r.school_id
on conflict (org_id, duty_type) do nothing;

drop function if exists public.mark_remuneration_paid(bigint, bigint[], date, text);
drop function if exists public.exam_remuneration(bigint);
drop function if exists public.set_exam_rates(bigint, jsonb);
drop view if exists public.exam_remuneration_paid;
drop view if exists public.exam_rate;
do $o$
begin
  if to_regclass('exam.exam_remuneration_paid') is not null then
    if exists (select 1 from exam.exam_remuneration_paid) then alter table exam.exam_remuneration_paid rename to exam_remuneration_paid_old;
    else drop table exam.exam_remuneration_paid; end if;
  end if;
  if to_regclass('exam.exam_rate') is not null then
    if exists (select 1 from exam.exam_rate) then alter table exam.exam_rate rename to exam_rate_old;
    else drop table exam.exam_rate; end if;
  end if;
end $o$;

commit;
notify pgrst, 'reload schema';
