-- 0835: live signals. Triggers note that something changed (a topic, and the people it concerns) in app.live_event; the relay
-- in eternity-jobs takes them every second (live_take) and pushes them to the open browsers (WebSockets held by the Live
-- Durable Objects), which then re-read with their own sign-in. A signal carries no content, so row security stays the only
-- judge of what anyone sees. It replaces the screens' polling: HRMS chat (open conversation every 10 s, list 20 s, badge 45 s),
-- TALK threads (30 s) and the TALK and notification badges.
--   notif               the person's notifications changed (new, or read on another tab)      people: the recipients
--   talk                a thread the person follows has a new reply (the TALK badge)        people: its followers
--   talk:<thread>       a thread changed (reply, edit, moderation)                          whoever has it open
--   talk:space:<space>  a space's thread list changed                                       whoever has it open
--   chat:<conversation> HRMS chat: a message, edit, member, status or read receipt         people: its members
-- Unlogged: a signal is worthless after a few seconds, so it skips the write-ahead log; live-purge drops anything older than
-- 5 minutes (when the relay is not running).

create unlogged table if not exists app.live_event (
  id bigint generated always as identity primary key,
  topic text not null,
  users uuid[],
  at timestamptz not null default now()
);
revoke all on app.live_event from public, anon, authenticated;

create or replace function app.live_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into app.live_event (topic, users)
  select 'notif', array_agg(distinct x.u) from (
    select m.user_id u from new_rows n join public.person_membership m on m.guardian_id = n.guardian_id where n.guardian_id is not null
    union all
    select m.user_id from new_rows n join public.person_membership m on m.staff_id = n.staff_id where n.staff_id is not null
    union all
    select m.user_id from new_rows n join public.person_membership m on m.student_id = n.student_id
     where n.guardian_id is null and n.staff_id is null and n.student_id is not null and m.role = 'student') x
  where x.u is not null
  having count(*) > 0;
  return null;
end $$;
revoke all on function app.live_notification() from public, anon, authenticated;
drop trigger if exists live_signal_insert on comms.notification;
drop trigger if exists live_signal_update on comms.notification;
create trigger live_signal_insert after insert on comms.notification
  referencing new table as new_rows for each statement execute function app.live_notification();
create trigger live_signal_update after update on comms.notification
  referencing new table as new_rows for each statement execute function app.live_notification();

create or replace function app.live_talk_reply() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into app.live_event (topic) select distinct 'talk:' || n.thread_id from new_rows n;
  if tg_op = 'INSERT' then
    insert into app.live_event (topic, users)
    select 'talk', array_agg(distinct w.uid) from talk.talk_watch w where w.thread_id in (select n.thread_id from new_rows n)
    having count(*) > 0;
  end if;
  return null;
end $$;
revoke all on function app.live_talk_reply() from public, anon, authenticated;
drop trigger if exists live_signal_insert on talk.talk_reply;
drop trigger if exists live_signal_update on talk.talk_reply;
create trigger live_signal_insert after insert on talk.talk_reply
  referencing new table as new_rows for each statement execute function app.live_talk_reply();
create trigger live_signal_update after update on talk.talk_reply
  referencing new table as new_rows for each statement execute function app.live_talk_reply();

create or replace function app.live_talk_thread() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into app.live_event (topic) select distinct 'talk:space:' || n.space_id from new_rows n;
  if tg_op = 'UPDATE' then
    insert into app.live_event (topic) select distinct 'talk:' || n.id from new_rows n;
  end if;
  return null;
end $$;
revoke all on function app.live_talk_thread() from public, anon, authenticated;
drop trigger if exists live_signal_insert on talk.talk_thread;
drop trigger if exists live_signal_update on talk.talk_thread;
create trigger live_signal_insert after insert on talk.talk_thread
  referencing new table as new_rows for each statement execute function app.live_talk_thread();
create trigger live_signal_update after update on talk.talk_thread
  referencing new table as new_rows for each statement execute function app.live_talk_thread();

