-- The course discussion board has no anonymous posting: every thread and reply shows its writer's name to everyone
-- who can see the board. Existing anonymous posts become named; a request to post anonymously is ignored.
begin;
update public.course_thread set anonymous = false where anonymous;
update public.course_reply set anonymous = false where anonymous;

create or replace function app.board_no_anonymous() returns trigger language plpgsql set search_path = '' as $$
begin new.anonymous := false; return new; end $$;
drop trigger if exists trg_thread_named on public.course_thread;
create trigger trg_thread_named before insert or update of anonymous on public.course_thread for each row execute function app.board_no_anonymous();
drop trigger if exists trg_reply_named on public.course_reply;
create trigger trg_reply_named before insert or update of anonymous on public.course_reply for each row execute function app.board_no_anonymous();
alter table public.course_thread drop constraint if exists course_thread_named;
alter table public.course_thread add constraint course_thread_named check (not anonymous);
alter table public.course_reply drop constraint if exists course_reply_named;
alter table public.course_reply add constraint course_reply_named check (not anonymous);

-- the name shown for a writer: always the real name
create or replace function app.board_name(p_student bigint, p_staff bigint, p_anonymous boolean, p_viewer_role text, p_mine boolean, p_ta boolean)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when p_staff is not null then coalesce((select st.full_name from public.staff st where st.id = p_staff), 'Staff') || ' (teacher)'
    else coalesce((select st.full_name from public.student st where st.id = p_student), 'Student')
         || case when p_ta then ' (TA)' else '' end end;
$$;
revoke all on function app.board_name(bigint, bigint, boolean, text, boolean, boolean) from public, anon, authenticated;
commit;
notify pgrst, 'reload schema';
