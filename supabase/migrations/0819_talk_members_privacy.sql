-- 0819 TALK: the Members tab of another campus's space (state 'open') lists its staff and the number of students, not the
-- students' names. Body of public.talk_space_members as in 0812 (mine, LIVE), with the 0819 lines only.
begin;

create or replace function public.talk_space_members(p_room bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me record; st record; v_n int;
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then raise exception '%', coalesce(me.reason, 'TALK is for the students and staff of this institution.'); end if;
  select * into st from app.talk_rooms_for(me.space_id, me.campus_id, me.staff_id, me.student_id, me.mod_all, me.mod_campus) f where f.room_id = p_room;
  if st.state is null then raise exception 'This space is for its own members'; end if;
  select count(*) into v_n from app.talk_room_people(p_room) p where p.kind = 'student';
  return jsonb_build_object(
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'detail', p.detail) order by p.name), '[]'::jsonb) from app.talk_room_people(p_room) p where p.kind = 'staff'),
    -- 0819: someone looking at another campus's space sees how many, not who
    'students', case when st.state = 'open' then '[]'::jsonb else
                (select coalesce(jsonb_agg(jsonb_build_object('name', q.name, 'detail', q.detail) order by q.name), '[]'::jsonb)
                   from (select p.name, p.detail from app.talk_room_people(p_room) p where p.kind = 'student' order by p.name limit 60) q) end,
    'student_count', v_n);
end $$;

commit;

notify pgrst, 'reload schema';