-- HRMS chat. A message or edit, a member joining, a conversation's status, assignment or title: all its members (whoever
-- left too). A read receipt (last_read_id moving): every member in a conversation of up to 10, else only the reader's own tabs
-- (in a big group everyone's ticks would make everyone re-read at each read).
create or replace function app.live_chat() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into app.live_event (topic, users)
  select 'chat:' || c.conv_id, array_agg(distinct m.user_id)
    from (select distinct n.conv_id from new_rows n) c join hr.chat_member m on m.conv_id = c.conv_id
   group by c.conv_id;
  return null;
end $$;
revoke all on function app.live_chat() from public, anon, authenticated;

create or replace function app.live_chat_conv() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into app.live_event (topic, users)
  select 'chat:' || c.id, array_agg(distinct m.user_id)
    from (select distinct n.id from new_rows n) c join hr.chat_member m on m.conv_id = c.id
   group by c.id;
  return null;
end $$;
revoke all on function app.live_chat_conv() from public, anon, authenticated;

create or replace function app.live_chat_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into app.live_event (topic, users)
  select 'chat:' || x.conv_id, array_agg(distinct x.u) from (
    select o.conv_id, o.user_id u from old_rows o
    union all
    select m.conv_id, m.user_id from hr.chat_member m where m.conv_id in (select o.conv_id from old_rows o)) x
  group by x.conv_id;
  return null;
end $$;
revoke all on function app.live_chat_left() from public, anon, authenticated;

create or replace function app.live_chat_read() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into app.live_event (topic, users)
  select 'chat:' || c.conv_id,
         case when c.other or (select count(*) from hr.chat_member x where x.conv_id = c.conv_id) <= 10
              then (select array_agg(x.user_id) from hr.chat_member x where x.conv_id = c.conv_id)
              else c.readers end
    from (select n.conv_id, array_agg(distinct n.user_id) readers, bool_or(n.role is distinct from o.role) other
            from new_rows n join old_rows o on o.conv_id = n.conv_id and o.user_id = n.user_id
           where n.last_read_id is distinct from o.last_read_id or n.role is distinct from o.role
           group by n.conv_id) c;
  return null;
end $$;
revoke all on function app.live_chat_read() from public, anon, authenticated;

drop trigger if exists live_signal_insert on hr.chat_message;
drop trigger if exists live_signal_update on hr.chat_message;
create trigger live_signal_insert after insert on hr.chat_message
  referencing new table as new_rows for each statement execute function app.live_chat();
create trigger live_signal_update after update on hr.chat_message
  referencing new table as new_rows for each statement execute function app.live_chat();
drop trigger if exists live_signal_update on hr.chat_conv;
create trigger live_signal_update after update on hr.chat_conv
  referencing new table as new_rows for each statement execute function app.live_chat_conv();
drop trigger if exists live_signal_insert on hr.chat_member;
drop trigger if exists live_signal_update on hr.chat_member;
drop trigger if exists live_signal_delete on hr.chat_member;
create trigger live_signal_insert after insert on hr.chat_member
  referencing new table as new_rows for each statement execute function app.live_chat();
create trigger live_signal_update after update on hr.chat_member
  referencing old table as old_rows new table as new_rows for each statement execute function app.live_chat_read();
create trigger live_signal_delete after delete on hr.chat_member
  referencing old table as old_rows for each statement execute function app.live_chat_left();

-- The relay takes up to p_limit signals, oldest first: [{t: topic, u: [people] or null}]. Taken = gone (a signal that misses
-- its moment is replaced by the screens' slow safety poll).
create or replace function public.live_take(p_limit int default 2000) returns jsonb
language sql security definer set search_path = '' as $$
  with t as (
    delete from app.live_event where id in (
      select id from app.live_event order by id limit greatest(1, least(coalesce(p_limit, 2000), 5000)) for update skip locked)
    returning id, topic, users)
  select coalesce(jsonb_agg(jsonb_build_object('t', t.topic, 'u', t.users) order by t.id), '[]') from t
$$;
revoke all on function public.live_take(int) from public, anon, authenticated;
grant execute on function public.live_take(int) to service_role;

select cron.schedule('live-purge', '*/10 * * * *', $$delete from app.live_event where at < now() - interval '5 minutes'$$);
