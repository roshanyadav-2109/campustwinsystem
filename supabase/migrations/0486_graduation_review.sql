-- =============================================================================
-- 0486: graduation review fixes.
--   * building the convocation roll checks the clearance's dues again first (an open clearance),
--     so a fine raised since the last check keeps the student off the roll;
--   * the clearance board shows a department its own amounts and notes and only the state of the
--     others (as the row policy does); graduation readers still see everything;
--   * e-portfolio: teachers who teach the student's section this year and the student's mentor also
--     read the student's non-private items and verify them;
--   * a convocation becomes "done" only through mark_convocation_graduated; changing medals or class
--     thresholds re-ranks the roll straight away;
--   * bulk marking (conditions, clearance) works out the caller once, not per row; the automatic dues check
--     is fully set-based (5,000 students in time).
-- =============================================================================
begin;
create or replace function public.build_convocation_roll(p_conv bigint, p_batch bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); c public.convocation; v_run bigint; v_ids bigint[]; v_add int; v_drop int; v_other int;
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head build the convocation roll'; end if;
  select * into c from public.convocation where id = p_conv and school_id = v_school;
  if c.id is null then raise exception 'Unknown convocation'; end if;
  if c.status <> 'draft' then raise exception 'The roll is final; set the convocation back to draft to change it'; end if;
  if not exists (select 1 from public.graduation_batch where id = p_batch and school_id = v_school) then raise exception 'Unknown batch'; end if;
  select id into v_run from public.clearance_run where batch_id = p_batch;
  if v_run is null then raise exception 'Start the clearance for this batch first'; end if;
  -- dues may have appeared since the last check: check again first while the clearance is open
  if exists (select 1 from public.clearance_run where id = v_run and status = 'open') then perform app.clearance_fill(v_run); end if;
  v_ids := app.grad_batch_students(p_batch);
  perform set_config('audit.quiet', 'on', true);
  create temp table if not exists _conv_ok (student_id bigint primary key, programme_id bigint, degree_title text, cgpa numeric, credits numeric, first_attempt boolean) on commit drop;
  truncate pg_temp._conv_ok;
  insert into pg_temp._conv_ok
  select a.student_id, a.programme_id, coalesce(a.degree_title, p.name), a.cgpa, a.credits_earned,
         not exists (select 1 from public.course_result cr where cr.student_id = a.student_id and (not cr.passed or cr.attempt > 1 or cr.kind = 'supplementary'))
  from app.degree_audit_rows(v_ids) a left join public.programme p on p.id = a.programme_id
  where a.eligible
    and exists (select 1 from public.clearance_item i where i.run_id = v_run and i.student_id = a.student_id)
    and not exists (select 1 from public.clearance_item i where i.run_id = v_run and i.student_id = a.student_id and i.status <> 'clear');
  -- already on another convocation's roll: left where they are
  select count(*) into v_other from pg_temp._conv_ok o join public.convocation_entry e on e.student_id = o.student_id and e.school_id = v_school and e.convocation_id <> p_conv;
  delete from public.convocation_entry e where e.convocation_id = p_conv and e.batch_id = p_batch and e.graduated_at is null
    and not exists (select 1 from pg_temp._conv_ok o where o.student_id = e.student_id);
  get diagnostics v_drop = row_count;
  insert into public.convocation_entry (school_id, convocation_id, student_id, batch_id, programme_id, degree_title, cgpa, credits, first_attempt)
  select v_school, p_conv, o.student_id, p_batch, o.programme_id, o.degree_title, o.cgpa, o.credits, o.first_attempt from pg_temp._conv_ok o
  where not exists (select 1 from public.convocation_entry e where e.student_id = o.student_id and e.school_id = v_school)
  on conflict (school_id, student_id) do nothing;
  get diagnostics v_add = row_count;
  -- grades may have changed (revaluation): refresh the figures of those still on this roll, keeping a typed degree title
  update public.convocation_entry e set cgpa = o.cgpa, credits = o.credits, first_attempt = o.first_attempt
    from pg_temp._conv_ok o where e.convocation_id = p_conv and e.student_id = o.student_id and e.graduated_at is null;
  perform app.convocation_order(p_conv);
  perform set_config('audit.quiet', 'off', true);
  perform app.grad_audit(v_school, 'changed', 'Convocation roll', p_conv, c.title || ': ' || v_add || ' added, ' || v_drop || ' removed', array['roll']);
  return jsonb_build_object('added', v_add, 'removed', v_drop, 'elsewhere', v_other,
                            'on_roll', (select count(*) from public.convocation_entry where convocation_id = p_conv));
