-- Eternity Desk: Task management (0849). Tasks for the help desk team with assignees, due dates, checklist, comments,
-- repeating tasks, an optional link to an e-office file (0848) or a request, and reports.
-- Idempotent. Needs 0848 (helpers desk._eo_reader, _eo_staff, _eo_visible, _notify_ref), 0346, 0349, 0351.
--
--   desk.task           the task: title, description, priority, status (todo / in_progress / blocked / done), due date, repeat, links
--   desk.task_assignee  who the task is given to (one or several)
--   desk.task_item      the checklist
--   desk.task_comment   comments, append-only
--
-- Who may do what (the database is the judge):
--   read           owner, desk admin, team lead, agent and viewer (a task linked to a confidential file is read only by people who can open that file)
--   create         owner, desk admin, team lead and agent. An agent gives tasks to themselves; team leads and above give them to anyone on the team
--   change a task  its maker, and team leads and above (title, dates, assignees, links)
--   status, checklist, comment   the people it is given to, its maker, team leads and above (comments: any team member who can open it)
--   delete         its maker, and team leads and above
--   viewers        read only
-- A repeating task (daily, weekly or monthly) makes the next one when it is marked done. Reminders (given, due tomorrow, overdue)
-- go through the Desk bell, sent by an hourly sweep. No seed data.
begin;

-- ============================================================ 1. tables
create table if not exists desk.task (
  id                  bigint generated always as identity primary key,
  org_id              uuid not null references core.organisation(id) on delete cascade,
  title               text not null check (char_length(btrim(title)) between 1 and 200),
  description         text check (description is null or char_length(description) <= 4000),
  priority            text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status              text not null default 'todo' check (status in ('todo', 'in_progress', 'blocked', 'done')),
  due_date            date,
  recur               text check (recur is null or recur in ('daily', 'weekly', 'monthly')),
  recur_until         date,
  next_made           boolean not null default false,
  file_id             bigint,
  ticket_id           bigint,
  created_by          uuid references auth.users(id) on delete set null,
  created_by_name     text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  completed_at        timestamptz,
  completed_by        uuid references auth.users(id) on delete set null,
  reminded_due_on     date,
  reminded_overdue_on date,
  unique (org_id, id),
  foreign key (org_id, file_id) references desk.eo_file (org_id, id) on delete set null (file_id),
  foreign key (org_id, ticket_id) references desk.ticket (org_id, id) on delete set null (ticket_id),
  check (recur is null or due_date is not null),
  check ((status = 'done') = (completed_at is not null))
);
create index if not exists task_org_status on desk.task (org_id, status, due_date);
create index if not exists task_creator on desk.task (org_id, created_by);
create index if not exists task_file on desk.task (file_id) where file_id is not null;
create index if not exists task_ticket on desk.task (ticket_id) where ticket_id is not null;

create table if not exists desk.task_assignee (
  org_id      uuid not null,
  task_id     bigint not null,
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null,
  assigned_at timestamptz not null default now(),
  primary key (task_id, user_id),
  foreign key (org_id, task_id) references desk.task (org_id, id) on delete cascade
);
create index if not exists task_assignee_user on desk.task_assignee (user_id, task_id);

create table if not exists desk.task_item (
  id       bigint generated always as identity primary key,
  org_id   uuid not null,
  task_id  bigint not null,
  label    text not null check (char_length(btrim(label)) between 1 and 200),
  done     boolean not null default false,
  done_at  timestamptz,
  done_by  uuid references auth.users(id) on delete set null,
  position integer not null default 0,
  foreign key (org_id, task_id) references desk.task (org_id, id) on delete cascade
);
create index if not exists task_item_task on desk.task_item (task_id, position, id);

create table if not exists desk.task_comment (
  id          bigint generated always as identity primary key,
  org_id      uuid not null,
  task_id     bigint not null,
  author      uuid references auth.users(id) on delete set null,
  author_name text not null,
  body        text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at  timestamptz not null default now(),
  foreign key (org_id, task_id) references desk.task (org_id, id) on delete cascade
);
create index if not exists task_comment_task on desk.task_comment (task_id, id);

