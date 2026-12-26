-- Eternity Desk: actions from a committee meeting (1091) are Desk tasks (0849) with a meeting on them, not a second task list.
-- Needs 1090. Additive and idempotent. No seed data.
--   * the person is a member of the committee (or, if the committee is not confidential, anyone on the help desk team), with a due date
--   * a meeting task is seen only by those who see the meeting (and, when it is not confidential, the person it is given to), in
--     every list, the board, the task page and the reminders
--   * once the minutes are approved the action's words, date and person are locked; its status, checklist and comments go on
--   * meeting tasks and notices are not written to the audit trail; confidential ones are left out of the data export and reports
begin;

alter table desk.task add column if not exists meeting_id bigint;
alter table desk.task add column if not exists meeting_item_id bigint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'task_meeting_fk') then
    alter table desk.task add constraint task_meeting_fk foreign key (org_id, meeting_id) references desk.meeting (org_id, id) on delete cascade;
    alter table desk.task add constraint task_meeting_item_fk foreign key (org_id, meeting_item_id) references desk.meeting_item (org_id, id) on delete cascade;
    alter table desk.task add constraint task_meeting_ck check ((meeting_id is null) = (meeting_item_id is null) and (meeting_id is null or recur is null));
  end if;
end $$;
create index if not exists task_meeting on desk.task (meeting_id) where meeting_id is not null;

create or replace function desk._mtg_assigned(p_task bigint, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from desk.task_assignee a where a.task_id = p_task and a.user_id = p_user)
$$;

