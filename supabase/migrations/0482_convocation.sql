-- =============================================================================
-- 0482: graduation, part 3 - convocation.
--   * a convocation (title, date, venue, until when students choose, class/division
--     thresholds, how many medals per programme, medals only for students who passed
--     every course at the first attempt).
--   * the roll is built per batch: degree audit Eligible AND every clearance row clear.
--     Re-building adds newly eligible students and drops ones no longer eligible (never
--     a graduated one). Rank within the programme by CGPA (ties share a rank); gold,
--     silver, bronze (then "Medal 4"...) for the top ones; class/division from CGPA;
--     seat numbers by programme and rank.
--   * the student chooses to attend in person or receive the degree in absentia.
--   * "mark as graduated": the student's status becomes alumni (left on the convocation
--     date) and a promotion row "graduated" is kept for the batch's year, as Promotion does;
--     nothing is sent to the Alumni product.
-- =============================================================================
begin;

create table if not exists public.convocation (
  id                bigint generated always as identity primary key,
  school_id         bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  title             text not null check (char_length(title) between 1 and 120),
  held_on           date not null,
  venue             text check (venue is null or char_length(venue) <= 160),
  choice_until      date,
  status            text not null default 'draft' check (status in ('draft', 'final', 'done')),
  medals            smallint not null default 3 check (medals between 0 and 10),
  medal_first_attempt boolean not null default true,
  distinction_cgpa  numeric(4,2) not null default 7.5 check (distinction_cgpa between 0 and 10),
  first_cgpa        numeric(4,2) not null default 6.5 check (first_cgpa between 0 and 10),
  second_cgpa       numeric(4,2) not null default 5.5 check (second_cgpa between 0 and 10),
  graduated_at      timestamptz,
  created_at        timestamptz not null default now()
);
create table if not exists public.convocation_entry (
  id              bigint generated always as identity primary key,
  school_id       bigint not null references public.school(id) on delete cascade,
  convocation_id  bigint not null references public.convocation(id) on delete cascade,
  student_id      bigint not null references public.student(id) on delete cascade,
  batch_id        bigint references public.graduation_batch(id) on delete set null,
  programme_id    bigint references public.programme(id) on delete set null,
  degree_title    text not null,
  division        text,
  cgpa            numeric(4,2),
  credits         numeric(6,1),
  first_attempt   boolean not null default true,
  rank            int,
  medal           text,
  seat_no         int,
  attendance      text not null default 'undecided' check (attendance in ('undecided', 'in_person', 'in_absentia')),
  chosen_at       timestamptz,
  graduated_at    timestamptz,
  unique (school_id, student_id)
);
create index if not exists idx_convocation_entry_conv on public.convocation_entry (convocation_id);

create or replace function app.convocation_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_higher_ed(new.school_id) then raise exception 'Convocation is for colleges and universities'; end if;
  if tg_table_name = 'convocation' then
    if not (new.distinction_cgpa >= new.first_cgpa and new.first_cgpa >= new.second_cgpa) then raise exception 'Distinction needs the highest CGPA, then first class, then second class'; end if;
    if tg_op = 'UPDATE' and old.status = 'done' and (new.status <> 'done' or new.held_on <> old.held_on) then raise exception 'This convocation is over; its date and status stay'; end if;
  end if;
  return new;
