-- =============================================================================
-- 0481: graduation, part 2 - clearance (no-dues) for a graduation batch.
--   * departments (library, hostel, fees, laboratory, sports, exam cell by default;
--     the institution adds, renames, switches off and says who marks each one:
--     position types and/or named staff). The office (Registrar) and the head mark any.
--   * a clearance run per batch: one row per student and department. Each department
--     marks clear, or due with an amount and a note.
--   * automatic dues where CampusTwin holds the data (app.student_open_dues, the same
--     sources the campus-transfer no-dues check in 0175 reads, now with amounts):
--       fees    unpaid fee invoices (mess bills posted to fees are counted under hostel)
--       library books not returned, unpaid library fines
--       hostel  room not vacated, unpaid or unposted mess bills
--       exams   open malpractice report, pending revaluation or supplementary, scripts in valuation
--     A row nobody has decided follows the automatic check (due when something is open,
--     clear when nothing is); once a department marks it, its decision stands until it
--     is reset to automatic.
--   * the student sees their own clearance; parents of college students are not involved.
-- transfer_student (0175) keeps its own inline check; it is not changed here.
-- =============================================================================
begin;

create table if not exists public.clearance_dept (
  id            bigint generated always as identity primary key,
  school_id     bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  code          text not null check (code ~ '^[a-z][a-z0-9_]{1,23}$'),
  name          text not null check (char_length(name) between 1 and 60),
  source        text not null default 'none' check (source in ('none', 'library', 'hostel', 'fees', 'exams')),
  access_types  text[] not null default '{}',
  staff_ids     bigint[] not null default '{}',
  active        boolean not null default true,
  sort          smallint not null default 50,
  unique (school_id, code)
);
create table if not exists public.clearance_run (
  id         bigint generated always as identity primary key,
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  batch_id   bigint not null unique references public.graduation_batch(id) on delete cascade,
  status     text not null default 'open' check (status in ('open', 'closed')),
  closes_on  date,
  note       text check (note is null or char_length(note) <= 300),
  opened_by  bigint references public.staff(id) on delete set null,
  opened_at  timestamptz not null default now(),
  refreshed_at timestamptz
);
create table if not exists public.clearance_item (
  id           bigint generated always as identity primary key,
  school_id    bigint not null references public.school(id) on delete cascade,
  run_id       bigint not null references public.clearance_run(id) on delete cascade,
  student_id   bigint not null references public.student(id) on delete cascade,
  dept_id      bigint not null references public.clearance_dept(id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending', 'clear', 'due')),
  amount       numeric(12,2) check (amount is null or amount >= 0),
  note         text check (note is null or char_length(note) <= 300),
  auto_amount  numeric(12,2),
  auto_note    text,
  decided_by   bigint references public.staff(id) on delete set null,
  decided_at   timestamptz,
  unique (run_id, student_id, dept_id)
);
create index if not exists idx_clearance_item_student on public.clearance_item (student_id);
create index if not exists idx_clearance_item_dept on public.clearance_item (run_id, dept_id);

-- ---- who marks a department ---------------------------------------------------------
create or replace function app.clearance_marks(p_dept bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.grad_admin() or exists (
    select 1 from public.clearance_dept d where d.id = p_dept and d.school_id = public.current_school_id() and d.active
      and (app.my_access_types() && d.access_types or (app.my_staff_id() is not null and app.my_staff_id() = any(d.staff_ids))));
$$;
-- marks at least one department here
create or replace function app.clearance_any() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_higher_ed(public.current_school_id()) and (app.grad_reader() or exists (
    select 1 from public.clearance_dept d where d.school_id = public.current_school_id() and d.active
      and (app.my_access_types() && d.access_types or (app.my_staff_id() is not null and app.my_staff_id() = any(d.staff_ids)))));
$$;
revoke all on function app.clearance_marks(bigint), app.clearance_any() from public, anon;
grant execute on function app.clearance_marks(bigint), app.clearance_any() to authenticated;

create or replace function app.clearance_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_higher_ed(new.school_id) then raise exception 'Graduation clearance is for colleges and universities'; end if;
  if tg_table_name = 'clearance_dept' then
    if exists (select 1 from unnest(new.staff_ids) x where not exists (select 1 from public.staff s where s.id = x and s.school_id = new.school_id)) then
      raise exception 'A chosen staff member is not at this institution';
    end if;
  end if;
  if tg_table_name = 'clearance_run' then
    if not exists (select 1 from public.graduation_batch b where b.id = new.batch_id and b.school_id = new.school_id) then raise exception 'Unknown batch'; end if;
  end if;
  return new;
end $$;
revoke all on function app.clearance_guard() from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['clearance_dept', 'clearance_run', 'clearance_item'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke truncate, trigger, references on public.%I from authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
  foreach t in array array['clearance_dept', 'clearance_run'] loop
    execute format('drop trigger if exists trg_clearance_guard on public.%I', t);
    execute format('create trigger trg_clearance_guard before insert or update on public.%I for each row execute function app.clearance_guard()', t);
  end loop;
end $$;
-- departments: any staff member reads the list; graduation admins change it
grant select, insert, update, delete on public.clearance_dept to authenticated;
drop policy if exists cd_read on public.clearance_dept;
create policy cd_read on public.clearance_dept for select to authenticated using (app.my_staff_id() is not null or app.me_student() is not null);
drop policy if exists cd_write on public.clearance_dept;
create policy cd_write on public.clearance_dept for all to authenticated using ((select app.grad_admin())) with check ((select app.grad_admin()));
-- runs and items: written only through the functions below
grant select on public.clearance_run, public.clearance_item to authenticated;
revoke insert, update, delete on public.clearance_run, public.clearance_item from authenticated;
drop policy if exists cr_read on public.clearance_run;
create policy cr_read on public.clearance_run for select to authenticated
  using ((select app.clearance_any()) or exists (select 1 from public.clearance_item i where i.run_id = clearance_run.id and app.owns_student(i.student_id)));
drop policy if exists ci_read on public.clearance_item;
create policy ci_read on public.clearance_item for select to authenticated
  using ((select app.grad_reader()) or app.clearance_marks(dept_id) or app.owns_student(student_id));

do $$ declare t record; begin
  for t in select * from (values ('clearance_dept', 'Clearance department'), ('clearance_run', 'Graduation clearance'), ('clearance_item', 'Clearance for a student')) x(tbl, words) loop
    execute format('drop trigger if exists trg_log_change on public.%I', t.tbl);
    execute format('create trigger trg_log_change after insert or update or delete on public.%I for each row execute function public.log_change(%L)', t.tbl, t.words);
  end loop;
end $$;

-- ---- default departments ----------------------------------------------------------------
create or replace function app.seed_clearance_depts(p_school bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if exists (select 1 from public.clearance_dept where school_id = p_school) then return 0; end if;
  insert into public.clearance_dept (school_id, code, name, source, access_types, sort) values
    (p_school, 'library', 'Library', 'library', '{librarian}', 10),
    (p_school, 'hostel', 'Hostel and mess', 'hostel', '{student_affairs}', 20),
    (p_school, 'fees', 'Accounts (fees)', 'fees', '{finance_head}', 30),
    (p_school, 'lab', 'Laboratories', 'none', '{dept_head}', 40),
    (p_school, 'sports', 'Sports', 'none', '{}', 50),
    (p_school, 'exams', 'Exam cell', 'exams', '{exams_head,exams_deputy,exams_staff}', 60);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.seed_clearance_depts(bigint) from public, anon, authenticated;

create or replace function public.ensure_clearance_depts() returns int
language plpgsql security definer set search_path = '' as $$
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head set up clearance'; end if;
  return app.seed_clearance_depts(public.current_school_id());
end $$;
revoke all on function public.ensure_clearance_depts() from public, anon;
grant execute on function public.ensure_clearance_depts() to authenticated;

-- ---- what is open for a set of students, by source (set-based; no permission check) ------------
create or replace function app.student_open_dues(p_students bigint[])
returns table (student_id bigint, source text, amount numeric, note text)
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return query execute $q$
  with ids as (select distinct unnest($1) sid),
  mess as (
    select b.student_id, b.fee_invoice_id,
      case when b.fee_invoice_id is null then b.amount
           when i.status in ('due', 'part') then greatest(i.amount - i.paid_amount, 0) else 0 end bal
    from public.mess_bill b left join public.fee_invoice i on i.id = b.fee_invoice_id
    where b.student_id in (select sid from ids) and b.status = 'posted'),
  fees as (
    select i.student_id, sum(greatest(i.amount - i.paid_amount, 0)) amt, count(*) n
    from public.fee_invoice i
    where i.student_id in (select sid from ids) and i.status in ('due', 'part')
      and not exists (select 1 from public.mess_bill b where b.fee_invoice_id = i.id)
    group by i.student_id),
  lib as (
    select l.student_id, count(*) filter (where l.returned_on is null) books,
      coalesce(sum(l.fine_amount) filter (where l.fine_amount > 0 and not coalesce(l.fine_paid, false) and not coalesce(l.fine_waived, false)), 0) fine
    from public.library_issue l where l.student_id in (select sid from ids)
    group by l.student_id),
  hostel as (
    select x.sid student_id,
      exists (select 1 from public.hostel_allocation h where h.student_id = x.sid and (h.to_date is null or h.to_date >= current_date)) room,
      coalesce((select sum(m.bal) from mess m where m.student_id = x.sid), 0) mess_due
    from ids x),
  ex as (
    select x.sid student_id, array_remove(array[
      case when exists (select 1 from public.exam_incident i where i.student_id = x.sid and i.status = 'open') then 'malpractice report open' end,
      case when exists (select 1 from public.reval_request r where r.student_id = x.sid and r.status = 'pending') then 'revaluation pending' end,
      case when exists (select 1 from public.supp_registration r where r.student_id = x.sid and r.status in ('pending', 'registered') and r.result_id is null) then 'supplementary exam pending' end,
      case when exists (select 1 from public.exam_script s where s.student_id = x.sid and s.status <> 'decoded') then 'answer scripts still in valuation' end], null) items
    from ids x)
  select f.student_id, 'fees'::text, f.amt, f.n || ' unpaid fee invoice' || case when f.n > 1 then 's' else '' end from fees f where f.amt > 0
  union all
  select l.student_id, 'library', l.fine, concat_ws('; ', case when l.books > 0 then l.books || ' book' || case when l.books > 1 then 's' else '' end || ' not returned' end,
                                                     case when l.fine > 0 then 'unpaid fines' end)
  from lib l where l.books > 0 or l.fine > 0
  union all
  select h.student_id, 'hostel', h.mess_due, concat_ws('; ', case when h.room then 'room not vacated' end, case when h.mess_due > 0 then 'mess bills unpaid' end)
  from hostel h where h.room or h.mess_due > 0
  union all
  select e.student_id, 'exams', 0::numeric, array_to_string(e.items, '; ') from ex e where cardinality(e.items) > 0
  $q$ using p_students;
end $fn$;
revoke all on function app.student_open_dues(bigint[]) from public, anon, authenticated;

-- ---- running a clearance ----------------------------------------------------------------
-- rows for every student x active department, then the automatic check on undecided rows
create or replace function app.clearance_fill(p_run bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.clearance_run; v_ids bigint[];
begin
  select * into v from public.clearance_run where id = p_run;
  v_ids := app.grad_batch_students(v.batch_id);
  perform set_config('audit.quiet', 'on', true);
  insert into public.clearance_item (school_id, run_id, student_id, dept_id)
  select v.school_id, p_run, x, d.id from unnest(v_ids) x cross join public.clearance_dept d
  where d.school_id = v.school_id and d.active
  on conflict (run_id, student_id, dept_id) do nothing;
  with dues as (
    select o.student_id, o.source, sum(o.amount) amount, string_agg(o.note, '; ') note from app.student_open_dues(v_ids) o group by o.student_id, o.source),
  tgt as (
    select i.id, du.amount, du.note, du.student_id is not null has
    from public.clearance_item i join public.clearance_dept d on d.id = i.dept_id and d.source <> 'none'
    left join dues du on du.student_id = i.student_id and du.source = d.source
    where i.run_id = p_run and i.decided_by is null)
  update public.clearance_item i
     set status = case when t.has then 'due' else 'clear' end,
         auto_amount = case when t.has then nullif(t.amount, 0) end,
         auto_note = t.note
    from tgt t where i.id = t.id;
  update public.clearance_run set refreshed_at = now() where id = p_run;
  perform set_config('audit.quiet', 'off', true);
end $$;
revoke all on function app.clearance_fill(bigint) from public, anon, authenticated;

create or replace function public.open_clearance(p_batch bigint, p_closes_on date default null, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_run bigint; v_name text;
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head start a clearance'; end if;
  select name into v_name from public.graduation_batch where id = p_batch and school_id = v_school;
  if v_name is null then raise exception 'Unknown batch'; end if;
  if exists (select 1 from public.clearance_run where batch_id = p_batch) then raise exception 'This batch already has a clearance; open it instead'; end if;
  perform app.seed_clearance_depts(v_school);
  insert into public.clearance_run (school_id, batch_id, closes_on, note, opened_by)
  values (v_school, p_batch, p_closes_on, left(nullif(trim(coalesce(p_note, '')), ''), 300), app.my_staff_id()) returning id into v_run;
  perform app.clearance_fill(v_run);
  return v_run;
end $$;
revoke all on function public.open_clearance(bigint, date, text) from public, anon;
grant execute on function public.open_clearance(bigint, date, text) to authenticated;

-- check again: new students or departments get rows, undecided rows follow the data
create or replace function public.refresh_clearance(p_run bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.clearance_run where id = p_run and school_id = public.current_school_id() and status = 'open') then raise exception 'This clearance is not open'; end if;
  if not app.clearance_any() then raise exception 'Only clearance departments and the Registrar check dues'; end if;
  perform app.clearance_fill(p_run);
end $$;
revoke all on function public.refresh_clearance(bigint) from public, anon;
grant execute on function public.refresh_clearance(bigint) to authenticated;

-- a department marks rows: clear, due (amount and/or note), or back to automatic
create or replace function public.mark_clearance(p_items bigint[], p_status text, p_amount numeric default null, p_note text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); n int; v_run bigint; v_note text := left(nullif(trim(coalesce(p_note, '')), ''), 300);
begin
  if p_status not in ('clear', 'due', 'automatic') then raise exception 'Mark clear, due, or automatic'; end if;
  if p_status = 'due' and coalesce(p_amount, 0) <= 0 and v_note is null then raise exception 'Say what is due: an amount or a note'; end if;
  if p_amount is not null and p_amount < 0 then raise exception 'The amount cannot be negative'; end if;
  if cardinality(coalesce(p_items, '{}')) = 0 then return 0; end if;
  if exists (select 1 from unnest(p_items) x left join public.clearance_item i on i.id = x left join public.clearance_run r on r.id = i.run_id
             where i.id is null or i.school_id <> v_school or r.status <> 'open') then
    raise exception 'A row is not in an open clearance here';
  end if;
  if exists (select 1 from (select distinct i.dept_id from public.clearance_item i where i.id = any(p_items)) d where not app.clearance_marks(d.dept_id)) then
    raise exception 'You can mark only your own department';
  end if;
  perform set_config('audit.quiet', 'on', true);
  update public.clearance_item i
     set status = case when p_status = 'automatic' then 'pending' else p_status end,
         amount = case when p_status = 'due' then p_amount end,
         note = case when p_status = 'automatic' then null else v_note end,
         decided_by = case when p_status = 'automatic' then null else app.my_staff_id() end,
         decided_at = case when p_status = 'automatic' then null else now() end
   where i.id = any(p_items) and i.school_id = v_school;
  get diagnostics n = row_count;
  perform set_config('audit.quiet', 'off', true);
  select min(run_id) into v_run from public.clearance_item where id = any(p_items);
  if p_status = 'automatic' then perform app.clearance_fill(v_run); end if;
  perform app.grad_audit(v_school, 'changed', 'Clearance for students', v_run,
    'Marked ' || p_status || ' for ' || n || ' row' || case when n = 1 then '' else 's' end || coalesce(': ' || v_note, ''), array['status']);
  return n;
end $$;
revoke all on function public.mark_clearance(bigint[], text, numeric, text) from public, anon;
grant execute on function public.mark_clearance(bigint[], text, numeric, text) to authenticated;

create or replace function public.close_clearance(p_run bigint, p_open boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head close a clearance'; end if;
  update public.clearance_run set status = case when p_open then 'open' else 'closed' end where id = p_run and school_id = public.current_school_id();
  if not found then raise exception 'Unknown clearance'; end if;
end $$;
revoke all on function public.close_clearance(bigint, boolean) from public, anon;
grant execute on function public.close_clearance(bigint, boolean) to authenticated;

-- the board: one row per student with each department's state (departments see all, mark their own)
create or replace function public.clearance_board(p_run bigint)
returns table (student_id bigint, full_name text, admission_no text, all_clear boolean, dues numeric, items jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.clearance_run where id = p_run and school_id = public.current_school_id()) then raise exception 'Unknown clearance'; end if;
  if not app.clearance_any() then raise exception 'Only clearance departments and the Registrar see the clearance'; end if;
  return query
  select s.id, s.full_name, s.admission_no, bool_and(i.status = 'clear'),
         coalesce(sum(coalesce(i.amount, i.auto_amount)) filter (where i.status = 'due'), 0),
         jsonb_agg(jsonb_build_object('id', i.id, 'dept_id', d.id, 'dept', d.name, 'status', i.status, 'amount', coalesce(i.amount, i.auto_amount),
                                      'note', coalesce(i.note, i.auto_note), 'manual', i.decided_by is not null) order by d.sort, d.id)
  from public.clearance_item i join public.clearance_dept d on d.id = i.dept_id join public.student s on s.id = i.student_id
  where i.run_id = p_run
  group by s.id, s.full_name, s.admission_no
  order by s.full_name;
end $$;
revoke all on function public.clearance_board(bigint) from public, anon;
grant execute on function public.clearance_board(bigint) to authenticated;

-- a student's own clearance (latest run)
create or replace function public.student_clearance(p_student bigint)
returns table (run_id bigint, run_status text, closes_on date, dept text, status text, amount numeric, note text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.status, r.closes_on, d.name, i.status, coalesce(i.amount, i.auto_amount), coalesce(i.note, i.auto_note)
  from public.clearance_item i join public.clearance_run r on r.id = i.run_id join public.clearance_dept d on d.id = i.dept_id
  where i.student_id = p_student and i.school_id = public.current_school_id()
    and (app.owns_student(p_student) or app.grad_reader() or public.staff_sees_student(p_student))
    and r.id = (select max(i2.run_id) from public.clearance_item i2 where i2.student_id = p_student)
  order by d.sort, d.id;
$$;
revoke all on function public.student_clearance(bigint) from public, anon;
grant execute on function public.student_clearance(bigint) to authenticated;
commit;
notify pgrst, 'reload schema';