create or replace function desk._mtg_task_see(p_meeting bigint, p_task bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select desk._mtg_see(p_meeting) or exists (select 1 from desk.meeting m where m.id = p_meeting
      and not m.confidential and not desk._mtg_committee_conf(m.committee_id)
      and desk.has_role(m.org_id, 'viewer') and not desk._mtg_learner(auth.uid()) and desk._mtg_assigned(p_task, auth.uid()))
$$;

-- may p_user be told about this meeting task? (used by the reminders, which run with nobody signed in)
create or replace function desk._mtg_task_user(p_task bigint, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from desk.task k join desk.meeting m on m.id = k.meeting_id where k.id = p_task and not desk._mtg_learner(p_user)
      and (desk._mtg_member(m.committee_id, p_user)
           or (not m.confidential and not desk._mtg_committee_conf(m.committee_id) and desk._mtg_assigned(k.id, p_user))))
$$;

drop policy if exists task_meeting_read on desk.task;
create policy task_meeting_read on desk.task for select to authenticated using (meeting_id is not null and desk._mtg_task_see(meeting_id, id));
drop policy if exists task_meeting_gate on desk.task;
create policy task_meeting_gate on desk.task as restrictive for select to authenticated using (meeting_id is null or desk._mtg_task_see(meeting_id, id));

-- the minutes lock the action too; a removed meeting task leaves nothing in the audit trail
create or replace function desk._mtg_task_lock() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.meeting_id is null then
    if tg_op = 'UPDATE' and new.meeting_id is not null then raise exception 'A task cannot be moved onto a meeting'; end if;
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if pg_trigger_depth() = 1 and exists (select 1 from desk.meeting m where m.id = old.meeting_id and m.approved_at is not null) then
    if tg_op = 'DELETE' then raise exception 'These minutes are approved, so the action stays'; end if;
    if (new.title, new.due_date, new.meeting_id, new.meeting_item_id, new.description)
       is distinct from (old.title, old.due_date, old.meeting_id, old.meeting_item_id, old.description) then
      raise exception 'These minutes are approved, so the action cannot be reworded or re-dated';
    end if;
  end if;
  if tg_op = 'UPDATE' and (new.meeting_id, new.meeting_item_id) is distinct from (old.meeting_id, old.meeting_item_id) then raise exception 'An action stays with its meeting'; end if;
  if tg_op = 'DELETE' then perform set_config('desk.quiet', 'on', true); return old; end if;
  return new;
end $$;
drop trigger if exists mtg_task_lock on desk.task;
create trigger mtg_task_lock before update or delete on desk.task for each row execute function desk._mtg_task_lock();

-- ============================================================ the task functions learn about meetings (newest definitions, 0849)
create or replace function desk._task_visible(p_task bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from desk.task k where k.id = p_task and case when k.meeting_id is null
      then desk._eo_reader(k.org_id) and desk._task_link_ok(k.file_id, k.ticket_id)
      else desk._mtg_task_see(k.meeting_id, k.id) end)
$$;

create or replace function desk._task_get(p_task bigint) returns desk.task
language plpgsql security definer set search_path = '' as $$
declare k desk.task;
begin
  select * into k from desk.task where id = p_task for update;
  if k.id is null or not desk._task_visible(p_task) then raise exception 'Task not found'; end if;
  if not (desk.has_role(k.org_id, 'agent') or (k.meeting_id is not null and (desk._mtg_assigned(k.id, auth.uid()) or desk._mtg_manage(k.meeting_id)))) then
    raise exception 'Your role cannot change tasks';
  end if;
  return k;
end $$;

create or replace function desk._task_is_party(k desk.task) returns boolean
language sql stable security definer set search_path = '' as $$
  select k.created_by = auth.uid() or desk.has_role(k.org_id, 'team_lead')
      or exists (select 1 from desk.task_assignee a where a.task_id = k.id and a.user_id = auth.uid())
      or (k.meeting_id is not null and desk._mtg_manage(k.meeting_id))
$$;

create or replace function desk._task_assign(k desk.task, p_users uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid; v_lead boolean := desk.has_role(k.org_id, 'team_lead'); v_conf boolean; m desk.meeting;
begin
  if k.meeting_id is not null then
    select * into m from desk.meeting where id = k.meeting_id;
    -- unchanged people: nothing to do (also after approval, when they are locked)
    if (select coalesce(array_agg(a.user_id order by a.user_id), '{}') from desk.task_assignee a where a.task_id = k.id)
       = (select coalesce(array_agg(x order by x), '{}') from unnest(coalesce(p_users, '{}')) x) then return; end if;
    if m.approved_at is not null then raise exception 'These minutes are approved, so the person cannot be changed'; end if;
    if not desk._mtg_manage(m.id) then raise exception 'Only the chair, the secretary or the office can give out this action'; end if;
    if cardinality(coalesce(p_users, '{}')) = 0 then raise exception 'An action needs a person'; end if;
  end if;
  select coalesce(f.confidential, false) into v_conf from desk.eo_file f where f.id = k.file_id;
  foreach u in array coalesce(p_users, '{}') loop
    if k.meeting_id is null then
      if u <> auth.uid() and not v_lead then raise exception 'You can give a task to yourself. Team leads give tasks to others'; end if;
      if not desk._eo_staff(k.org_id, u) then raise exception 'A task can only be given to someone on the help desk team'; end if;
    elsif not (desk._mtg_member(m.committee_id, u)
               or (not m.confidential and not desk._mtg_committee_conf(m.committee_id) and desk._eo_staff(k.org_id, u) and not desk._mtg_learner(u))) then
      raise exception 'Give the action to a member of this committee';
    end if;
    if coalesce(v_conf, false) and not desk._eo_user_in_trail(k.file_id, u) then raise exception 'This task is linked to a confidential file: give it only to people who can open that file'; end if;
  end loop;
  delete from desk.task_assignee a where a.task_id = k.id and not (a.user_id = any (coalesce(p_users, '{}')));
  for u in select x from unnest(coalesce(p_users, '{}')) x loop
    insert into desk.task_assignee (org_id, task_id, user_id, name) values (k.org_id, k.id, u, desk._person_name(u)) on conflict do nothing;
    if found and u <> auth.uid() then perform desk._notify_ref(k.org_id, u, 'task_assigned', null, k.id); end if;
  end loop;
end $$;

create or replace function desk._notify_ref(p_org uuid, p_user uuid, p_kind text, p_file bigint, p_task bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_org is null then return; end if;
  if p_task is not null and exists (select 1 from desk.task k where k.id = p_task and k.meeting_id is not null) then
    if not desk._mtg_task_user(p_task, p_user) then return; end if;
  elsif not desk._eo_staff(p_org, p_user) then return;
  end if;
  if exists (select 1 from desk.notification n where n.user_id = p_user and n.kind = p_kind and n.read_at is null
             and n.file_id is not distinct from p_file and n.task_id is not distinct from p_task) then return; end if;
  insert into desk.notification (org_id, user_id, kind, file_id, task_id) values (p_org, p_user, left(p_kind, 60), p_file, p_task);
end $$;

create or replace function desk.task_view(p_task bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k desk.task; v_party boolean; v_writer boolean; v_mtg boolean;
begin
  select * into k from desk.task where id = p_task;
  if k.id is null or not desk._task_visible(p_task) then raise exception 'Task not found'; end if;
  v_writer := desk.has_role(k.org_id, 'agent');
  v_mtg := k.meeting_id is not null and (desk._mtg_assigned(k.id, auth.uid()) or desk._mtg_manage(k.meeting_id));
  v_party := v_mtg or (v_writer and desk._task_is_party(k));
  return jsonb_build_object(
    'task', to_jsonb(k) - 'reminded_due_on' - 'reminded_overdue_on',
    'assignees', coalesce((select jsonb_agg(jsonb_build_object('user_id', a.user_id, 'name', a.name) order by a.name) from desk.task_assignee a where a.task_id = k.id), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.position, i.id) from desk.task_item i where i.task_id = k.id), '[]'::jsonb),
    'comments', coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from desk.task_comment c where c.task_id = k.id), '[]'::jsonb),
    'file', (select jsonb_build_object('id', f.id, 'file_no', f.file_no, 'subject', f.subject) from desk.eo_file f where f.id = k.file_id),
    'ticket', (select jsonb_build_object('id', t.id, 'ref', t.ref, 'subject', t.subject) from desk.ticket t where t.id = k.ticket_id),
    'meeting', (select jsonb_build_object('id', m.id, 'title', m.title, 'held_on', m.held_on) from desk.meeting m where m.id = k.meeting_id and desk._mtg_see(m.id)),
    'can_edit', k.meeting_id is null and v_writer and (k.created_by = auth.uid() or desk.has_role(k.org_id, 'team_lead')),
    'can_status', v_party, 'can_comment', v_writer or v_mtg,
    'can_assign_others', v_writer and desk.has_role(k.org_id, 'team_lead'));