end $$;
revoke all on function public.build_convocation_roll(bigint, bigint) from public, anon;
grant execute on function public.build_convocation_roll(bigint, bigint) to authenticated;

create or replace function public.clearance_board(p_run bigint)
returns table (student_id bigint, full_name text, admission_no text, all_clear boolean, dues numeric, items jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare v_reader boolean := app.grad_reader();
begin
  if not exists (select 1 from public.clearance_run where id = p_run and school_id = public.current_school_id()) then raise exception 'Unknown clearance'; end if;
  if not app.clearance_any() then raise exception 'Only clearance departments and the Registrar see the clearance'; end if;
  -- graduation readers see every department's amounts and notes; a department sees its own, and only the state of the others
  return query
  with vis as materialized (select d.id, (v_reader or app.clearance_marks(d.id)) full_view from public.clearance_dept d where d.school_id = public.current_school_id())
  select s.id, s.full_name, s.admission_no, bool_and(i.status = 'clear'),
         coalesce(sum(coalesce(i.amount, i.auto_amount)) filter (where i.status = 'due' and v.full_view), 0),
         jsonb_agg(jsonb_build_object('id', i.id, 'dept_id', d.id, 'dept', d.name, 'status', i.status,
                                      'amount', case when v.full_view then coalesce(i.amount, i.auto_amount) end,
                                      'note', case when v.full_view then coalesce(i.note, i.auto_note) end, 'manual', i.decided_by is not null) order by d.sort, d.id)
  from public.clearance_item i join public.clearance_dept d on d.id = i.dept_id join vis v on v.id = d.id join public.student s on s.id = i.student_id
  where i.run_id = p_run
  group by s.id, s.full_name, s.admission_no
  order by s.full_name;
end $$;
revoke all on function public.clearance_board(bigint) from public, anon;
grant execute on function public.clearance_board(bigint) to authenticated;

create or replace function app.portfolio_staff_reads(p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.my_staff_id() is not null and (public.staff_sees_student(p_student) or coalesce(app.is_head(), false) or coalesce(app.is_management(), false)
         or app.teaches_section(app.student_section(p_student)) or app.mentors_student(p_student));
$$;
revoke all on function app.portfolio_staff_reads(bigint) from public, anon;
grant execute on function app.portfolio_staff_reads(bigint) to authenticated;

create or replace function app.convocation_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_higher_ed(new.school_id) then raise exception 'Convocation is for colleges and universities'; end if;
  if tg_table_name = 'convocation' then
    if not (new.distinction_cgpa >= new.first_cgpa and new.first_cgpa >= new.second_cgpa) then raise exception 'Distinction needs the highest CGPA, then first class, then second class'; end if;
    if tg_op = 'UPDATE' and old.status = 'done' and (new.status <> 'done' or new.held_on <> old.held_on) then raise exception 'This convocation is over; its date and status stay'; end if;
    if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') and new.graduated_at is null then
      raise exception 'Use "Mark everyone graduated" to finish a convocation';
    end if;
  end if;
  return new;
end $$;
revoke all on function app.convocation_guard() from public, anon, authenticated;

create or replace function app.convocation_rerank() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'done' and (new.medals, new.medal_first_attempt, new.distinction_cgpa, new.first_cgpa, new.second_cgpa)
       is distinct from (old.medals, old.medal_first_attempt, old.distinction_cgpa, old.first_cgpa, old.second_cgpa) then
    perform app.convocation_order(new.id);
  end if;
  return null;
end $$;
revoke all on function app.convocation_rerank() from public, anon, authenticated;
drop trigger if exists trg_convocation_rerank on public.convocation;
create trigger trg_convocation_rerank after update on public.convocation for each row execute function app.convocation_rerank();
create or replace function public.set_grad_extra(p_extra bigint, p_students bigint[], p_met boolean, p_note text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); n int; v_label text; v_staff bigint := app.my_staff_id();
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head record graduation conditions'; end if;
  select label into v_label from public.graduation_rule_extra where id = p_extra and school_id = v_school;
  if v_label is null then raise exception 'Unknown condition'; end if;
  if exists (select 1 from unnest(p_students) x where not exists (select 1 from public.student s where s.id = x and s.school_id = v_school)) then
    raise exception 'A student is not at this institution';
  end if;
  perform set_config('audit.quiet', 'on', true);
  insert into public.graduation_extra_status (school_id, extra_id, student_id, met, note, decided_by)
  select v_school, p_extra, x, p_met, left(nullif(trim(coalesce(p_note, '')), ''), 200), v_staff from unnest(p_students) x
  on conflict (extra_id, student_id) do update set met = excluded.met, note = excluded.note, decided_by = excluded.decided_by, decided_at = now();
  get diagnostics n = row_count;
  perform set_config('audit.quiet', 'off', true);
  perform app.grad_audit(v_school, 'changed', 'Graduation condition for students', p_extra,
    v_label || ': ' || case when p_met then 'met' else 'not met' end || ' for ' || n || ' student' || case when n = 1 then '' else 's' end, array['met']);
  return n;
end $$;
revoke all on function public.set_grad_extra(bigint, bigint[], boolean, text) from public, anon;
grant execute on function public.set_grad_extra(bigint, bigint[], boolean, text) to authenticated;

create or replace function public.mark_clearance(p_items bigint[], p_status text, p_amount numeric default null, p_note text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); n int; v_run bigint; v_staff bigint := app.my_staff_id(); v_depts bigint[]; v_dept bigint; v_note text := left(nullif(trim(coalesce(p_note, '')), ''), 300);
begin
  if p_status not in ('clear', 'due', 'automatic') then raise exception 'Mark clear, due, or automatic'; end if;
  if p_status = 'due' and coalesce(p_amount, 0) <= 0 and v_note is null then raise exception 'Say what is due: an amount or a note'; end if;
  if p_amount is not null and p_amount < 0 then raise exception 'The amount cannot be negative'; end if;
  if cardinality(coalesce(p_items, '{}')) = 0 then return 0; end if;
  if exists (select 1 from unnest(p_items) x left join public.clearance_item i on i.id = x left join public.clearance_run r on r.id = i.run_id
             where i.id is null or i.school_id <> v_school or r.status <> 'open') then
    raise exception 'A row is not in an open clearance here';
  end if;
  -- the departments of these rows, worked out once; then the caller's right to each (not per row)
  select coalesce(array_agg(distinct i.dept_id), '{}') into v_depts from public.clearance_item i where i.id in (select unnest(p_items));
  foreach v_dept in array v_depts loop
    if not app.clearance_marks(v_dept) then raise exception 'You can mark only your own department'; end if;
  end loop;
  perform set_config('audit.quiet', 'on', true);
  update public.clearance_item i
     set status = case when p_status = 'automatic' then 'pending' else p_status end,
         amount = case when p_status = 'due' then p_amount end,
         note = case when p_status = 'automatic' then null else v_note end,
         decided_by = case when p_status = 'automatic' then null else v_staff end,
         decided_at = case when p_status = 'automatic' then null else now() end
   where i.id in (select unnest(p_items)) and i.school_id = v_school;
  get diagnostics n = row_count;
  perform set_config('audit.quiet', 'off', true);
  select min(run_id) into v_run from public.clearance_item where id in (select unnest(p_items));
  if p_status = 'automatic' then perform app.clearance_fill(v_run); end if;
  perform app.grad_audit(v_school, 'changed', 'Clearance for students', v_run,
    'Marked ' || p_status || ' for ' || n || ' row' || case when n = 1 then '' else 's' end || coalesce(': ' || v_note, ''), array['status']);
  return n;
end $$;
revoke all on function public.mark_clearance(bigint[], text, numeric, text) from public, anon;
grant execute on function public.mark_clearance(bigint[], text, numeric, text) to authenticated;

-- what is open for a set of students, by source: the same checks as 0481, every one set-based (no per-student lookups)
create or replace function app.student_open_dues(p_students bigint[])
returns table (student_id bigint, source text, amount numeric, note text)
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return query execute $q$
  with ids as materialized (select distinct unnest($1) sid),
  mess as (
    select b.student_id,
      sum(case when b.fee_invoice_id is null then b.amount
               when i.status in ('due', 'part') then greatest(i.amount - i.paid_amount, 0) else 0 end) bal
    from public.mess_bill b left join public.fee_invoice i on i.id = b.fee_invoice_id
    where b.student_id in (select sid from ids) and b.status = 'posted'
    group by b.student_id),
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
  room as (select distinct h.student_id from public.hostel_allocation h where h.student_id in (select sid from ids) and (h.to_date is null or h.to_date >= current_date)),
  hostel as (
    select coalesce(r.student_id, m.student_id) student_id, r.student_id is not null room, coalesce(m.bal, 0) mess_due
    from room r full join (select * from mess where bal > 0) m on m.student_id = r.student_id),
  ex as (
    select x.student_id, string_agg(x.label, '; ' order by x.o) items from (
      select distinct i.student_id, 1 o, 'malpractice report open' label from public.exam_incident i where i.student_id in (select sid from ids) and i.status = 'open'
      union select distinct r.student_id, 2, 'revaluation pending' from public.reval_request r where r.student_id in (select sid from ids) and r.status = 'pending'
      union select distinct r.student_id, 3, 'supplementary exam pending' from public.supp_registration r where r.student_id in (select sid from ids) and r.status in ('pending', 'registered') and r.result_id is null
      union select distinct s.student_id, 4, 'answer scripts still in valuation' from public.exam_script s where s.student_id in (select sid from ids) and s.status <> 'decoded') x
    group by x.student_id)
  select f.student_id, 'fees'::text, f.amt, f.n || ' unpaid fee invoice' || case when f.n > 1 then 's' else '' end from fees f where f.amt > 0
  union all
  select l.student_id, 'library', l.fine, concat_ws('; ', case when l.books > 0 then l.books || ' book' || case when l.books > 1 then 's' else '' end || ' not returned' end,
                                                     case when l.fine > 0 then 'unpaid fines' end)
  from lib l where l.books > 0 or l.fine > 0
  union all
  select h.student_id, 'hostel', h.mess_due, concat_ws('; ', case when h.room then 'room not vacated' end, case when h.mess_due > 0 then 'mess bills unpaid' end)
  from hostel h
  union all
  select e.student_id, 'exams', 0::numeric, e.items from ex e
  $q$ using p_students;
end $fn$;
revoke all on function app.student_open_dues(bigint[]) from public, anon, authenticated;

-- rows and the automatic check in one statement: new rows are written with their automatic state straight away,
-- existing undecided rows are rewritten only when their state changes
create or replace function app.clearance_fill(p_run bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.clearance_run; v_ids bigint[];
begin
  select * into v from public.clearance_run where id = p_run;
  v_ids := app.grad_batch_students(v.batch_id);
  perform set_config('audit.quiet', 'on', true);
  with dues as materialized (
    select o.student_id, o.source, sum(o.amount) amount, string_agg(o.note, '; ') note from app.student_open_dues(v_ids) o group by o.student_id, o.source),
  want as materialized (
    select x sid, d.id dept_id, d.source, du.student_id is not null has, du.amount, du.note
    from unnest(v_ids) x cross join public.clearance_dept d
    left join dues du on du.student_id = x and du.source = d.source
    where d.school_id = v.school_id and d.active),
  ins as (
    insert into public.clearance_item (school_id, run_id, student_id, dept_id, status, auto_amount, auto_note)
    select v.school_id, p_run, w.sid, w.dept_id,
           case when w.source = 'none' then 'pending' when w.has then 'due' else 'clear' end,
           case when w.has then nullif(w.amount, 0) end, w.note
    from want w
    on conflict (run_id, student_id, dept_id) do nothing
    returning 1)
  update public.clearance_item i
     set status = case when w.has then 'due' else 'clear' end,
         auto_amount = case when w.has then nullif(w.amount, 0) end,
         auto_note = w.note
    from want w
   where i.run_id = p_run and i.student_id = w.sid and i.dept_id = w.dept_id and w.source <> 'none' and i.decided_by is null
     and (i.status, i.auto_amount, i.auto_note) is distinct from (case when w.has then 'due' else 'clear' end, case when w.has then nullif(w.amount, 0) end, w.note);
  update public.clearance_run set refreshed_at = now() where id = p_run;
  perform set_config('audit.quiet', 'off', true);
end $$;
revoke all on function app.clearance_fill(bigint) from public, anon, authenticated;
commit;
notify pgrst, 'reload schema';
