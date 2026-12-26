-- 1097: Eternity HR staff policies. HR writes and publishes a policy (service rules, code of conduct, POSH and so on); every
-- member of staff it is meant for reads it and confirms. HR sees who has and who has not. A changed text is a new version and
-- is read again. Additive only.

create table if not exists hr.staff_policy (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  title          text not null check (char_length(btrim(title)) between 1 and 150),
  body           text check (body is null or char_length(body) <= 20000),
  link_url       text check (link_url is null or (char_length(link_url) <= 500 and link_url ~* '^https://[^\s]+$')),
  staff_category text check (staff_category is null or staff_category in ('teaching', 'non_teaching', 'admin', 'support')),
  status         text not null default 'draft' check (status in ('draft', 'published', 'withdrawn')),
  version        integer not null default 1,
  published_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (org_id, id),
  check (body is not null or link_url is not null)
);
create index if not exists staff_policy_org on hr.staff_policy (org_id, status);

create table if not exists hr.staff_policy_ack (
  org_id      uuid not null,
  policy_id   bigint not null,
  version     integer not null,
  employee_id bigint not null,
  acked_at    timestamptz not null default now(),
  primary key (policy_id, version, employee_id),
  foreign key (org_id, policy_id)   references hr.staff_policy (org_id, id) on delete cascade deferrable initially deferred,
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade deferrable initially deferred
);
create index if not exists staff_policy_ack_emp on hr.staff_policy_ack (employee_id);

-- is this signed-in person one of the staff the policy is for
create or replace function hr._policy_for_me(p_org uuid, p_category text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from hr.employee e where e.org_id = p_org and e.id = hr.my_employee(p_org)
                  and (p_category is null or e.staff_category = p_category))
$$;

alter table hr.staff_policy enable row level security;
alter table hr.staff_policy_ack enable row level security;
drop policy if exists device_block on hr.staff_policy;
create policy device_block on hr.staff_policy as restrictive for all to authenticated using ((select app.not_device())) with check ((select app.not_device()));
drop policy if exists device_block on hr.staff_policy_ack;
create policy device_block on hr.staff_policy_ack as restrictive for all to authenticated using ((select app.not_device())) with check ((select app.not_device()));
drop policy if exists staff_policy_read on hr.staff_policy;
create policy staff_policy_read on hr.staff_policy for select to authenticated
  using (hr.can_edit_records(org_id) or (status = 'published' and hr._policy_for_me(org_id, staff_category)));
drop policy if exists staff_policy_ack_read on hr.staff_policy_ack;
create policy staff_policy_ack_read on hr.staff_policy_ack for select to authenticated
  using (hr.can_edit_records(org_id) or employee_id = hr.my_employee(org_id));
revoke all on hr.staff_policy, hr.staff_policy_ack from public, anon, authenticated;
grant select on hr.staff_policy, hr.staff_policy_ack to authenticated;
grant all on hr.staff_policy, hr.staff_policy_ack to service_role;
select hr.attach_write_guard('hr.staff_policy'), hr.attach_write_guard('hr.staff_policy_ack');
select hr.attach_audit('hr.staff_policy');