end $$;

create or replace function desk.task_report(p_org uuid, p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_today date := desk.today(); res jsonb;
begin
  if not (desk.has_role(p_org, 'team_lead') or exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'viewer')) or not desk.has_role(p_org, 'viewer') then
    raise exception 'Only team leads, desk admins and viewers can read the task reports';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 800 then raise exception 'Choose a period of up to about two years'; end if;
  with t as (
    select k.id, k.due_date, k.status = 'done' as done,
           k.status = 'done' and (k.completed_at at time zone 'Asia/Kolkata')::date <= k.due_date as on_time,
           k.status = 'done' and (k.completed_at at time zone 'Asia/Kolkata')::date > k.due_date as late,
           k.status <> 'done' and k.due_date < v_today as overdue_open
      from desk.task k where k.org_id = p_org and k.due_date between p_from and p_to
       and not exists (select 1 from desk.meeting m where m.id = k.meeting_id and (m.confidential or desk._mtg_committee_conf(m.committee_id)))),
  p as (
    select a.user_id, max(a.name) as name, count(*) as due, count(*) filter (where t.done) as done, count(*) filter (where t.on_time) as on_time,
           count(*) filter (where t.late) as late, count(*) filter (where t.overdue_open) as overdue_open
      from t join desk.task_assignee a on a.task_id = t.id group by a.user_id)
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'due', (select count(*) from t), 'done', (select count(*) from t where done), 'on_time', (select count(*) from t where on_time),
    'late', (select count(*) from t where late), 'overdue_open', (select count(*) from t where overdue_open),
    'on_time_pct', (select case when count(*) filter (where on_time or late or overdue_open) > 0
                                then round(100.0 * count(*) filter (where on_time) / count(*) filter (where on_time or late or overdue_open), 1) end from t),
    'by_person', coalesce((select jsonb_agg(jsonb_build_object('user_id', p.user_id, 'name', p.name, 'due', p.due, 'done', p.done, 'on_time', p.on_time, 'late', p.late,
                    'overdue_open', p.overdue_open, 'on_time_pct', case when p.on_time + p.late + p.overdue_open > 0 then round(100.0 * p.on_time / (p.on_time + p.late + p.overdue_open), 1) end)
                    order by p.overdue_open desc, p.name) from p), '[]'::jsonb))
  into res;
  return res;
end $$;

-- ============================================================ actions, from the meeting page
create or replace function desk.meeting_action_add(p_item bigint, p_title text, p_user uuid, p_due date) returns bigint
language plpgsql security definer set search_path = '' as $$
declare i desk.meeting_item; m desk.meeting; k desk.task;
begin
  select * into i from desk.meeting_item where id = p_item;
  if i.id is null then raise exception 'Meeting not found'; end if;
  m := desk._mtg_get(i.meeting_id);
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 200 then raise exception 'Write the action (up to 200 characters)'; end if;
  if p_user is null or p_due is null then raise exception 'An action needs a person and a due date'; end if;
  if p_due < m.held_on then raise exception 'The due date is before the meeting'; end if;
  insert into desk.task (org_id, title, due_date, meeting_id, meeting_item_id, created_by, created_by_name)
  values (m.org_id, btrim(p_title), p_due, m.id, i.id, auth.uid(), desk._person_name(auth.uid())) returning * into k;
  perform desk._task_assign(k, array[p_user]);
  return k.id;
