-- 0945 No-dues clearance: each department marks in the product it already works in (owner, 10 Dec 2026:
-- "student will only use CampusTwin... why mixing all?").
--   * academic departments (library, laboratories, head of department, exam cell, sports, anything added by hand) keep
--     marking on CampusTwin's clearance board, as before;
--   * hostel, mess and transport are marked in Eternity Operations (public.ops_clearance / ops_clearance_mark, the campus
--     the Operations person is working in, their own Operations area or units);
--   * accounts (fees, fines, deposits) are marked in Eternity Finance (fin.clearance_list / fin.clearance_mark) when the
--     campus's fees are kept in Finance (fees.cutover source 'fin', the Finance books that hold them); a campus whose fees
--     are still in CampusTwin keeps marking accounts on the CampusTwin board (that office works there);
--   * the placement cell is marked in Eternity Placement (plc.clearance_list / plc.clearance_mark) for a campus with a
--     CONFIRMED placement link (core.campus_link); the department is added only for such campuses.
--   Which product marks a department follows from its source (app._clr_home), so nobody can move it by hand. CampusTwin's
--   board shows every department's state, but CampusTwin marks only its own (app.clearance_marks, mark_clearance).
-- Automatic dues stay (0481/0486) and are now split by department (app._clearance_dues, used only by clearance):
--   hostel    room not vacated
--   mess      mess bills unpaid (a bill posted to fees is still counted here, never under accounts)
--   transport still on a bus route, bus pass not handed back
--   fees, library, exams as before; placement has no automatic dues (clear unless the cell marks it due).
-- app.student_open_dues (used when a student leaves, 0620) is unchanged.
-- A decision is now recognised by decided_at (Finance and Placement people are not CampusTwin staff: decided_by stays
-- empty for them, decided_user and decided_in say who and where).
-- The student keeps seeing ONE combined status in CampusTwin (public.student_clearance, unchanged).
-- Self-test: scripts/test-0945.sql. Idempotent.
begin;

-- ------------------------------------------------------------ 1. columns and sources
alter table acad.clearance_item add column if not exists decided_user uuid;
alter table acad.clearance_item add column if not exists decided_in text;
do $c$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'acad.clearance_item'::regclass and conname = 'clearance_item_decided_in_ck') then
    alter table acad.clearance_item add constraint clearance_item_decided_in_ck check (decided_in is null or decided_in in ('campustwin', 'ops', 'finance', 'placement'));
  end if;
  alter table acad.clearance_dept drop constraint if exists clearance_dept_source_check;
  alter table acad.clearance_dept add constraint clearance_dept_source_check
    check (source in ('none', 'library', 'hostel', 'mess', 'transport', 'fees', 'exams', 'placement'));
end $c$;
update acad.clearance_item set decided_in = 'campustwin' where decided_at is not null and decided_in is null;

-- ------------------------------------------------------------ 2. which product marks a department
create or replace function app._clr_home(p_source text, p_school bigint) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when p_source in ('hostel', 'mess', 'transport') then 'ops'
    when p_source = 'fees' and fees.school_source(p_school) = 'fin' then 'finance'
    when p_source = 'placement' and exists (select 1 from core.campus_link l where l.school_id = p_school and l.product = 'placement' and l.confirmed) then 'placement'
    else 'campustwin' end
$$;

-- CampusTwin marks only its own departments now (the Registrar and the head too)
create or replace function app.clearance_marks(p_dept bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from acad.clearance_dept d where d.id = p_dept and d.school_id = public.current_school_id() and d.active
      and app._clr_home(d.source, d.school_id) = 'campustwin'
      and (app.grad_admin() or app.my_access_types() && d.access_types or (app.my_staff_id() is not null and app.my_staff_id() = any(d.staff_ids))));
$$;