create or replace function desk._task_comment_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'Comments cannot be changed or removed';
end $$;
drop trigger if exists task_comment_no_change on desk.task_comment;
create trigger task_comment_no_change before update or delete on desk.task_comment for each row execute function desk._task_comment_guard();

-- ============================================================ 2. who may see what
-- a user in the trail of a file (for giving a task linked to a confidential file)
create or replace function desk._eo_user_in_trail(p_file bigint, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from desk.eo_file f where f.id = p_file and (f.created_by = p_user or f.with_user = p_user))
      or exists (select 1 from desk.eo_move m where m.file_id = p_file and (m.to_user = p_user or m.from_user = p_user))
$$;

-- the file and the request a task is linked to must be ones the caller may open
create or replace function desk._task_link_ok(p_file bigint, p_ticket bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select (p_file is null or desk._eo_visible(p_file))
     and (p_ticket is null or exists (select 1 from desk.ticket t where t.id = p_ticket and desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id)))
$$;

create or replace function desk._task_visible(p_task bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from desk.task k where k.id = p_task and desk._eo_reader(k.org_id) and desk._task_link_ok(k.file_id, k.ticket_id))
$$;

-- the task, locked, with what the caller may do with it
create or replace function desk._task_get(p_task bigint) returns desk.task
language plpgsql security definer set search_path = '' as $$
declare k desk.task;
begin
  select * into k from desk.task where id = p_task for update;
  if k.id is null or not desk._task_visible(p_task) then raise exception 'Task not found'; end if;
  if not desk.has_role(k.org_id, 'agent') then raise exception 'Your role cannot change tasks'; end if;
  return k;
end $$;

create or replace function desk._task_is_party(k desk.task) returns boolean
language sql stable security definer set search_path = '' as $$
  select k.created_by = auth.uid() or desk.has_role(k.org_id, 'team_lead')
      or exists (select 1 from desk.task_assignee a where a.task_id = k.id and a.user_id = auth.uid())
$$;

-- ============================================================ 3. row security (read only; writes use the functions)
alter table desk.task          enable row level security;
alter table desk.task_assignee enable row level security;
alter table desk.task_item     enable row level security;
alter table desk.task_comment  enable row level security;

drop policy if exists task_read on desk.task;
create policy task_read on desk.task for select to authenticated using (desk._eo_reader(org_id) and desk._task_link_ok(file_id, ticket_id));
drop policy if exists task_assignee_read on desk.task_assignee;
create policy task_assignee_read on desk.task_assignee for select to authenticated using (desk._task_visible(task_id));
drop policy if exists task_item_read on desk.task_item;
create policy task_item_read on desk.task_item for select to authenticated using (desk._task_visible(task_id));
drop policy if exists task_comment_read on desk.task_comment;
create policy task_comment_read on desk.task_comment for select to authenticated using (desk._task_visible(task_id));

revoke all on desk.task, desk.task_assignee, desk.task_item, desk.task_comment from public, anon, authenticated;
grant select on desk.task, desk.task_assignee, desk.task_item, desk.task_comment to authenticated;
grant select, insert, update, delete on desk.task, desk.task_assignee, desk.task_item, desk.task_comment to service_role;