end $$;
revoke all on function app.convocation_guard() from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['convocation', 'convocation_entry'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke truncate, trigger, references on public.%I from authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
drop trigger if exists trg_convocation_guard on public.convocation;
create trigger trg_convocation_guard before insert or update on public.convocation for each row execute function app.convocation_guard();
-- the convocation itself: anyone signed in here reads it (a public event); admins write; never deleted once done
grant select, insert, update, delete on public.convocation to authenticated;
drop policy if exists cv_read on public.convocation;
create policy cv_read on public.convocation for select to authenticated using (true);
drop policy if exists cv_write on public.convocation;
create policy cv_write on public.convocation for all to authenticated using ((select app.grad_admin()) and status <> 'done') with check ((select app.grad_admin()));
-- the roll: readers, and the student's own row; written through the functions below
grant select on public.convocation_entry to authenticated;
revoke insert, update, delete on public.convocation_entry from authenticated;
drop policy if exists ce_read on public.convocation_entry;
create policy ce_read on public.convocation_entry for select to authenticated using ((select app.grad_reader()) or app.owns_student(student_id));

do $$ declare t record; begin
  for t in select * from (values ('convocation', 'Convocation'), ('convocation_entry', 'Convocation roll')) x(tbl, words) loop
    execute format('drop trigger if exists trg_log_change on public.%I', t.tbl);
    execute format('create trigger trg_log_change after insert or update or delete on public.%I for each row execute function public.log_change(%L)', t.tbl, t.words);
  end loop;
end $$;

-- ranks, medals, divisions and seat numbers for a whole convocation
create or replace function app.convocation_order(p_conv bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.convocation;
begin
  select * into c from public.convocation where id = p_conv;
  with r as (
    select e.id,
      rank() over (partition by e.programme_id order by e.cgpa desc nulls last) rk,
      case when not c.medal_first_attempt or e.first_attempt
           then rank() over (partition by e.programme_id, (not c.medal_first_attempt or e.first_attempt) order by e.cgpa desc nulls last) end mrk,
      row_number() over (order by p.code nulls last, e.cgpa desc nulls last, s.full_name) seat
    from public.convocation_entry e left join public.programme p on p.id = e.programme_id join public.student s on s.id = e.student_id
    where e.convocation_id = p_conv)
  update public.convocation_entry e
     set rank = r.rk,
         medal = case when r.mrk is null or r.mrk > c.medals then null when r.mrk = 1 then 'Gold' when r.mrk = 2 then 'Silver' when r.mrk = 3 then 'Bronze' else 'Medal ' || r.mrk end,
         division = case when e.cgpa >= c.distinction_cgpa then 'First class with distinction' when e.cgpa >= c.first_cgpa then 'First class'
                         when e.cgpa >= c.second_cgpa then 'Second class' else 'Pass class' end,
         seat_no = r.seat
    from r where e.id = r.id;
end $$;
revoke all on function app.convocation_order(bigint) from public, anon, authenticated;

-- build (or re-build) the roll from a batch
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

-- correct one row: degree title, division, or take the student off the roll
create or replace function public.update_convocation_entry(p_entry bigint, p_degree_title text, p_division text, p_remove boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.convocation_entry; v_status text;
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head change the roll'; end if;
  select * into e from public.convocation_entry where id = p_entry and school_id = public.current_school_id();
  if e.id is null then raise exception 'Unknown row'; end if;
  select status into v_status from public.convocation where id = e.convocation_id;
  if e.graduated_at is not null or v_status = 'done' then raise exception 'This student has graduated; the row stays as it is'; end if;
  if p_remove then
    if v_status <> 'draft' then raise exception 'The roll is final; set it back to draft first'; end if;
    delete from public.convocation_entry where id = p_entry;
    perform app.convocation_order(e.convocation_id);
    return;
  end if;
  if nullif(trim(coalesce(p_degree_title, '')), '') is null then raise exception 'Type the degree as it should be printed'; end if;
  update public.convocation_entry set degree_title = left(trim(p_degree_title), 160),
         division = coalesce(left(nullif(trim(coalesce(p_division, '')), ''), 60), division) where id = p_entry;
end $$;
revoke all on function public.update_convocation_entry(bigint, text, text, boolean) from public, anon;
grant execute on function public.update_convocation_entry(bigint, text, text, boolean) to authenticated;

-- the student chooses in person or in absentia (staff may record it for them)
create or replace function public.set_convocation_attendance(p_entry bigint, p_choice text) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.convocation_entry; c public.convocation; v_me boolean;
begin
  if p_choice not in ('in_person', 'in_absentia', 'undecided') then raise exception 'Choose in person or in absentia'; end if;
  select * into e from public.convocation_entry where id = p_entry and school_id = public.current_school_id();
  if e.id is null then raise exception 'Unknown row'; end if;
  select * into c from public.convocation where id = e.convocation_id;
  v_me := exists (select 1 from public.current_membership() m where m.role = 'student' and m.student_id = e.student_id);
  if not (v_me or app.grad_admin()) then raise exception 'Only the student (or the Registrar) records this choice'; end if;
  if c.status = 'done' then raise exception 'The convocation is over'; end if;
  if v_me and c.choice_until is not null and app.school_today() > c.choice_until then raise exception 'Choices closed on %; ask the Registrar', to_char(c.choice_until, 'DD Mon YYYY'); end if;
  update public.convocation_entry set attendance = p_choice, chosen_at = now() where id = p_entry;
end $$;
revoke all on function public.set_convocation_attendance(bigint, text) from public, anon;
grant execute on function public.set_convocation_attendance(bigint, text) to authenticated;

-- the roll for the screen and the CSV
create or replace function public.convocation_roll(p_conv bigint)
returns table (entry_id bigint, seat_no int, student_id bigint, full_name text, admission_no text, reg_no text, programme_code text, degree_title text,
               division text, cgpa numeric, credits numeric, rank int, medal text, attendance text, graduated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.grad_reader() then raise exception 'Only the Registrar, the exam cell or the head see the convocation roll'; end if;
  return query
  select e.id, e.seat_no, s.id, s.full_name, s.admission_no, s.university_reg_no, p.code, e.degree_title, e.division, e.cgpa, e.credits, e.rank, e.medal, e.attendance, e.graduated_at
  from public.convocation_entry e join public.student s on s.id = e.student_id left join public.programme p on p.id = e.programme_id
  where e.convocation_id = p_conv and e.school_id = public.current_school_id()
  order by e.seat_no nulls last, s.full_name;
end $$;
revoke all on function public.convocation_roll(bigint) from public, anon;
grant execute on function public.convocation_roll(bigint) to authenticated;

-- mark everyone on a final roll as graduated (set-based)
create or replace function public.mark_convocation_graduated(p_conv bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); c public.convocation; n int;
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head mark students graduated'; end if;
  select * into c from public.convocation where id = p_conv and school_id = v_school for update;
  if c.id is null then raise exception 'Unknown convocation'; end if;
  if c.status <> 'final' then raise exception 'Make the roll final first'; end if;
  perform set_config('audit.quiet', 'on', true);
  -- a promotion row, as Promotion keeps one for leavers: from the batch's year to the next year, when there is one
  insert into public.promotion (school_id, student_id, from_year_id, to_year_id, from_section_id, outcome, decided_by)
  select v_school, e.student_id, b.academic_year_id, ny.id, en.section_id, 'graduated', app.my_staff_id()
  from public.convocation_entry e
  join public.graduation_batch b on b.id = e.batch_id
  join public.academic_year y on y.id = b.academic_year_id
  cross join lateral (select y2.id from public.academic_year y2 where y2.school_id = v_school and y2.start_date > y.start_date order by y2.start_date limit 1) ny
  left join public.student_enrollment en on en.student_id = e.student_id and en.academic_year_id = b.academic_year_id
  where e.convocation_id = p_conv and e.graduated_at is null
  on conflict (student_id, to_year_id) do nothing;
  update public.student s set status = 'alumni', left_on = c.held_on,
         exit_remark = left('Graduated: ' || e.degree_title || coalesce(' (' || e.division || ')', ''), 200)
    from public.convocation_entry e
   where e.convocation_id = p_conv and e.graduated_at is null and s.id = e.student_id and s.status = 'active';
  update public.convocation_entry set graduated_at = now() where convocation_id = p_conv and graduated_at is null;
  get diagnostics n = row_count;
  update public.convocation set status = 'done', graduated_at = now() where id = p_conv;
  perform set_config('audit.quiet', 'off', true);
  perform app.grad_audit(v_school, 'changed', 'Convocation', p_conv, c.title || ': ' || n || ' student' || case when n = 1 then '' else 's' end || ' graduated', array['status']);
  return n;
end $$;
revoke all on function public.mark_convocation_graduated(bigint) from public, anon;
grant execute on function public.mark_convocation_graduated(bigint) to authenticated;
commit;
notify pgrst, 'reload schema';