end $$;

create or replace function desk.meeting_action_remove(p_task bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare k desk.task;
begin
  select * into k from desk.task where id = p_task and meeting_id is not null;
  if k.id is null then raise exception 'Task not found'; end if;
  perform desk._mtg_get(k.meeting_id);
  delete from desk.task where id = k.id;
end $$;

-- ============================================================ reading
create or replace function desk.meeting_view(p_meeting bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m desk.meeting; c desk.committee; v_manage boolean; v_conf boolean;
begin
  select * into m from desk.meeting where id = p_meeting;
  if m.id is null or not desk._mtg_see(p_meeting) then raise exception 'Meeting not found'; end if;
  select * into c from desk.committee where id = m.committee_id;
  v_manage := desk._mtg_manage(m.id);
  v_conf := m.confidential or desk._mtg_committee_conf(c.id);
  return jsonb_build_object(
    'meeting', to_jsonb(m) - 'approved_by' - 'created_by' || jsonb_build_object('confidential', v_conf),
    'committee', jsonb_build_object('id', c.id, 'name', c.name),
    'letterhead', (select jsonb_build_object('name', coalesce(s.brand_name, s.display_name, o.name), 'address', o.address, 'phone', o.phone, 'logo', s.logo_data)
                     from core.organisation o left join desk.settings s on s.org_id = o.id where o.id = m.org_id),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'role', p.role, 'present', p.present,
                          'sign_in', p.user_id is not null and not desk._mtg_learner(p.user_id)) order by p.id)
                          from desk.meeting_person p where p.meeting_id = m.id), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'minutes', i.minutes, 'decision', i.decision,
                'actions', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'title', k.title, 'due_date', k.due_date, 'status', k.status,
                              'who', (select string_agg(a.name, ', ' order by a.name) from desk.task_assignee a where a.task_id = k.id)) order by k.id)
                            from desk.task k where k.meeting_item_id = i.id), '[]'::jsonb)) order by i.ord, i.id)
                          from desk.meeting_item i where i.meeting_id = m.id), '[]'::jsonb),
    'corrections', coalesce((select jsonb_agg(jsonb_build_object('item_id', x.item_id, 'body', x.body, 'by', x.made_by_name, 'at', x.made_at) order by x.id)
                          from desk.meeting_correction x where x.meeting_id = m.id), '[]'::jsonb),
    -- who an action can go to
    'assignable', case when v_manage and m.approved_at is null and m.cancelled_at is null then coalesce((select jsonb_agg(jsonb_build_object('user_id', q.id, 'name', desk._person_name(q.id)) order by desk._person_name(q.id))
        from (select cm.user_id as id from desk.committee_member cm where cm.committee_id = c.id and cm.user_id is not null and desk._mtg_member(c.id, cm.user_id)
              union select u.id from auth.users u where not v_conf and desk._eo_staff(m.org_id, u.id) and not desk._mtg_learner(u.id)
                and u.id in (select g.user_id from desk.role_grant g where g.org_id = m.org_id union select t.user_id from desk.team t where t.org_id = m.org_id
                             union select mm.user_id from core.membership mm where mm.org_id = m.org_id)) q), '[]'::jsonb) else '[]'::jsonb end,
    'can_manage', v_manage, 'can_approve', desk._mtg_member(c.id, auth.uid(), array['chair']));
end $$;

-- the meetings the caller may see in a period (row security decides)
create or replace function desk.meeting_list(p_org uuid, p_from date, p_to date, p_committee bigint default null)
returns table (id bigint, committee_id bigint, committee text, title text, held_on date, starts_at time, place text, confidential boolean, cancelled boolean,
               approved boolean, recorded boolean, quorum integer, members bigint, present bigint, items bigint, decisions bigint, actions bigint, actions_done bigint)
