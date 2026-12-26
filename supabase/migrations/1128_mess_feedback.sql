-- 1128 Eternity Operations: rating a mess meal (27 December 2026).
-- A boarder rates a meal of today or yesterday, once, with one line if they want. The mess office sees the averages by
-- day and meal and the lines, never who wrote them. All through the functions below.
create table if not exists ops.mess_feedback (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school(id) on delete cascade,
  mess_id    bigint not null references ops.ops_unit(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  on_date    date not null,
  meal       text not null check (meal in ('breakfast', 'lunch', 'snacks', 'dinner')),
  rating     smallint not null check (rating between 1 and 5),
  note       text check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  unique (student_id, on_date, meal)
);
create index if not exists mess_feedback_day on ops.mess_feedback (mess_id, on_date);
alter table ops.mess_feedback enable row level security;
drop policy if exists tenant_isolation on ops.mess_feedback;
create policy tenant_isolation on ops.mess_feedback as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
revoke all on ops.mess_feedback from public, anon, authenticated;
grant all on ops.mess_feedback to service_role;

-- the meals of today and yesterday this boarder was on the plan for and that have been served, with any rating given
create or replace function public.my_mess_feedback(p_student bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when coalesce(app.not_device(), false) and coalesce(app.me_student() = p_student, false) then coalesce(
    (select jsonb_agg(jsonb_build_object('day', d.day, 'meal', m.meal, 'rating', f.rating, 'note', f.note) order by d.day desc, app.opsb_meal_bit(m.meal))
       from (values (app.opsb_today()), (app.opsb_today() - 1)) d(day)
       cross join (values ('breakfast'), ('lunch'), ('snacks'), ('dinner')) m(meal)
       join ops.mess_plan p on p.student_id = p_student and p.school_id = public.current_school_id() and p.from_date <= d.day
            and (p.to_date is null or p.to_date >= d.day) and p.meals & app.opsb_meal_bit(m.meal) > 0
       left join ops.mess_feedback f on f.student_id = p_student and f.on_date = d.day and f.meal = m.meal
      where app.opsb_meal_at(d.day, m.meal) <= now()
        and not exists (select 1 from ops.mess_meal_log l where l.student_id = p_student and l.on_date = d.day and l.meal = m.meal and l.status = 'skipped')), '[]'::jsonb) end;
$$;

create or replace function public.mess_feedback_send(p_student bigint, p_day date, p_meal text, p_rating integer, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_mess bigint;
begin
  if not (coalesce(app.not_device(), false) and coalesce(app.me_student() = p_student, false)) then raise exception 'Only the boarder can rate a meal'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Give 1 to 5'; end if;
  if app.opsb_meal_bit(p_meal) is null or p_day is null or p_day not in (app.opsb_today(), app.opsb_today() - 1) then raise exception 'Rate a meal of today or yesterday'; end if;
  if app.opsb_meal_at(p_day, p_meal) > now() then raise exception 'That meal is not served yet'; end if;
  select p.mess_id into v_mess from ops.mess_plan p where p.student_id = p_student and p.school_id = public.current_school_id()
     and p.from_date <= p_day and (p.to_date is null or p.to_date >= p_day) and p.meals & app.opsb_meal_bit(p_meal) > 0 limit 1;
  if v_mess is null then raise exception 'You were not on the mess plan for that meal'; end if;
  if exists (select 1 from ops.mess_meal_log l where l.student_id = p_student and l.on_date = p_day and l.meal = p_meal and l.status = 'skipped') then
    raise exception 'You skipped that meal';
  end if;
  insert into ops.mess_feedback (school_id, mess_id, student_id, on_date, meal, rating, note)
  values (public.current_school_id(), v_mess, p_student, p_day, p_meal, p_rating, nullif(left(btrim(p_note), 200), ''))
  on conflict (student_id, on_date, meal) do nothing;
  if not found then raise exception 'You have already rated that meal'; end if;
end $$;

-- the mess office: the day chosen and the six before it. No names.
create or replace function public.ops_mess_feedback(p_mess bigint, p_day date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(app.opsb_is_mess(p_mess), false) and (coalesce(app.ops_in_unit(p_mess, 'viewer'), false) or coalesce(app.ops_head('mess'), false))) then
    raise exception 'Not allowed';
  end if;
  return jsonb_build_object(
    'meals', coalesce((select jsonb_agg(jsonb_build_object('day', x.on_date, 'meal', x.meal, 'n', x.n, 'avg', x.a)) from (
        select f.on_date, f.meal, count(*) n, round(avg(f.rating), 1) a from ops.mess_feedback f
         where f.mess_id = p_mess and f.on_date between p_day - 6 and p_day group by 1, 2) x), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('day', y.on_date, 'meal', y.meal, 'rating', y.rating, 'note', y.note)) from (
        select f.on_date, f.meal, f.rating, f.note from ops.mess_feedback f
         where f.mess_id = p_mess and f.on_date between p_day - 6 and p_day and f.note is not null
         order by f.on_date desc, f.rating, md5(f.id::text) limit 200) y), '[]'::jsonb));
end $$;

revoke all on function public.my_mess_feedback(bigint), public.mess_feedback_send(bigint, date, text, integer, text), public.ops_mess_feedback(bigint, date) from public, anon;
grant execute on function public.my_mess_feedback(bigint), public.mess_feedback_send(bigint, date, text, integer, text), public.ops_mess_feedback(bigint, date) to authenticated;

notify pgrst, 'reload schema';
