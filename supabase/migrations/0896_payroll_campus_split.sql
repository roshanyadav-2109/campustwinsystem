-- 0896 Central HR payroll split across per-campus books (owner, 9 Dec, hierarchy audit item 5).
--
-- Before: a payroll run posted to the books of its HR organisation ('org:<hr>' route, 0582), so one central HR payroll could not
-- reach separate campus books.
-- Now, when a payroll run is approved, paid or reversed, each employee's share follows their campus:
--   * the employee's campus = their CampusTwin staff link (core.link_staff.school_id) when it is one campus (a person linked at
--     several campuses counts as shared staff, no campus). HR locations carry no campus, so they are not used.
--   * the campus share goes to the books chosen for that campus (core.link_fin_route 'school:<id>'); staff with no campus, or
--     whose campus has no books chosen, go to the books of the HR organisation as before ('org:<hr>').
--   * no campus route at all -> exactly the old single posting (same voucher, same part names).
--   * staff with no campus and no books for the HR organisation (several sets of books, none chosen): the run is HELD with a
--     clear reason (nothing posted, the event retries and then waits in Linked postings for Retry).
-- One voucher per set of books (parts 'salary' and 'payment' stay per books, so retries never post twice); a voucher whose staff
-- are all of one campus carries that campus (fin.voucher_campus, 0895); its reversal does too.
-- Routes: no new kind of route and no new way to set one. The per-campus payroll route IS the campus's Finance route, which only
-- the main admin sets or approves (fin.link_route_set / public.campus_link_set / public.campus_link_decide, 0882-0884); the
-- organisation route has the same rule (0884). This migration only reads applied routes.
-- Statutory challans (PF, ESI, PT, LWF, TDS) still post to the HR organisation's books.
-- Also: the mapping keys and "bring in existing runs" of a campus's books now include the HR organisations whose staff it pays.
-- Self-test: scripts/test-0896.sql. Idempotent. Needs 0582, 0895.
begin;