-- ------------------------------------------------------------ 3. default departments
create or replace function app.seed_clearance_depts(p_school bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if exists (select 1 from acad.clearance_dept where school_id = p_school) then return 0; end if;
  insert into acad.clearance_dept (school_id, code, name, source, access_types, sort) values
    (p_school, 'library', 'Library', 'library', '{librarian}', 10),
    (p_school, 'hostel', 'Hostel', 'hostel', '{}', 20),
    (p_school, 'mess', 'Mess', 'mess', '{}', 22),
    (p_school, 'transport', 'Transport', 'transport', '{}', 25),
    (p_school, 'fees', 'Accounts (fees)', 'fees', '{finance_head}', 30),
    (p_school, 'lab', 'Laboratories', 'none', '{dept_head}', 40),
    (p_school, 'sports', 'Sports', 'none', '{}', 50),
    (p_school, 'exams', 'Exam cell', 'exams', '{exams_head,exams_deputy,exams_staff}', 60);
  get diagnostics n = row_count;
  if exists (select 1 from core.campus_link l where l.school_id = p_school and l.product = 'placement' and l.confirmed) then
    insert into acad.clearance_dept (school_id, code, name, source, access_types, sort)
    values (p_school, 'placement', 'Training and placement', 'placement', '{}', 70) on conflict (school_id, code) do nothing;
    n := n + 1;
  end if;
  return n;
end $$;

-- institutions that already have departments: the hostel row stops covering mess; mess, transport and placement are added
do $b$
declare r record;
begin
  update acad.clearance_dept set name = 'Hostel' where source = 'hostel' and name = 'Hostel and mess';
  for r in select distinct d.school_id from acad.clearance_dept d loop
    if not exists (select 1 from acad.clearance_dept d where d.school_id = r.school_id and d.source = 'mess') then
      insert into acad.clearance_dept (school_id, code, name, source, access_types, sort) values (r.school_id, 'mess', 'Mess', 'mess', '{}', 22) on conflict (school_id, code) do nothing;
    end if;
    if not exists (select 1 from acad.clearance_dept d where d.school_id = r.school_id and d.source = 'transport') then
      insert into acad.clearance_dept (school_id, code, name, source, access_types, sort) values (r.school_id, 'transport', 'Transport', 'transport', '{}', 25) on conflict (school_id, code) do nothing;
    end if;
    if not exists (select 1 from acad.clearance_dept d where d.school_id = r.school_id and d.source = 'placement')
       and exists (select 1 from core.campus_link l where l.school_id = r.school_id and l.product = 'placement' and l.confirmed) then
      insert into acad.clearance_dept (school_id, code, name, source, access_types, sort) values (r.school_id, 'placement', 'Training and placement', 'placement', '{}', 70) on conflict (school_id, code) do nothing;
    end if;
  end loop;
end $b$;

-- ------------------------------------------------------------ 4. automatic dues, by department (clearance only)
create or replace function app._clearance_dues(p_students bigint[])
returns table (student_id bigint, source text, amount numeric, note text)
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return query execute $q$
  with ids as materialized (select distinct unnest($1) sid),
  mess as (
    select b.student_id,
      sum(case when b.fee_invoice_id is null then b.amount
               when i.status in ('due', 'part') then greatest(i.amount - i.paid_amount, 0) else 0 end) bal
    from ops.mess_bill b left join fees.bill i on i.id = b.fee_invoice_id
    where b.student_id in (select sid from ids) and b.status = 'posted'
    group by b.student_id),
  fees as (
    select i.student_id, sum(greatest(i.amount - i.paid_amount, 0)) amt, count(*) n
    from fees.bill i
    where i.student_id in (select sid from ids) and i.status in ('due', 'part')
      and not exists (select 1 from ops.mess_bill b where b.fee_invoice_id = i.id)
    group by i.student_id),
  lib as (
    select l.student_id, count(*) filter (where l.returned_on is null) books,
      coalesce(sum(l.fine_amount) filter (where l.fine_amount > 0 and not coalesce(l.fine_paid, false) and not coalesce(l.fine_waived, false)), 0) fine
    from ops.library_issue l where l.student_id in (select sid from ids)
    group by l.student_id),
  room as (select distinct h.student_id from ops.hostel_allocation h where h.student_id in (select sid from ids) and (h.to_date is null or h.to_date >= current_date)),
  bus as (
    select x.student_id, string_agg(x.label, '; ' order by x.o) items from (
      select distinct t.student_id, 1 o, 'still on a bus route' label from ops.student_transport t where t.student_id in (select sid from ids) and t.is_active
      union select distinct p.student_id, 2, 'bus pass not handed back' from ops.bus_pass p where p.student_id in (select sid from ids) and p.status = 'active'
        and (p.valid_to is null or p.valid_to >= current_date)) x
    group by x.student_id),
  ex as (
    select x.student_id, string_agg(x.label, '; ' order by x.o) items from (
      select distinct i.student_id, 1 o, 'malpractice report open' label from exam.exam_incident i where i.student_id in (select sid from ids) and i.status = 'open'
      union select distinct r.student_id, 2, 'revaluation pending' from exam.reval_request r where r.student_id in (select sid from ids) and r.status = 'pending'
      union select distinct r.student_id, 3, 'supplementary exam pending' from exam.supp_registration r where r.student_id in (select sid from ids) and r.status in ('pending', 'registered') and r.result_id is null
      union select distinct s.student_id, 4, 'answer scripts still in valuation' from exam.exam_script s where s.student_id in (select sid from ids) and s.status <> 'decoded') x
    group by x.student_id)
  select f.student_id, 'fees'::text, f.amt, f.n || ' unpaid fee invoice' || case when f.n > 1 then 's' else '' end from fees f where f.amt > 0
  union all
  select l.student_id, 'library', l.fine, concat_ws('; ', case when l.books > 0 then l.books || ' book' || case when l.books > 1 then 's' else '' end || ' not returned' end,
                                                     case when l.fine > 0 then 'unpaid fines' end)
  from lib l where l.books > 0 or l.fine > 0
  union all
  select r.student_id, 'hostel', 0::numeric, 'room not vacated' from room r
  union all
  select m.student_id, 'mess', m.bal, 'mess bills unpaid' from mess m where m.bal > 0
  union all
  select b.student_id, 'transport', 0::numeric, b.items from bus b
  union all
  select e.student_id, 'exams', 0::numeric, e.items from ex e
  $q$ using p_students;
end $fn$;

-- the run's rows and the automatic check on undecided rows (a decision is decided_at, whoever made it)
create or replace function app.clearance_fill(p_run bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v acad.clearance_run; v_ids bigint[];
begin
  select * into v from acad.clearance_run where id = p_run;
  v_ids := app.grad_batch_students(v.batch_id);
  perform set_config('audit.quiet', 'on', true);
  with dues as materialized (
    select o.student_id, o.source, sum(o.amount) amount, string_agg(o.note, '; ') note from app._clearance_dues(v_ids) o group by o.student_id, o.source),
  want as materialized (
    select x sid, d.id dept_id, d.source, du.student_id is not null has, du.amount, du.note
    from unnest(v_ids) x cross join acad.clearance_dept d
    left join dues du on du.student_id = x and du.source = d.source
    where d.school_id = v.school_id and d.active),
  ins as (
    insert into acad.clearance_item (school_id, run_id, student_id, dept_id, status, auto_amount, auto_note)
    select v.school_id, p_run, w.sid, w.dept_id,
           case when w.source = 'none' then 'pending' when w.has then 'due' else 'clear' end,
           case when w.has then nullif(w.amount, 0) end, w.note
    from want w
    on conflict (run_id, student_id, dept_id) do nothing
    returning 1)
  update acad.clearance_item i
     set status = case when w.has then 'due' else 'clear' end,
         auto_amount = case when w.has then nullif(w.amount, 0) end,
         auto_note = w.note
    from want w
   where i.run_id = p_run and i.student_id = w.sid and i.dept_id = w.dept_id and w.source <> 'none' and i.decided_at is null
     and (i.status, i.auto_amount, i.auto_note) is distinct from (case when w.has then 'due' else 'clear' end, case when w.has then nullif(w.amount, 0) end, w.note);
  update acad.clearance_run set refreshed_at = now() where id = p_run;
  perform set_config('audit.quiet', 'off', true);
end $$;

-- ------------------------------------------------------------ 5. marking, shared by every product (the caller checks the right)
create or replace function app._clr_set(p_items bigint[], p_status text, p_amount numeric, p_note text, p_in text) returns int
language plpgsql security definer set search_path = '' as $$
declare n int; v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 300); v_run bigint; v_school bigint; v_staff bigint;
begin
  if p_status not in ('clear', 'due', 'automatic') then raise exception 'Mark clear, due, or automatic'; end if;
  if p_status = 'due' and coalesce(p_amount, 0) <= 0 and v_note is null then raise exception 'Say what is due: an amount or a note'; end if;
  if p_amount is not null and p_amount < 0 then raise exception 'The amount cannot be negative'; end if;
  if cardinality(coalesce(p_items, '{}')) = 0 then return 0; end if;
  if exists (select 1 from unnest(p_items) x left join acad.clearance_item i on i.id = x left join acad.clearance_run r on r.id = i.run_id
             where i.id is null or r.status <> 'open') then
    raise exception 'A row is not in an open clearance';
  end if;
  if (select count(distinct i.school_id) from acad.clearance_item i where i.id in (select unnest(p_items))) > 1 then
    raise exception 'Mark one campus at a time';
  end if;
  -- a CampusTwin staff member is named on the row (Operations people are CampusTwin staff); Finance and Placement people by login
  v_staff := case when p_in in ('campustwin', 'ops') then app.my_staff_id() end;
  perform set_config('audit.quiet', 'on', true);
  update acad.clearance_item i
     set status = case when p_status = 'automatic' then 'pending' else p_status end,
         amount = case when p_status = 'due' then p_amount end,
         note = case when p_status = 'automatic' then null else v_note end,
         decided_by = case when p_status = 'automatic' then null else v_staff end,
         decided_user = case when p_status = 'automatic' then null else auth.uid() end,
         decided_in = case when p_status = 'automatic' then null else p_in end,
         decided_at = case when p_status = 'automatic' then null else now() end
   where i.id in (select unnest(p_items));
  get diagnostics n = row_count;
  perform set_config('audit.quiet', 'off', true);
  select min(i.run_id), min(i.school_id) into v_run, v_school from acad.clearance_item i where i.id in (select unnest(p_items));
  if p_status = 'automatic' then perform app.clearance_fill(v_run); end if;
  perform app.grad_audit(v_school, 'changed', 'Clearance for students', v_run,
    'Marked ' || p_status || ' for ' || n || ' row' || case when n = 1 then '' else 's' end
    || case p_in when 'ops' then ' in Eternity Operations' when 'finance' then ' in Eternity Finance' when 'placement' then ' in Eternity Placement' else '' end
    || coalesce(': ' || v_note, ''), array['status']);
  return n;
end $$;

-- CampusTwin: its own departments only
create or replace function public.mark_clearance(p_items bigint[], p_status text, p_amount numeric default null, p_note text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_depts bigint[]; v_dept bigint; v_home text;
begin
  if cardinality(coalesce(p_items, '{}')) = 0 then return 0; end if;
  if exists (select 1 from unnest(p_items) x left join acad.clearance_item i on i.id = x left join acad.clearance_run r on r.id = i.run_id
             where i.id is null or i.school_id <> v_school or r.status <> 'open') then
    raise exception 'A row is not in an open clearance here';
  end if;
  select coalesce(array_agg(distinct i.dept_id), '{}') into v_depts from acad.clearance_item i where i.id in (select unnest(p_items));
  foreach v_dept in array v_depts loop
    if not app.clearance_marks(v_dept) then
      select app._clr_home(d.source, d.school_id) into v_home from acad.clearance_dept d where d.id = v_dept;
      raise exception '%', case v_home when 'ops' then 'Hostel, mess and transport are marked in Eternity Operations'
                                       when 'finance' then 'Accounts are marked in Eternity Finance'
                                       when 'placement' then 'The placement cell marks in Eternity Placement'
                                       else 'You can mark only your own department' end;
    end if;
  end loop;
  return app._clr_set(p_items, p_status, p_amount, p_note, 'campustwin');
end $$;

-- the board: as 0486, plus where each department is marked; a decision is decided_at
create or replace function public.clearance_board(p_run bigint)
returns table (student_id bigint, full_name text, admission_no text, all_clear boolean, dues numeric, items jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare v_reader boolean := app.grad_reader();
begin
  if not exists (select 1 from acad.clearance_run where id = p_run and school_id = public.current_school_id()) then raise exception 'Unknown clearance'; end if;
  if not app.clearance_any() then raise exception 'Only clearance departments and the Registrar see the clearance'; end if;
  return query
  with vis as materialized (select d.id, (v_reader or app.clearance_marks(d.id)) full_view, app._clr_home(d.source, d.school_id) home
                              from acad.clearance_dept d where d.school_id = public.current_school_id())
  select s.id, s.full_name, s.admission_no, bool_and(i.status = 'clear'),
         coalesce(sum(coalesce(i.amount, i.auto_amount)) filter (where i.status = 'due' and v.full_view), 0),
         jsonb_agg(jsonb_build_object('id', i.id, 'dept_id', d.id, 'dept', d.name, 'status', i.status,
                                      'amount', case when v.full_view then coalesce(i.amount, i.auto_amount) end,
                                      'note', case when v.full_view then coalesce(i.note, i.auto_note) end,
                                      'manual', i.decided_at is not null, 'home', v.home, 'by', i.decided_in) order by d.sort, d.id)
  from acad.clearance_item i join acad.clearance_dept d on d.id = i.dept_id join vis v on v.id = d.id join public.student s on s.id = i.student_id
  where i.run_id = p_run
  group by s.id, s.full_name, s.admission_no
  order by s.full_name;
end $$;

-- the departments with where each is marked (CampusTwin's department settings)
create or replace function public.clearance_dept_homes() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(d.id::text, app._clr_home(d.source, d.school_id)), '{}'::jsonb)
  from acad.clearance_dept d where d.school_id = public.current_school_id() and app.clearance_any()
$$;

-- ------------------------------------------------------------ 6. the rows a product sees (open clearances of its campuses)
create or replace function app._clr_rows(p_schools bigint[], p_sources text[], p_home text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'runs', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'batch', b.name, 'school_id', r.school_id, 'campus', sc.name,
                                                        'closes_on', r.closes_on, 'refreshed_at', r.refreshed_at) order by sc.name, b.name)
                        from acad.clearance_run r join acad.graduation_batch b on b.id = r.batch_id join public.school sc on sc.id = r.school_id
                       where r.school_id = any(p_schools) and r.status = 'open'), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
          'id', i.id, 'run_id', i.run_id, 'school_id', i.school_id, 'student_id', s.id, 'name', s.full_name,
          'admission_no', coalesce(s.university_reg_no, s.admission_no), 'dept', d.name, 'source', d.source,
          'status', i.status, 'amount', coalesce(i.amount, i.auto_amount), 'note', coalesce(i.note, i.auto_note),
          'auto_amount', i.auto_amount, 'auto_note', i.auto_note, 'manual', i.decided_at is not null, 'by', i.decided_in, 'at', i.decided_at)
          order by s.full_name, d.sort)
        from acad.clearance_item i
        join acad.clearance_run r on r.id = i.run_id and r.status = 'open'
        join acad.clearance_dept d on d.id = i.dept_id and d.active
        join public.student s on s.id = i.student_id
       where i.school_id = any(p_schools) and d.source = any(p_sources) and app._clr_home(d.source, d.school_id) = p_home), '[]'::jsonb))