-- ============================================================ 4. writing
-- Sets who the task is given to. An agent can only give a task to themselves. Everyone must be on the team, and for a task linked
-- to a confidential file, in that file's trail. New people are told.
create or replace function desk._task_assign(k desk.task, p_users uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid; v_lead boolean := desk.has_role(k.org_id, 'team_lead'); v_conf boolean;
begin
  select coalesce(f.confidential, false) into v_conf from desk.eo_file f where f.id = k.file_id;
  foreach u in array coalesce(p_users, '{}') loop
    if u <> auth.uid() and not v_lead then raise exception 'You can give a task to yourself. Team leads give tasks to others'; end if;
    if not desk._eo_staff(k.org_id, u) then raise exception 'A task can only be given to someone on the help desk team'; end if;
    if coalesce(v_conf, false) and not desk._eo_user_in_trail(k.file_id, u) then raise exception 'This task is linked to a confidential file: give it only to people who can open that file'; end if;
  end loop;
  delete from desk.task_assignee a where a.task_id = k.id and not (a.user_id = any (coalesce(p_users, '{}')));
  for u in select x from unnest(coalesce(p_users, '{}')) x loop
    insert into desk.task_assignee (org_id, task_id, user_id, name) values (k.org_id, k.id, u, desk._person_name(u)) on conflict do nothing;
    if found and u <> auth.uid() then perform desk._notify_ref(k.org_id, u, 'task_assigned', null, k.id); end if;
  end loop;
end $$;

create or replace function desk._task_users(p_in jsonb) returns uuid[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct x::uuid), '{}') from jsonb_array_elements_text(coalesce(p_in -> 'assignees', '[]'::jsonb)) x
$$;

-- p_in: title, description, priority, due_date (YYYY-MM-DD), recur (daily|weekly|monthly), recur_until, assignees [user ids],
--       file_id, ticket_id, items [labels]. No assignee means the person who makes it.
create or replace function desk.task_create(p_org uuid, p_in jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid(); v_title text := btrim(coalesce(p_in ->> 'title', '')); v_pri text := coalesce(nullif(p_in ->> 'priority', ''), 'normal');
  v_due date := nullif(p_in ->> 'due_date', '')::date; v_rec text := nullif(p_in ->> 'recur', ''); v_until date := nullif(p_in ->> 'recur_until', '')::date;
  v_file bigint := nullif(p_in ->> 'file_id', '')::bigint; v_ticket bigint := nullif(p_in ->> 'ticket_id', '')::bigint;
  v_users uuid[] := desk._task_users(p_in); v_id bigint; k desk.task; i text; n integer := 0;
begin
  if v_me is null or not desk.has_role(p_org, 'agent') then raise exception 'Your role cannot create tasks'; end if;
  if char_length(v_title) not between 1 and 200 then raise exception 'Give the task a title (up to 200 characters)'; end if;
  if v_pri not in ('low', 'normal', 'high', 'urgent') then raise exception 'Unknown priority'; end if;
  if v_rec is not null and v_rec not in ('daily', 'weekly', 'monthly') then raise exception 'Repeat daily, weekly or monthly'; end if;
  if v_rec is not null and v_due is null then raise exception 'A repeating task needs a due date'; end if;
  if v_until is not null and v_due is not null and v_until < v_due then raise exception 'The repeat end date is before the due date'; end if;
  if char_length(coalesce(p_in ->> 'description', '')) > 4000 then raise exception 'The description is too long'; end if;
  if v_file is not null and not exists (select 1 from desk.eo_file f where f.id = v_file and f.org_id = p_org and desk._eo_visible(f.id)) then raise exception 'File not found'; end if;
  if v_ticket is not null then
    if not exists (select 1 from desk.ticket t where t.id = v_ticket and t.org_id = p_org and desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id)) then raise exception 'Request not found'; end if;
  end if;
  if cardinality(v_users) = 0 then v_users := array[v_me]; end if;
  insert into desk.task (org_id, title, description, priority, due_date, recur, recur_until, file_id, ticket_id, created_by, created_by_name)
  values (p_org, v_title, nullif(btrim(coalesce(p_in ->> 'description', '')), ''), v_pri, v_due, v_rec, v_until, v_file, v_ticket, v_me, desk._person_name(v_me))
  returning * into k;
  perform desk._task_assign(k, v_users);
  for i in select x from jsonb_array_elements_text(coalesce(p_in -> 'items', '[]'::jsonb)) x loop
    if btrim(i) <> '' then n := n + 1; insert into desk.task_item (org_id, task_id, label, position) values (p_org, k.id, left(btrim(i), 200), n); end if;
  end loop;
  return k.id;
end $$;