language sql stable set search_path = '' as $$
  select m.id, m.committee_id, c.name, m.title, m.held_on, m.starts_at, m.place, m.confidential, m.cancelled_at is not null, m.approved_at is not null, m.attendance_at is not null, m.quorum,
         (select count(*) from desk.meeting_person p where p.meeting_id = m.id), (select count(*) from desk.meeting_person p where p.meeting_id = m.id and p.present),
         (select count(*) from desk.meeting_item i where i.meeting_id = m.id), (select count(*) from desk.meeting_item i where i.meeting_id = m.id and i.decision is not null),
         (select count(*) from desk.task k where k.meeting_id = m.id), (select count(*) from desk.task k where k.meeting_id = m.id and k.status = 'done')
    from desk.meeting m join desk.committee c on c.id = m.committee_id
   where m.org_id = p_org and m.held_on between p_from and p_to and (p_committee is null or m.committee_id = p_committee)
   order by m.held_on desc, m.starts_at desc, m.id desc
   limit 500
$$;

-- ============================================================ audit trail and data export
create or replace function desk.audit_change() returns trigger
language plpgsql security definer set search_path = '' as $function$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  v_diff jsonb; v_id text;
begin
  if current_setting('desk.quiet', true) = 'on' then return null; end if;
  if tg_table_name like 'meeting%' then return null; end if;
  if tg_table_name in ('task', 'notification') and r ->> 'meeting_id' is not null then return null; end if;
  if tg_table_name in ('task_assignee', 'task_item', 'task_comment', 'notification') and r ->> 'task_id' is not null
     and exists (select 1 from desk.task k where k.id = (r ->> 'task_id')::bigint and k.meeting_id is not null) then return null; end if;
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, jsonb_build_array(desk._mask(jsonb_build_object(k, o -> k)) -> k, desk._mask(jsonb_build_object(k, n -> k)) -> k)) into v_diff
      from jsonb_object_keys(n) k where k not in ('updated_at') and (n -> k) is distinct from (o -> k);
    if v_diff is null then return null; end if;
  end if;
  v_id := coalesce(r ->> 'id', concat_ws(':', r ->> 'user_id', r ->> 'role'), r ->> 'org_id');
  perform desk._log((r ->> 'org_id')::uuid, 'change',
    case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'removed' end,
    tg_table_name, v_id,
    coalesce(r ->> 'name', r ->> 'ref', r ->> 'number', r ->> 'code', r ->> 'role', r ->> 'kind'),
    case when tg_op <> 'INSERT' then desk._mask(o) end, case when tg_op <> 'DELETE' then desk._mask(n) end, v_diff, null);
  return null;
end $function$;

create or replace function desk._export_filter(p_table text, p_cols text[]) returns text
language sql immutable set search_path = '' as $$
  select case when p_table = 'ticket' then ' and not t.confidential'
              when cardinality(p_cols) > 0 then ' and not exists (select 1 from desk.ticket k where k.confidential and k.id in (' || (select string_agg('t.' || quote_ident(c), ', ') from unnest(p_cols) c) || '))'
              else '' end
      || case when p_table = 'meeting' then ' and not t.confidential'
              when p_table in ('meeting_item', 'meeting_person', 'meeting_correction') then ' and not exists (select 1 from desk.meeting m where m.id = t.meeting_id and m.confidential)'
              when p_table = 'task' then ' and not exists (select 1 from desk.meeting m where m.id = t.meeting_id and m.confidential)'
              when p_table in ('task_assignee', 'task_item', 'task_comment') then ' and not exists (select 1 from desk.task x join desk.meeting m on m.id = x.meeting_id where x.id = t.task_id and m.confidential)'
              when p_table = 'notification' then ' and not exists (select 1 from desk.meeting m where m.confidential and (m.id = t.meeting_id or m.id = (select x.meeting_id from desk.task x where x.id = t.task_id)))'
              else '' end
$$;

-- ============================================================ grants
revoke all on function desk._mtg_assigned(bigint, uuid), desk._mtg_task_user(bigint, uuid), desk._mtg_task_lock() from public, anon, authenticated;
revoke all on function desk._mtg_task_see(bigint, bigint) from public, anon;
grant execute on function desk._mtg_task_see(bigint, bigint) to authenticated;
revoke all on function desk.meeting_action_add(bigint, text, uuid, date), desk.meeting_action_remove(bigint), desk.meeting_view(bigint), desk.meeting_list(uuid, date, date, bigint) from public, anon;
grant execute on function desk.meeting_action_add(bigint, text, uuid, date), desk.meeting_action_remove(bigint), desk.meeting_view(bigint), desk.meeting_list(uuid, date, date, bigint) to authenticated;

notify pgrst, 'reload schema';
commit;