-- ------------------------------------------------------------ HR: the run's lines for some employees only
create or replace function hr.link_payroll_lines_part(p_run bigint, p_employees bigint[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  with r as (select * from hr.payroll_run where id = p_run),
  base as (
    select l.kind, l.code, coalesce(nullif(btrim(l.label), ''), l.code) as label, l.amount,
           coalesce(nullif(btrim(sl.snapshot ->> 'department'), ''), 'No department') as dept
      from hr.payslip_line l join hr.payslip sl on sl.id = l.payslip_id
     where sl.run_id = p_run and sl.employee_id = any (p_employees) and l.kind in ('earning', 'deduction', 'employer') and l.amount <> 0),
  lines as (
    select 'Dr' side, 'expense:comp:' || code key, min(label) label, dept, sum(amount) amount from base where kind = 'earning' group by code, dept
    union all select 'Dr', 'employer_expense:' || code, min(label), dept, sum(amount) from base where kind = 'employer' group by code, dept
    union all select 'Cr', 'payable:' || code, min(label), null, sum(amount) from base where kind in ('deduction', 'employer') group by code)
  select jsonb_build_object('run_id', r.id, 'org_id', r.org_id, 'month', r.month, 'status', r.status,
    'date', coalesce(r.period_end, (r.month + interval '1 month - 1 day')::date),
    'paid_on', coalesce((r.paid_at at time zone 'Asia/Kolkata')::date, (r.month + interval '1 month - 1 day')::date),
    'reversed_on', (r.reversed_at at time zone 'Asia/Kolkata')::date, 'payment_ref', r.payment_ref,
    'narration', 'Salary for ' || to_char(r.month, 'Mon YYYY') || case when r.frequency <> 'monthly' then ' (' || to_char(r.period_start, 'DD Mon') || ' to ' || to_char(r.period_end, 'DD Mon') || ')' else '' end || ' (HR payroll run ' || r.id || ')',
    'lines', coalesce((select jsonb_agg(jsonb_build_object('side', side, 'key', key, 'label', label, 'dept', dept, 'amount', amount) order by side desc, key, dept) from lines where amount <> 0), '[]'::jsonb),
    'pay_net', (select coalesce(sum(sl.net_pay), 0) from hr.payslip sl where sl.run_id = p_run and sl.employee_id = any (p_employees)
                  and sl.net_pay > 0 and sl.currency = 'INR' and not hr._slip_held(sl.id)))
  from r
$$;

-- ------------------------------------------------------------ Finance: where each employee's pay goes
-- One row per employee of the run: their campus (one linked campus, else null) and the books chosen for that campus (null = none).
create or replace function fin._payroll_staff(p_account uuid, p_hr uuid, p_run bigint)
returns table (employee_id bigint, school_id bigint, books uuid)
language sql stable security definer set search_path = '' as $$
  with emp as (
    select distinct sl.employee_id,
           (select case when count(distinct ls.school_id) filter (where not ls.exited) = 1 then min(ls.school_id) filter (where not ls.exited)
                        when count(distinct ls.school_id) filter (where not ls.exited) = 0 and count(distinct ls.school_id) = 1 then min(ls.school_id) end
              from core.link_staff ls where ls.account_id = p_account and ls.hr_org = p_hr and ls.employee_id = sl.employee_id) school
      from hr.payslip sl where sl.run_id = p_run),
  campus as (
    select c.school, (select r.org_id from core.link_fin_route r
                       where r.account_id = p_account and r.source_ref = 'school:' || c.school
                         and r.org_id in (select core.account_orgs(p_account, 'finance')) and fin.books_on(r.org_id)) books
      from (select distinct e.school from emp e where e.school is not null) c)
  select e.employee_id, e.school, c.books from emp e left join campus c on c.school = e.school
$$;

-- The books for the share with no campus: the HR organisation's books, else a clear reason (the event is held).
create or replace function fin._payroll_org_books(p_event core.link_event, p_hr uuid, p_staff int) returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  return fin._link_books(p_event, 'org:' || p_hr, core.link_fin_source_name('org:' || p_hr));
exception when others then
  raise exception '% staff in this payroll have no campus with its own Finance books, so their pay goes to the books chosen for %. %',
    p_staff, coalesce(core.link_fin_source_name('org:' || p_hr), 'the HR organisation'), sqlerrm;
end $$;

-- The groups of a run: one per set of books. Null when no campus route applies (the old single posting).
create or replace function fin._payroll_groups(p_event core.link_event, p_hr uuid, p_run bigint)
returns table (books uuid, school_id bigint, employees bigint[], staff int)
language plpgsql security definer set search_path = '' as $$
declare v_orgb uuid; n_none int; n_some int;
begin
  select count(*) filter (where x.books is null), count(*) filter (where x.books is not null) into n_none, n_some
    from fin._payroll_staff(p_event.account_id, p_hr, p_run) x;
  if n_some = 0 then return; end if;
  if n_none > 0 then v_orgb := fin._payroll_org_books(p_event, p_hr, n_none); end if;
  return query
    select coalesce(x.books, v_orgb),
           case when count(*) = count(x.school_id) and count(distinct x.school_id) = 1 then min(x.school_id) end,
           array_agg(x.employee_id order by x.employee_id), count(*)::int
      from fin._payroll_staff(p_event.account_id, p_hr, p_run) x
     where coalesce(x.books, v_orgb) is not null
     group by 1 order by 1;
end $$;

-- the campus name for narrations
create or replace function fin._payroll_share_label(p_school bigint, p_staff int) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(' - staff of ' || (select s.name from public.school s where s.id = p_school), ' - ' || p_staff || ' staff')
$$;

-- ------------------------------------------------------------ Finance: posting one share (the 0582 bodies, per books)
create or replace function fin._link_payroll_salary_post(p_event core.link_event, p_org uuid, s jsonb, p_school bigint, p_label text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_lines jsonb; v_dr numeric; v_cr numeric; v_res jsonb;
begin
  select jsonb_agg(jsonb_build_object('account_id', fin._link_payroll_acct(p_org, x.key, x.label),
           'debit', case when x.side = 'Dr' then x.amount end, 'credit', case when x.side = 'Cr' then x.amount end,
           'memo', left(x.label || coalesce(' - ' || x.dept, ''), 200),
           'cost_centre_id', case when x.side = 'Dr' then fin._link_cc(p_org, 'hr_finance_payroll', 'cc:' || x.dept, x.dept) end)),
         coalesce(sum(x.amount) filter (where x.side = 'Dr'), 0), coalesce(sum(x.amount) filter (where x.side = 'Cr'), 0)
    into v_lines, v_dr, v_cr
    from jsonb_to_recordset(s -> 'lines') as x(side text, key text, label text, dept text, amount numeric);
  if v_dr = 0 then return jsonb_build_object('skipped', 'empty run'); end if;
  if v_dr <> v_cr then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', fin._link_payroll_acct(p_org, 'net_payable', 'Net salary payable'),
                 'debit', case when v_cr > v_dr then v_cr - v_dr end, 'credit', case when v_dr > v_cr then v_dr - v_cr end, 'memo', 'Net salary payable'));
  end if;
  v_res := fin.link_post(p_event, p_org, 'hr_finance_payroll', 'payroll_run', s ->> 'run_id', 'salary', 'salary', greatest(v_dr, v_cr),
    jsonb_build_object('kind', 'journal', 'date', s ->> 'date', 'reference', 'HR-RUN-' || (s ->> 'run_id'),
      'narration', left((s ->> 'narration') || coalesce(p_label, ''), 500), 'lines', v_lines));
  if p_school is not null and v_res ? 'voucher' then
    insert into fin.voucher_campus (voucher_id, org_id, school_id) values ((v_res ->> 'voucher')::bigint, p_org, p_school)
    on conflict (voucher_id) do update set school_id = excluded.school_id;
  end if;
  return v_res;
end $$;

create or replace function fin._link_payroll_paid_post(p_event core.link_event, p_org uuid, s jsonb, p_school bigint, p_label text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_net numeric := (s ->> 'pay_net')::numeric; v_res jsonb;
begin
  if coalesce(v_net, 0) <= 0 then return jsonb_build_object('skipped', 'nothing paid'); end if;
  v_res := fin.link_post(p_event, p_org, 'hr_finance_payroll', 'payroll_run', s ->> 'run_id', 'payment', 'paid', v_net,
    jsonb_build_object('kind', 'journal', 'date', s ->> 'paid_on', 'reference', left('HR-PAY-' || (s ->> 'run_id') || coalesce(' ' || (s ->> 'payment_ref'), ''), 80),
      'narration', left(replace(s ->> 'narration', 'Salary for', 'Salary paid for') || coalesce(p_label, ''), 500),
      'lines', jsonb_build_array(
        jsonb_build_object('account_id', fin._link_payroll_acct(p_org, 'net_payable', 'Net salary payable'), 'debit', v_net, 'memo', 'Net salary paid'),
        jsonb_build_object('account_id', fin._link_payroll_acct(p_org, 'bank', 'Salary bank'), 'credit', v_net, 'memo', 'Salary bank payment'))));
  if p_school is not null and v_res ? 'voucher' then
    insert into fin.voucher_campus (voucher_id, org_id, school_id) values ((v_res ->> 'voucher')::bigint, p_org, p_school)
    on conflict (voucher_id) do update set school_id = excluded.school_id;
  end if;
  return v_res;
end $$;

-- ------------------------------------------------------------ Finance: the handlers (same names and events as 0582)
create or replace function fin.link_payroll_salary(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s jsonb; v_org uuid; v_hr uuid; v_run bigint := (p_event.payload ->> 'run_id')::bigint; g record; v_out jsonb := '[]'::jsonb;
begin
  s := hr.link_payroll_lines(v_run);
  if s is null then return jsonb_build_object('skipped', 'run not found'); end if;
  v_hr := (s ->> 'org_id')::uuid;
  if core.account_of_org(v_hr) is distinct from p_event.account_id then raise exception 'Payroll run is not in this institution'; end if;
  if s ->> 'status' not in ('approved', 'paid') then return jsonb_build_object('skipped', 'run is ' || (s ->> 'status')); end if;
  for g in select * from fin._payroll_groups(p_event, v_hr, v_run) loop
    v_out := v_out || jsonb_build_object('books', g.books, 'campus', g.school_id,
      'result', fin._link_payroll_salary_post(p_event, g.books, hr.link_payroll_lines_part(v_run, g.employees), g.school_id,
                                              fin._payroll_share_label(g.school_id, g.staff)));
  end loop;
  if jsonb_array_length(v_out) > 0 then return jsonb_build_object('split', v_out); end if;
  -- no campus route: the HR organisation's books, as before
  v_org := fin._link_books(p_event, 'org:' || v_hr, core.link_fin_source_name('org:' || v_hr));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  return fin._link_payroll_salary_post(p_event, v_org, s, null, null);
end $$;

create or replace function fin.link_payroll_paid(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s jsonb; v_org uuid; v_hr uuid; v_run bigint := (p_event.payload ->> 'run_id')::bigint; g record; v_out jsonb := '[]'::jsonb;
begin
  s := hr.link_payroll_lines(v_run);
  if s is null then return jsonb_build_object('skipped', 'run not found'); end if;
  v_hr := (s ->> 'org_id')::uuid;
  if core.account_of_org(v_hr) is distinct from p_event.account_id then raise exception 'Payroll run is not in this institution'; end if;
  if s ->> 'status' <> 'paid' then return jsonb_build_object('skipped', 'run is ' || (s ->> 'status')); end if;
  for g in select * from fin._payroll_groups(p_event, v_hr, v_run) loop
    v_out := v_out || jsonb_build_object('books', g.books, 'campus', g.school_id,
      'result', fin._link_payroll_paid_post(p_event, g.books, hr.link_payroll_lines_part(v_run, g.employees), g.school_id,
                                            fin._payroll_share_label(g.school_id, g.staff)));
  end loop;
  if jsonb_array_length(v_out) > 0 then return jsonb_build_object('split', v_out); end if;
  v_org := fin._link_books(p_event, 'org:' || v_hr, core.link_fin_source_name('org:' || v_hr));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  return fin._link_payroll_paid_post(p_event, v_org, s, null, null);
end $$;

-- A reversed run is undone in every set of books it reached (whatever the routes are now).
create or replace function fin.link_payroll_reversed(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s jsonb; v_hr uuid; v_org uuid; v_out jsonb := '[]'::jsonb; v_date date;
begin
  s := hr.link_payroll_lines((p_event.payload ->> 'run_id')::bigint);
  if s is null then return jsonb_build_object('skipped', 'run not found'); end if;
  v_hr := (s ->> 'org_id')::uuid;
  if core.account_of_org(v_hr) is distinct from p_event.account_id then raise exception 'Payroll run is not in this institution'; end if;
  v_date := coalesce((s ->> 'reversed_on')::date, (p_event.created_at at time zone 'Asia/Kolkata')::date);
  for v_org in select distinct l.org_id from core.link_fin_voucher l
                where l.account_id = p_event.account_id and l.link_key = 'hr_finance_payroll' and l.source_kind = 'payroll_run'
                  and l.source_id = s ->> 'run_id' order by 1 loop
    v_out := v_out || fin.link_reverse(p_event, v_org, 'hr_finance_payroll', 'payroll_run', s ->> 'run_id', v_date, 'payroll run reversed in HR');
  end loop;
  if jsonb_array_length(v_out) = 0 then return jsonb_build_object('skipped', 'nothing was posted'); end if;
  return jsonb_build_object('reversed', v_out);
end $$;

-- ------------------------------------------------------------ the books' screens: HR organisations whose pay lands here
create or replace function fin._payroll_hr_orgs(p_org uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  with a as (select core.account_of_org(p_org) acc)
  select coalesce(array_agg(x), '{}') from a, core.account_orgs(a.acc, 'hr') x
   where core.link_fin_org(a.acc, 'org:' || x) = p_org
      or exists (select 1 from core.link_staff ls join core.link_fin_route r on r.account_id = a.acc and r.source_ref = 'school:' || ls.school_id and r.org_id = p_org
                  where ls.account_id = a.acc and ls.hr_org = x)
$$;

create or replace function fin._link_keys_hr_finance_payroll(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select hr.link_map_keys(fin._payroll_hr_orgs(p_org))
$$;

create or replace function fin.link_payroll_backfill(p_org uuid, p_from date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_out jsonb := '[]'::jsonb; x uuid; v_acc uuid := core.account_of_org(p_org);
begin
  if not fin._link_manage(p_org) then raise exception 'Only the Finance head can bring in existing records'; end if;
  if p_from is null or p_from < fin.today() - 800 then raise exception 'Choose a start date within the last two years'; end if;
  if not core.link_on(v_acc, 'hr_finance_payroll') then raise exception 'Switch the payroll link on first'; end if;
  foreach x in array fin._payroll_hr_orgs(p_org) loop
    v_out := v_out || jsonb_build_object('hr', x, 'sent', hr.link_backfill(x, p_from));
  end loop;
  return v_out;
end $$;

revoke all on function hr.link_payroll_lines_part(bigint, bigint[]), fin._payroll_staff(uuid, uuid, bigint),
  fin._payroll_org_books(core.link_event, uuid, int), fin._payroll_groups(core.link_event, uuid, bigint), fin._payroll_share_label(bigint, int),
  fin._link_payroll_salary_post(core.link_event, uuid, jsonb, bigint, text), fin._link_payroll_paid_post(core.link_event, uuid, jsonb, bigint, text),
  fin.link_payroll_salary(core.link_event), fin.link_payroll_paid(core.link_event), fin.link_payroll_reversed(core.link_event),
  fin._payroll_hr_orgs(uuid), fin._link_keys_hr_finance_payroll(uuid)
  from public, anon, authenticated, service_role;
revoke all on function fin.link_payroll_backfill(uuid, date) from public, anon;
grant execute on function fin.link_payroll_backfill(uuid, date) to authenticated;

notify pgrst, 'reload schema';
commit;