$$;

-- rows of these departments' sources in these campuses, all in open clearances: the ids a product may mark
create or replace function app._clr_items_ok(p_items bigint[], p_schools bigint[], p_sources text[], p_home text) returns boolean
language sql stable security definer set search_path = '' as $$
  select cardinality(coalesce(p_items, '{}')) > 0 and not exists (
    select 1 from unnest(p_items) x
      left join acad.clearance_item i on i.id = x
      left join acad.clearance_dept d on d.id = i.dept_id
     where i.id is null or not (i.school_id = any(p_schools)) or not (d.source = any(p_sources)) or app._clr_home(d.source, d.school_id) is distinct from p_home)
$$;

create or replace function app._clr_refresh(p_schools bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  for v in select r.id from acad.clearance_run r where r.school_id = any(p_schools) and r.status = 'open'
             and (r.refreshed_at is null or r.refreshed_at < now() - interval '2 minutes') order by r.id limit 20 loop
    perform app.clearance_fill(v);
  end loop;
end $$;

-- ------------------------------------------------------------ 7. Eternity Operations (the campus being worked in)
-- hostel: the area's heads see and mark every student; wardens and hostel staff the students in their rooms.
-- mess: heads every student; mess staff the students on their messes. transport: the transport heads.
create or replace function app._ops_clr_scope(p_area text, p_write boolean) returns bigint[]
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_all boolean;
begin
  if p_area not in ('hostel', 'mess', 'transport') or app.my_staff_id() is null or v_school is null then return '{}'; end if;
  v_all := p_area = any(app.ops_head_areas(p_write));
  if v_all then return array[-1]::bigint[]; end if;        -- every student of the campus
  if p_area = 'hostel' then
    return coalesce((select array_agg(distinct i.student_id) from acad.clearance_item i join acad.clearance_run r on r.id = i.run_id and r.status = 'open'
                      where i.school_id = v_school and app.opsb_sees_student(i.student_id, case when p_write then 'staff' else 'viewer' end)), '{}');
  elsif p_area = 'mess' then
    if p_write and not exists (select 1 from ops.ops_unit u where u.id = any(app.my_ops_unit_ids('staff')) and app.ops_area(u.kind) = 'mess') then return '{}'; end if;
    return app.opsg_mess_student_ids();
  end if;
  return '{}';
end $$;

create or replace function public.ops_clearance(p_area text, p_refresh boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_read bigint[]; v_write bigint[]; j jsonb;
begin
  if p_area not in ('hostel', 'mess', 'transport') then raise exception 'Choose hostel, mess or transport'; end if;
  v_read := app._ops_clr_scope(p_area, false);
  if cardinality(v_read) = 0 then return jsonb_build_object('can', false); end if;
  v_write := app._ops_clr_scope(p_area, true);
  if p_refresh and cardinality(v_write) > 0 then perform app._clr_refresh(array[v_school]); end if;
  j := app._clr_rows(array[v_school], array[p_area], 'ops');
  if v_read <> array[-1]::bigint[] then
    j := jsonb_set(j, '{rows}', coalesce((select jsonb_agg(x) from jsonb_array_elements(j -> 'rows') x where (x ->> 'student_id')::bigint = any(v_read)), '[]'::jsonb));
  end if;
  return j || jsonb_build_object('can', true, 'can_mark', cardinality(v_write) > 0,
    'markable', case when v_write = array[-1]::bigint[] then to_jsonb(true) else to_jsonb(v_write) end);
end $$;

create or replace function public.ops_clearance_mark(p_area text, p_items bigint[], p_status text, p_amount numeric default null, p_note text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_write bigint[];
begin
  if p_area not in ('hostel', 'mess', 'transport') then raise exception 'Choose hostel, mess or transport'; end if;
  v_write := app._ops_clr_scope(p_area, true);
  if cardinality(v_write) = 0 then raise exception 'You cannot mark % clearance', p_area; end if;
  if not app._clr_items_ok(p_items, array[v_school], array[p_area], 'ops') then raise exception 'A row is not a % clearance row of this campus', p_area; end if;
  if v_write <> array[-1]::bigint[] and exists (select 1 from acad.clearance_item i where i.id = any(p_items) and not (i.student_id = any(v_write))) then
    raise exception 'You can mark only the students you look after';
  end if;
  return app._clr_set(p_items, p_status, p_amount, p_note, 'ops');
end $$;

-- ------------------------------------------------------------ 8. Eternity Finance (campuses whose fees these books keep)
create or replace function fin._clr_schools(p_org uuid) returns bigint[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(c.school_id), '{}') from fees.cutover c
   where c.org_id = p_org and c.source = 'fin'
     and (fin.campus_limit(p_org) is null or c.school_id = any(fin.campus_limit(p_org)))
$$;

create or replace function fin.clearance_list(p_org uuid, p_refresh boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_schools bigint[]; v_mark boolean; j jsonb;
begin
  if not fin.has_role(p_org, 'viewer') then raise exception 'Not allowed'; end if;
  v_schools := fin._clr_schools(p_org);
  v_mark := fin.has_role(p_org, 'accountant') and fin.writable(p_org);
  if p_refresh and v_mark and cardinality(v_schools) > 0 then perform app._clr_refresh(v_schools); end if;
  j := app._clr_rows(v_schools, array['fees'], 'finance');
  -- money per student from these books: what is still owed, fines among it, deposits held, and what goes back
  return j || jsonb_build_object('can', true, 'can_mark', v_mark, 'campuses', cardinality(v_schools),
    'money', coalesce((
      with st as (select distinct (x ->> 'student_id')::bigint sid from jsonb_array_elements(j -> 'rows') x),
      ln as (
        select p.campus_student_id sid, h.kind, sum(l.balance) bal, sum(l.paid - l.refunded) held
          from fin.payer p join fin.fee_demand_line l on l.payer_id = p.id and l.org_id = p_org
          join fin.fee_demand d on d.id = l.demand_id and d.status <> 'cancelled'
          join fin.fee_head h on h.id = l.head_id
         where p.org_id = p_org and p.campus_student_id in (select sid from st)
         group by p.campus_student_id, h.kind)
      select jsonb_object_agg(st.sid::text, jsonb_build_object(
               'due', coalesce((select sum(greatest(b.bal, 0)) from ln b where b.sid = st.sid), 0),
               'fines', coalesce((select sum(greatest(b.bal, 0)) from ln b where b.sid = st.sid and b.kind = 'fine'), 0),
               'deposit', coalesce((select sum(greatest(b.held, 0)) from ln b where b.sid = st.sid and b.kind = 'deposit'), 0),
               'refund', greatest(coalesce((select sum(greatest(b.held, 0)) from ln b where b.sid = st.sid and b.kind = 'deposit'), 0)
                                  - coalesce((select sum(greatest(b.bal, 0)) from ln b where b.sid = st.sid), 0), 0)))
        from st), '{}'::jsonb));
end $$;

create or replace function fin.clearance_mark(p_org uuid, p_items bigint[], p_status text, p_amount numeric default null, p_note text default null) returns int
language plpgsql security definer set search_path = '' as $$
begin
  if not fin.has_role(p_org, 'accountant') then raise exception 'Only accountants and the finance head mark accounts clearance'; end if;
  if not fin.writable(p_org) then raise exception 'These books are read-only now'; end if;
  if not app._clr_items_ok(p_items, fin._clr_schools(p_org), array['fees'], 'finance') then raise exception 'A row is not an accounts clearance row of your campuses'; end if;
  return app._clr_set(p_items, p_status, p_amount, p_note, 'finance');
end $$;

-- ------------------------------------------------------------ 9. Eternity Placement (campuses linked to this placement cell)
create or replace function plc._clr_schools(p_org uuid) returns bigint[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct l.school_id), '{}') from core.campus_link l
   where l.target_org = p_org and l.product = 'placement' and l.confirmed
$$;

create or replace function plc.clearance_list(p_org uuid, p_refresh boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_schools bigint[]; v_mark boolean;
begin
  if not plc.has_role(p_org, 'viewer') then raise exception 'Not allowed'; end if;
  v_schools := plc._clr_schools(p_org);
  v_mark := plc.has_role(p_org, 'coordinator') and plc.writable(p_org);
  if p_refresh and v_mark and cardinality(v_schools) > 0 then perform app._clr_refresh(v_schools); end if;
  return app._clr_rows(v_schools, array['placement'], 'placement') || jsonb_build_object('can', true, 'can_mark', v_mark, 'campuses', cardinality(v_schools));
end $$;

create or replace function plc.clearance_mark(p_org uuid, p_items bigint[], p_status text, p_amount numeric default null, p_note text default null) returns int
language plpgsql security definer set search_path = '' as $$
begin
  if not plc.has_role(p_org, 'coordinator') then raise exception 'Only the placement head and coordinators mark placement clearance'; end if;
  if not plc.writable(p_org) then raise exception 'Placement is read-only now'; end if;
  if not app._clr_items_ok(p_items, plc._clr_schools(p_org), array['placement'], 'placement') then raise exception 'A row is not a placement clearance row of your campuses'; end if;
  return app._clr_set(p_items, p_status, p_amount, p_note, 'placement');
end $$;

-- ------------------------------------------------------------ 10. grants
revoke all on function app._clr_home(text, bigint), app._clearance_dues(bigint[]), app._clr_set(bigint[], text, numeric, text, text),
  app._clr_rows(bigint[], text[], text), app._clr_items_ok(bigint[], bigint[], text[], text), app._clr_refresh(bigint[]),
  app._ops_clr_scope(text, boolean), fin._clr_schools(uuid), plc._clr_schools(uuid),
  app.seed_clearance_depts(bigint), app.clearance_fill(bigint) from public, anon, authenticated;
revoke all on function app.clearance_marks(bigint) from public, anon;
grant execute on function app.clearance_marks(bigint) to authenticated;
revoke all on function public.mark_clearance(bigint[], text, numeric, text), public.clearance_board(bigint), public.clearance_dept_homes(),
  public.ops_clearance(text, boolean), public.ops_clearance_mark(text, bigint[], text, numeric, text),
  fin.clearance_list(uuid, boolean), fin.clearance_mark(uuid, bigint[], text, numeric, text),
  plc.clearance_list(uuid, boolean), plc.clearance_mark(uuid, bigint[], text, numeric, text) from public, anon;
grant execute on function public.mark_clearance(bigint[], text, numeric, text), public.clearance_board(bigint), public.clearance_dept_homes(),
  public.ops_clearance(text, boolean), public.ops_clearance_mark(text, bigint[], text, numeric, text),
  fin.clearance_list(uuid, boolean), fin.clearance_mark(uuid, bigint[], text, numeric, text),
  plc.clearance_list(uuid, boolean), plc.clearance_mark(uuid, bigint[], text, numeric, text) to authenticated;
grant execute on function app._clr_home(text, bigint) to service_role;

notify pgrst, 'reload schema';
commit;