create or replace function hr._policy_notify(p_policy bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare p hr.staff_policy;
begin
  select * into p from hr.staff_policy where id = p_policy;
  if p.status is distinct from 'published' then return; end if;
  perform hr._notify_many(p.org_id, (
    select coalesce(jsonb_agg(jsonb_build_object('user', e.user_id, 'kind', 'policy', 'title', 'Please read: ' || p.title,
      'body', 'A staff policy is waiting for you to read and confirm.', 'link', '/policies', 'key', 'policy:' || p.id || ':' || p.version)), '[]'::jsonb)
    from hr.employee e
    where e.org_id = p.org_id and e.status <> 'left' and e.user_id is not null and (p.staff_category is null or e.staff_category = p.staff_category)));
end $$;

create or replace function hr.save_staff_policy(p_org uuid, p_id bigint, p_title text, p_body text, p_link text, p_category text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare p hr.staff_policy; v_id bigint; v_body text := nullif(btrim(p_body), ''); v_link text := nullif(btrim(p_link), ''); v_changed boolean;
begin
  if not coalesce(hr.can_edit_records(p_org), false) then raise exception 'Only HR can write staff policies'; end if;
  if nullif(btrim(p_title), '') is null then raise exception 'Give the policy a title'; end if;
  if v_body is null and v_link is null then raise exception 'Write the policy or give a link to it'; end if;
  if v_link is not null and v_link !~* '^https://[^\s]+$' then raise exception 'The link must start with https://'; end if;
  if p_id is null then
    insert into hr.staff_policy (org_id, title, body, link_url, staff_category)
    values (p_org, btrim(p_title), v_body, v_link, nullif(p_category, '')) returning id into v_id;
    return v_id;
  end if;
  select * into p from hr.staff_policy where id = p_id and org_id = p_org for update;
  if not found then raise exception 'Policy not found'; end if;
  v_changed := p.status = 'published' and (p.body is distinct from v_body or p.link_url is distinct from v_link);
  update hr.staff_policy set title = btrim(p_title), body = v_body, link_url = v_link, staff_category = nullif(p_category, ''),
         version = version + case when v_changed then 1 else 0 end, published_at = case when v_changed then now() else published_at end,
         updated_at = now()
   where id = p.id;
  if v_changed then perform hr._policy_notify(p.id); end if;
  return p.id;
end $$;

create or replace function hr.set_staff_policy(p_id bigint, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare p hr.staff_policy;
begin
  select * into p from hr.staff_policy where id = p_id for update;
  if not found or not coalesce(hr.can_edit_records(p.org_id), false) then raise exception 'Only HR can publish staff policies'; end if;
  if p_status is null or p_status not in ('published', 'withdrawn') then raise exception 'Unknown status'; end if;
  if p.status = p_status then return; end if;
  update hr.staff_policy set status = p_status, published_at = case when p_status = 'published' then now() else published_at end, updated_at = now() where id = p.id;
  if p_status = 'published' then perform hr._policy_notify(p.id); end if;
end $$;

-- the version is the one the person had on screen, so nobody confirms a text they have not seen
create or replace function hr.ack_staff_policy(p_id bigint, p_version integer) returns void
language plpgsql security definer set search_path = '' as $$
declare p hr.staff_policy;
begin
  select * into p from hr.staff_policy where id = p_id for update;
  if not found or p.status <> 'published' or not coalesce(hr._policy_for_me(p.org_id, p.staff_category), false) then
    raise exception 'This policy is not waiting for you';
  end if;
  if p.version is distinct from p_version then raise exception 'The policy has changed. Please read it again.'; end if;
  insert into hr.staff_policy_ack (org_id, policy_id, version, employee_id)
  values (p.org_id, p.id, p.version, hr.my_employee(p.org_id)) on conflict do nothing;
end $$;

-- HR: how many of the staff each policy is for have confirmed the present version, and who has not
create or replace function hr.policy_progress(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(hr.can_edit_records(p_org), false) then raise exception 'Only HR can see who has read'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('policy_id', p.id, 'total', t.total, 'read', t.total - t.waiting, 'waiting', t.names))
    from hr.staff_policy p
    cross join lateral (
      select count(*) as total, count(*) filter (where a.employee_id is null) as waiting,
             coalesce(jsonb_agg(e.full_name || ' (' || e.code || ')' order by e.full_name) filter (where a.employee_id is null), '[]'::jsonb) as names
        from hr.employee e
        left join hr.staff_policy_ack a on a.policy_id = p.id and a.version = p.version and a.employee_id = e.id
       where e.org_id = p.org_id and e.status <> 'left' and (p.staff_category is null or e.staff_category = p.staff_category)) t
    where p.org_id = p_org and p.status = 'published'), '[]'::jsonb);
end $$;

revoke all on function hr._policy_for_me(uuid, text), hr._policy_notify(bigint), hr.save_staff_policy(uuid, bigint, text, text, text, text),
  hr.set_staff_policy(bigint, text), hr.ack_staff_policy(bigint, integer), hr.policy_progress(uuid) from public, anon;
revoke all on function hr._policy_notify(bigint) from authenticated;
grant execute on function hr._policy_for_me(uuid, text), hr.save_staff_policy(uuid, bigint, text, text, text, text), hr.set_staff_policy(bigint, text),
  hr.ack_staff_policy(bigint, integer), hr.policy_progress(uuid) to authenticated, service_role;
notify pgrst, 'reload schema';
