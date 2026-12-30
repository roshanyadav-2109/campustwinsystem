-- After a voice call: a short summary, its length and time (owner, 30 Dec 2026). Never the words or the sound. Only the person who called can see or
-- delete it; the next call reads the last few, so the helper remembers. The last 60 of each person are kept, for one year.
create table acad.call_summary (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  student_id bigint references public.student (id) on delete cascade, -- whom the call was about; null for a teacher
  ended_at timestamptz not null default now(), seconds int not null check (seconds between 0 and 86400),
  body text not null check (char_length(body) between 1 and 600));
create index call_summary_mine on acad.call_summary (user_id, school_id, ended_at desc); create index call_summary_school on acad.call_summary (school_id); create index call_summary_student on acad.call_summary (student_id);
alter table acad.call_summary enable row level security;
revoke all on acad.call_summary from public, anon, authenticated; grant all on acad.call_summary to service_role;

create function public.call_save(p_student bigint, p_seconds int, p_body text) returns bigint language plpgsql security definer set search_path to '' as $$
declare v_id bigint; v_me uuid := auth.uid(); v_school bigint := public.current_school_id();
begin
  if v_me is null or v_school is null or btrim(coalesce(p_body, '')) = '' or (p_student is not null and not coalesce(app.owns_student(p_student), false)) then raise exception 'Not available'; end if;
  insert into acad.call_summary (school_id, user_id, student_id, seconds, body) values (v_school, v_me, p_student, least(greatest(coalesce(p_seconds, 0), 0), 86400), left(btrim(p_body), 600)) returning id into v_id;
  delete from acad.call_summary c where c.user_id = v_me and (c.ended_at < now() - interval '1 year' or c.id in (select x.id from acad.call_summary x where x.user_id = v_me order by x.ended_at desc, x.id desc offset 60));
  return v_id;
end $$;
create function public.call_past(p_student bigint) returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'on', c.ended_at, 'seconds', c.seconds, 'body', c.body) order by c.ended_at desc, c.id desc), '[]'::jsonb)
  from (select * from acad.call_summary where user_id = auth.uid() and school_id = public.current_school_id() and student_id is not distinct from p_student order by ended_at desc, id desc limit 10) c $$;
create function public.call_forget(p_id bigint) returns boolean language sql security definer set search_path to '' as $$
  with d as (delete from acad.call_summary where id = p_id and user_id = auth.uid() returning 1) select exists (select 1 from d) $$;
revoke all on function public.call_save(bigint, int, text), public.call_past(bigint), public.call_forget(bigint) from public, anon, authenticated;
grant execute on function public.call_save(bigint, int, text), public.call_past(bigint), public.call_forget(bigint) to authenticated;
notify pgrst, 'reload schema';
