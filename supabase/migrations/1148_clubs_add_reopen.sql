-- 1148: clubs (1147). The teacher in charge and the office can add students directly (pupils without a sign-in join this way),
-- and the office can open a closed club again. Only additions, except that taking back a request or leaving now waits its turn
-- on the club like accepting does, so the two cannot cross.

/* who may be added: this year's students within "who may join", not yet members. Name and class only. */
create or replace function public.club_students(p_club bigint, p_class bigint default null, p_programme bigint default null, p_q text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c acad.club; v_year bigint := app.current_year_id(); v_he boolean := public.is_higher_ed(public.current_school_id()); v_q text := btrim(coalesce(p_q, ''));
begin
  select * into c from acad.club where id = p_club and school_id = public.current_school_id();
  if c.id is null or not (app._club_runs(p_club) or app._club_manager()) then raise exception 'Only the teacher in charge or the office adds students'; end if;
  if c.closed_at is not null then raise exception 'This club is closed'; end if;
  return jsonb_build_object(
    'higher_ed', v_he,
    'choices', case when v_he
      then coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name) from public.programme p
              where p.school_id = c.school_id and (c.for_programmes = '{}' or p.id = any(c.for_programmes))), '[]'::jsonb)
      else coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) order by k.level) from public.class k
              where k.school_id = c.school_id and (c.for_classes = '{}' or k.id = any(c.for_classes))), '[]'::jsonb) end,
    'free', case when c.seats is not null then greatest(c.seats - (select count(*) from acad.club_member m where m.club_id = p_club and m.academic_year_id = v_year and m.state = 'member'), 0) end,
    'students', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'name', q.full_name, 'cls', q.cls) order by q.full_name, q.id) from (
        select s.id, s.full_name, k.name || '-' || sec.name as cls
          from public.student s
          join public.student_enrollment e on e.student_id = s.id and e.academic_year_id = v_year and e.status = 'active'
          join public.section sec on sec.id = e.section_id join public.class k on k.id = sec.class_id
         where s.school_id = c.school_id and s.status = 'active'
           and (c.for_classes = '{}' or k.id = any(c.for_classes)) and (c.for_programmes = '{}' or k.programme_id = any(c.for_programmes)) and (c.for_years = '{}' or k.year_no = any(c.for_years))
           and (p_class is null or k.id = p_class) and (p_programme is null or k.programme_id = p_programme)
           and (v_q = '' or s.full_name ilike '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%')
           and not exists (select 1 from acad.club_member m where m.club_id = p_club and m.student_id = s.id and m.academic_year_id = v_year and m.state = 'member')
         order by s.full_name, s.id limit 200) q), '[]'::jsonb));
end $$;

/* a student asking becomes a member; one already in is passed over; the seats are counted while the club is held */
create or replace function public.club_add_members(p_club bigint, p_students bigint[]) returns int
language plpgsql security definer set search_path = '' as $$
declare c acad.club; v_year bigint := app.current_year_id(); v_new bigint[]; n int; have int; r record;
begin
  if not (app._club_runs(p_club) or app._club_manager()) then raise exception 'Only the teacher in charge or the office adds students'; end if;
  select * into c from acad.club where id = p_club and school_id = public.current_school_id() for update;
  if c.id is null then raise exception 'Unknown club'; end if;
  if c.closed_at is not null then raise exception 'This club is closed'; end if;
  if coalesce(cardinality(p_students), 0) = 0 then raise exception 'Choose students'; end if;
  if cardinality(p_students) > 500 then raise exception 'Add at most 500 at a time'; end if;
  if exists (select 1 from unnest(p_students) x where not exists (select 1 from public.student s where s.id = x and s.school_id = c.school_id and s.status = 'active')) then
    raise exception 'A student in the list is not a student here'; end if;
  v_new := array(select distinct x from unnest(p_students) x
                  where not exists (select 1 from acad.club_member m where m.club_id = p_club and m.student_id = x and m.academic_year_id = v_year and m.state = 'member'));
  n := cardinality(v_new);
  if n = 0 then return 0; end if;
  if exists (select 1 from unnest(v_new) x where not app._club_fits(p_club, x)) then raise exception 'Some of them are not among those who may join this club'; end if;
  select count(*) into have from acad.club_member where club_id = p_club and academic_year_id = v_year and state = 'member';
  if c.seats is not null and have + n > c.seats then raise exception 'Only % seats are free', greatest(c.seats - have, 0); end if;
  insert into acad.club_member (school_id, club_id, student_id, academic_year_id, state, joined_at, decided_by)
  select c.school_id, p_club, x, v_year, 'member', now(), app.my_staff_id() from unnest(v_new) x
  on conflict (club_id, student_id, academic_year_id) do update set state = 'member', reason = null, title = null, joined_at = now(), ended_at = null, decided_by = excluded.decided_by;
  perform app._club_portfolio(p_club);
  for r in select id, student_id from acad.club_member where club_id = p_club and academic_year_id = v_year and student_id = any(v_new) loop
    perform app._club_tell(p_club, r.student_id, 'club-added:' || r.id || ':' || extract(epoch from now())::bigint, 'Added to ' || c.name, 'You are now a member of the club.');
  end loop;
  return n;
end $$;

create or replace function public.club_reopen(p_club bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c acad.club;
begin
  if not app._club_manager() then raise exception 'Only the office or the head opens a club again'; end if;
  select * into c from acad.club where id = p_club and school_id = public.current_school_id() for update;
  if c.id is null then raise exception 'Unknown club'; end if;
  if c.closed_at is null then return; end if;
  if exists (select 1 from acad.club where school_id = c.school_id and closed_at is null and lower(name) = lower(c.name)) then raise exception 'Another open club has this name'; end if;
  update acad.club set closed_at = null, closed_by = null where id = p_club;   -- joining stays off until the teacher opens it
end $$;

/* as in 1147, holding the club first, so a request taken back cannot be accepted at the same moment */
create or replace function public.club_leave(p_club bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := app._club_me(); m acad.club_member;
begin
  perform 1 from acad.club where id = p_club and school_id = public.current_school_id() for update;
  select * into m from acad.club_member where club_id = p_club and student_id = v_me and academic_year_id = app.current_year_id() and school_id = public.current_school_id() for update;
  if m.id is null or m.state not in ('member', 'asked') then raise exception 'You are not in this club'; end if;
  if m.state = 'asked' then
    if m.joined_at is null then delete from acad.club_member where id = m.id;
    else update acad.club_member set state = 'left' where id = m.id; end if;   -- was a member earlier this year: the record stays
    return;
  end if;
  update acad.club_member set state = 'left', title = null, ended_at = now() where id = m.id;
  perform app._club_portfolio(p_club);
end $$;

revoke all on function public.club_students(bigint, bigint, bigint, text), public.club_add_members(bigint, bigint[]), public.club_reopen(bigint), public.club_leave(bigint) from public, anon;
grant execute on function public.club_students(bigint, bigint, bigint, text), public.club_add_members(bigint, bigint[]), public.club_reopen(bigint), public.club_leave(bigint) to authenticated;
notify pgrst, 'reload schema';