-- change a task: only the keys present in p_in change (due_date, recur, recur_until, file_id, ticket_id may be set to null)
create or replace function desk.task_update(p_task bigint, p_in jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k desk.task := desk._task_get(p_task); n desk.task; v_due date; v_file bigint; v_ticket bigint;
begin
  if not (k.created_by = auth.uid() or desk.has_role(k.org_id, 'team_lead')) then raise exception 'Only its maker or a team lead can change this task'; end if;
  n := k;
  if p_in ? 'title' then n.title := btrim(coalesce(p_in ->> 'title', '')); end if;
  if p_in ? 'description' then n.description := nullif(btrim(coalesce(p_in ->> 'description', '')), ''); end if;
  if p_in ? 'priority' then n.priority := coalesce(nullif(p_in ->> 'priority', ''), 'normal'); end if;
  if p_in ? 'due_date' then n.due_date := nullif(p_in ->> 'due_date', '')::date; end if;
  if p_in ? 'recur' then n.recur := nullif(p_in ->> 'recur', ''); end if;
  if p_in ? 'recur_until' then n.recur_until := nullif(p_in ->> 'recur_until', '')::date; end if;
  if p_in ? 'file_id' then
    v_file := nullif(p_in ->> 'file_id', '')::bigint;
    if v_file is not null and not exists (select 1 from desk.eo_file f where f.id = v_file and f.org_id = k.org_id and desk._eo_visible(f.id)) then raise exception 'File not found'; end if;
    n.file_id := v_file;
  end if;
  if p_in ? 'ticket_id' then
    v_ticket := nullif(p_in ->> 'ticket_id', '')::bigint;
    if v_ticket is not null and not exists (select 1 from desk.ticket t where t.id = v_ticket and t.org_id = k.org_id and desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id)) then raise exception 'Request not found'; end if;
    n.ticket_id := v_ticket;
  end if;
  if char_length(n.title) not between 1 and 200 then raise exception 'Give the task a title (up to 200 characters)'; end if;
  if n.priority not in ('low', 'normal', 'high', 'urgent') then raise exception 'Unknown priority'; end if;
  if n.recur is not null and n.recur not in ('daily', 'weekly', 'monthly') then raise exception 'Repeat daily, weekly or monthly'; end if;
  if n.recur is not null and n.due_date is null then raise exception 'A repeating task needs a due date'; end if;
  if n.recur_until is not null and n.due_date is not null and n.recur_until < n.due_date then raise exception 'The repeat end date is before the due date'; end if;
  if char_length(coalesce(n.description, '')) > 4000 then raise exception 'The description is too long'; end if;
  update desk.task set title = n.title, description = n.description, priority = n.priority, due_date = n.due_date, recur = n.recur, recur_until = n.recur_until,
         file_id = n.file_id, ticket_id = n.ticket_id, updated_at = now(),
         reminded_due_on = case when n.due_date is distinct from k.due_date then null else reminded_due_on end,
         reminded_overdue_on = case when n.due_date is distinct from k.due_date then null else reminded_overdue_on end
   where id = k.id returning * into n;
  if p_in ? 'assignees' then perform desk._task_assign(n, desk._task_users(p_in)); end if;
  if p_in ? 'file_id' and n.file_id is not null then
    -- a task moved onto a confidential file may only be with people who can open it
    if exists (select 1 from desk.eo_file f where f.id = n.file_id and f.confidential) and exists (
        select 1 from desk.task_assignee a where a.task_id = n.id and not desk._eo_user_in_trail(n.file_id, a.user_id)) then
      raise exception 'This task is linked to a confidential file: give it only to people who can open that file';
    end if;
  end if;
end $$;

-- the date of the next turn of a repeating task: one step after the due date, never in the past
create or replace function desk._task_next_due(p_due date, p_recur text) returns date
language plpgsql stable set search_path = '' as $$
declare d date := p_due; today date := (now() at time zone 'Asia/Kolkata')::date; step interval := case p_recur when 'daily' then interval '1 day' when 'weekly' then interval '7 days' else interval '1 month' end;
begin
  d := (d + step)::date;
  while d < today loop d := (d + step)::date; end loop;
  return d;
end $$;

create or replace function desk.task_status(p_task bigint, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare k desk.task := desk._task_get(p_task); v_next date; v_new bigint; r record;
begin
  if p_status not in ('todo', 'in_progress', 'blocked', 'done') then raise exception 'Unknown status'; end if;
  if not desk._task_is_party(k) then raise exception 'Only the people it is given to, its maker or a team lead can change its status'; end if;
  if p_status = k.status then return; end if;
  update desk.task set status = p_status, updated_at = now(),
         completed_at = case when p_status = 'done' then now() end, completed_by = case when p_status = 'done' then auth.uid() end where id = k.id;
  if p_status = 'done' and k.recur is not null and not k.next_made then
    v_next := desk._task_next_due(k.due_date, k.recur);
    if k.recur_until is null or v_next <= k.recur_until then
      insert into desk.task (org_id, title, description, priority, due_date, recur, recur_until, file_id, ticket_id, created_by, created_by_name)
      values (k.org_id, k.title, k.description, k.priority, v_next, k.recur, k.recur_until, k.file_id, k.ticket_id, k.created_by, k.created_by_name) returning id into v_new;
      insert into desk.task_assignee (org_id, task_id, user_id, name) select k.org_id, v_new, a.user_id, a.name from desk.task_assignee a where a.task_id = k.id;
      insert into desk.task_item (org_id, task_id, label, position) select k.org_id, v_new, i.label, i.position from desk.task_item i where i.task_id = k.id;
      for r in select a.user_id from desk.task_assignee a where a.task_id = v_new loop perform desk._notify_ref(k.org_id, r.user_id, 'task_assigned', null, v_new); end loop;
    end if;
    update desk.task set next_made = true where id = k.id;
  end if;
end $$;

create or replace function desk.task_item_add(p_task bigint, p_label text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare k desk.task := desk._task_get(p_task); v_id bigint;
begin
  if not desk._task_is_party(k) then raise exception 'Only the people it is given to, its maker or a team lead can change the checklist'; end if;
  if char_length(btrim(coalesce(p_label, ''))) not between 1 and 200 then raise exception 'Write the checklist item (up to 200 characters)'; end if;
  insert into desk.task_item (org_id, task_id, label, position)
  values (k.org_id, k.id, btrim(p_label), coalesce((select max(i.position) from desk.task_item i where i.task_id = k.id), 0) + 1) returning id into v_id;
  return v_id;
end $$;

create or replace function desk.task_item_set(p_item bigint, p_done boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare i desk.task_item; k desk.task;
begin
  select * into i from desk.task_item where id = p_item;
  if i.id is null then raise exception 'Task not found'; end if;
  k := desk._task_get(i.task_id);
  if not desk._task_is_party(k) then raise exception 'Only the people it is given to, its maker or a team lead can change the checklist'; end if;
  update desk.task_item set done = coalesce(p_done, false), done_at = case when coalesce(p_done, false) then now() end, done_by = case when coalesce(p_done, false) then auth.uid() end where id = i.id;
end $$;

create or replace function desk.task_item_remove(p_item bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare i desk.task_item; k desk.task;
begin
  select * into i from desk.task_item where id = p_item;
  if i.id is null then raise exception 'Task not found'; end if;
  k := desk._task_get(i.task_id);
  if not desk._task_is_party(k) then raise exception 'Only the people it is given to, its maker or a team lead can change the checklist'; end if;
  delete from desk.task_item where id = i.id;
end $$;

create or replace function desk.task_comment_add(p_task bigint, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare k desk.task := desk._task_get(p_task); v_id bigint; r record;
begin
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 2000 then raise exception 'Write the comment (up to 2000 characters)'; end if;
  insert into desk.task_comment (org_id, task_id, author, author_name, body) values (k.org_id, k.id, auth.uid(), desk._person_name(auth.uid()), btrim(p_body)) returning id into v_id;
  for r in select u from (select a.user_id as u from desk.task_assignee a where a.task_id = k.id union select k.created_by) x where u is not null and u <> auth.uid() loop
    perform desk._notify_ref(k.org_id, r.u, 'task_comment', null, k.id);
  end loop;
  return v_id;
end $$;

create or replace function desk.task_delete(p_task bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare k desk.task := desk._task_get(p_task);
begin
  if not (k.created_by = auth.uid() or desk.has_role(k.org_id, 'team_lead')) then raise exception 'Only its maker or a team lead can delete this task'; end if;
  delete from desk.task where id = k.id;
end $$;

-- ============================================================ 5. reading
-- p_view: mine (given to me, not done), made (made by me, not done), team (everything not done, and done in the last 14 days),
--         overdue (past the due date, not done), done (done in the last 30 days). p_who: only tasks given to this person.
-- Runs as the caller, so row security decides what is in it.
create or replace function desk.task_list(p_org uuid, p_view text, p_who uuid default null)
returns table (id bigint, title text, status text, priority text, due_date date, overdue boolean, recur text, created_by uuid, created_by_name text,
               file_id bigint, file_no text, ticket_id bigint, assignees jsonb, items_total bigint, items_done bigint, comments bigint, completed_at timestamptz, created_at timestamptz)
language sql stable set search_path = '' as $$
  select k.id, k.title, k.status, k.priority, k.due_date, coalesce(k.status <> 'done' and k.due_date < desk.today(), false), k.recur, k.created_by, k.created_by_name,
         k.file_id, f.file_no, k.ticket_id,
         coalesce((select jsonb_agg(jsonb_build_object('user_id', a.user_id, 'name', a.name) order by a.name) from desk.task_assignee a where a.task_id = k.id), '[]'::jsonb),
         (select count(*) from desk.task_item i where i.task_id = k.id), (select count(*) from desk.task_item i where i.task_id = k.id and i.done),
         (select count(*) from desk.task_comment c where c.task_id = k.id), k.completed_at, k.created_at
    from desk.task k left join desk.eo_file f on f.id = k.file_id
   where k.org_id = p_org
     and case p_view
           when 'mine'    then k.status <> 'done' and exists (select 1 from desk.task_assignee a where a.task_id = k.id and a.user_id = auth.uid())
           when 'made'    then k.status <> 'done' and k.created_by = auth.uid()
           when 'team'    then k.status <> 'done' or k.completed_at > now() - interval '14 days'
           when 'overdue' then k.status <> 'done' and k.due_date < desk.today()
           when 'done'    then k.status = 'done' and k.completed_at > now() - interval '30 days'
           else false end
     and (p_who is null or exists (select 1 from desk.task_assignee a where a.task_id = k.id and a.user_id = p_who))
   order by k.due_date nulls last, k.id desc
   limit 500
$$;

create or replace function desk.task_view(p_task bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k desk.task; v_party boolean; v_writer boolean;
begin
  select * into k from desk.task where id = p_task;
  if k.id is null or not desk._task_visible(p_task) then raise exception 'Task not found'; end if;
  v_writer := desk.has_role(k.org_id, 'agent');
  v_party := v_writer and desk._task_is_party(k);
  return jsonb_build_object(
    'task', to_jsonb(k) - 'reminded_due_on' - 'reminded_overdue_on',
    'assignees', coalesce((select jsonb_agg(jsonb_build_object('user_id', a.user_id, 'name', a.name) order by a.name) from desk.task_assignee a where a.task_id = k.id), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.position, i.id) from desk.task_item i where i.task_id = k.id), '[]'::jsonb),
    'comments', coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from desk.task_comment c where c.task_id = k.id), '[]'::jsonb),
    'file', (select jsonb_build_object('id', f.id, 'file_no', f.file_no, 'subject', f.subject) from desk.eo_file f where f.id = k.file_id),
    'ticket', (select jsonb_build_object('id', t.id, 'ref', t.ref, 'subject', t.subject) from desk.ticket t where t.id = k.ticket_id),
    'can_edit', v_writer and (k.created_by = auth.uid() or desk.has_role(k.org_id, 'team_lead')),
    'can_status', v_party, 'can_comment', v_writer,
    'can_assign_others', v_writer and desk.has_role(k.org_id, 'team_lead'));
end $$;

-- Done on time and overdue by person, for tasks whose due date falls in the period.
--   on time = done on or before the due date (India time); late = done after it; overdue open = not done and past the due date
--   done on time % = on time / (on time + late + overdue open)   (tasks not yet due are left out)
-- A task given to two people counts once for each; the totals count each task once.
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
      from desk.task k where k.org_id = p_org and k.due_date between p_from and p_to),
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

-- ============================================================ 6. reminders (hourly, by cron)
-- Due today or tomorrow: the people it is given to, once. Past the due date: them and its maker, once. A new due date starts again.
create or replace function desk.task_sweep() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; u uuid; n integer := 0; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not pg_try_advisory_xact_lock(hashtext('desk.task_sweep')) then return 0; end if;
  for r in
    with b as (
      update desk.task set reminded_due_on = v_today
       where id in (select k.id from desk.task k where k.status <> 'done' and k.due_date between v_today and v_today + 1 and k.reminded_due_on is null and desk.writable(k.org_id) limit 2000)
      returning id, org_id)
    select * from b loop
    n := n + 1;
    for u in select a.user_id from desk.task_assignee a where a.task_id = r.id loop perform desk._notify_ref(r.org_id, u, 'task_due_soon', null, r.id); end loop;
  end loop;
  for r in
    with b as (
      update desk.task set reminded_overdue_on = v_today
       where id in (select k.id from desk.task k where k.status <> 'done' and k.due_date < v_today and k.reminded_overdue_on is null and desk.writable(k.org_id) limit 2000)
      returning id, org_id, created_by)
    select * from b loop
    n := n + 1;
    for u in select a.user_id from desk.task_assignee a where a.task_id = r.id union select r.created_by loop perform desk._notify_ref(r.org_id, u, 'task_overdue', null, r.id); end loop;
  end loop;
  return n;
end $$;

do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'desk-task-sweep';
    perform cron.schedule('desk-task-sweep', '27 * * * *', 'select desk.task_sweep();');
  end if;
exception when others then raise warning 'cron not set: %', sqlerrm;
end $c$;

-- ============================================================ 7. grants
revoke all on function desk._eo_user_in_trail(bigint, uuid), desk._task_get(bigint), desk._task_is_party(desk.task), desk._task_assign(desk.task, uuid[]), desk._task_users(jsonb),
  desk._task_next_due(date, text), desk._task_comment_guard(), desk.task_sweep() from public, anon, authenticated;
-- row policies call these as the signed-in user
revoke all on function desk._task_link_ok(bigint, bigint), desk._task_visible(bigint) from public, anon;
grant execute on function desk._task_link_ok(bigint, bigint), desk._task_visible(bigint) to authenticated;
revoke all on function desk.task_create(uuid, jsonb), desk.task_update(bigint, jsonb), desk.task_status(bigint, text), desk.task_item_add(bigint, text), desk.task_item_set(bigint, boolean),
  desk.task_item_remove(bigint), desk.task_comment_add(bigint, text), desk.task_delete(bigint), desk.task_list(uuid, text, uuid), desk.task_view(bigint), desk.task_report(uuid, date, date)
  from public, anon;
grant execute on function desk.task_create(uuid, jsonb), desk.task_update(bigint, jsonb), desk.task_status(bigint, text), desk.task_item_add(bigint, text), desk.task_item_set(bigint, boolean),
  desk.task_item_remove(bigint), desk.task_comment_add(bigint, text), desk.task_delete(bigint), desk.task_list(uuid, text, uuid), desk.task_view(bigint), desk.task_report(uuid, date, date) to authenticated;
grant execute on function desk.task_sweep() to service_role;

notify pgrst, 'reload schema';
commit;
