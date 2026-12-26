-- 1140 Eternity Operations: a staff member asks to return a thing they hold (27 December 2026).
-- The holder asks, with a note and up to 3 pictures. A person who may change that asset accepts it (the asset is free
-- again) or sends it back with a reason. People who can only look at that zone or store see the requests. New only.
create table if not exists ops.asset_return (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school(id) on delete cascade,
  asset_id   bigint not null references ops.asset(id) on delete cascade,
  staff_id   bigint not null references public.staff(id) on delete cascade,
  note       text check (char_length(note) <= 500),
  photos     text[] not null default '{}' check (cardinality(photos) <= 3),
  status     text not null default 'asked' check (status in ('asked', 'accepted', 'sent_back', 'closed')),
  condition  text check (condition in ('good', 'damaged', 'not_working')),
  reply      text check (char_length(reply) <= 300),
  decided_by bigint references public.staff(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists asset_return_one_open on ops.asset_return (asset_id) where status = 'asked';
create index if not exists asset_return_asset on ops.asset_return (asset_id, id desc);
create index if not exists asset_return_holder on ops.asset_return (staff_id, id desc);

-- in charge: may change this asset (the zone's or store's staff and heads, heads of assets, the person named for its category)
create or replace function app.asset_in_charge(p_asset bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.not_device(), false) and exists (select 1 from ops.asset a where a.id = p_asset and a.school_id = public.current_school_id()
    and (coalesce(app.ops_in_unit(a.unit_id, 'staff'), false) or coalesce(app.ops_manages('assets'), false)
         or lower(btrim(coalesce(a.category, ''))) = any (app.my_asset_categories())));
$$;
create or replace function app.asset_sees_returns(p_asset bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.asset_in_charge(p_asset), false) or (coalesce(app.not_device(), false) and exists (select 1 from ops.asset a
    where a.id = p_asset and a.school_id = public.current_school_id() and coalesce(app.ops_in_unit(a.unit_id, 'viewer'), false)));
$$;
revoke all on function app.asset_in_charge(bigint), app.asset_sees_returns(bigint) from public, anon;
grant execute on function app.asset_in_charge(bigint), app.asset_sees_returns(bigint) to authenticated;

alter table ops.asset_return enable row level security;
drop policy if exists tenant_isolation on ops.asset_return;
create policy tenant_isolation on ops.asset_return as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists asset_return_read on ops.asset_return;
create policy asset_return_read on ops.asset_return for select to authenticated
  using ((staff_id = (select app.my_staff_id()) and (select app.not_device())) or app.asset_sees_returns(asset_id));
revoke all on ops.asset_return from public, anon, authenticated;
grant select on ops.asset_return to authenticated;
grant all on ops.asset_return to service_role;
drop trigger if exists trg_log_change on ops.asset_return;
create trigger trg_log_change after insert or update or delete on ops.asset_return for each row execute function public.log_change('asset_return');

-- if the asset is given to someone else or taken back another way, a waiting request is closed
create or replace function app.asset_return_stale() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update ops.asset_return set status = 'closed', decided_at = now() where asset_id = new.id and status = 'asked';
  return null;
end $$;
revoke all on function app.asset_return_stale() from public, anon;
drop trigger if exists asset_return_stale on ops.asset;
create trigger asset_return_stale after update of assigned_staff_id on ops.asset for each row
  when (old.assigned_staff_id is distinct from new.assigned_staff_id) execute function app.asset_return_stale();

-- what the signed-in staff member holds now, each with their latest request
create or replace function public.ops_my_things() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := app.my_staff_id(); v_school bigint := public.current_school_id();
begin
  if v_me is null or v_school is null or not coalesce(app.not_device(), false) then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'category', a.category,
           'unit_id', a.unit_id, 'school_id', a.school_id,
           'ask', (select jsonb_build_object('status', r.status, 'note', r.note, 'reply', r.reply, 'at', r.created_at, 'photos', cardinality(r.photos))
                     from ops.asset_return r where r.asset_id = a.id and r.staff_id = v_me order by r.id desc limit 1)) order by a.name, a.code)
      from ops.asset a where a.school_id = v_school and a.assigned_staff_id = v_me and a.status not in ('written_off', 'disposed', 'lost')), '[]'::jsonb);
end $$;

create or replace function public.ops_has_things() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from ops.asset a where a.school_id = public.current_school_id() and a.assigned_staff_id = app.my_staff_id()
                   and a.status not in ('written_off', 'disposed', 'lost')) and coalesce(app.not_device(), false);
$$;

create or replace function public.ops_asset_return_ask(p_asset bigint, p_note text default null, p_photos text[] default '{}') returns bigint
language plpgsql security definer set search_path = '' as $$
declare a ops.asset; v_me bigint := app.my_staff_id(); v_photos text[] := coalesce(p_photos, '{}'); k text; r record; v_id bigint; v_name text;
begin
  select * into a from ops.asset where id = p_asset and school_id = public.current_school_id() for update;
  if a.id is null or v_me is null or not coalesce(app.not_device(), false) or a.assigned_staff_id is distinct from v_me
     or a.status in ('written_off', 'disposed', 'lost') then
    raise exception 'Only the person who holds this can ask to return it';
  end if;
  if exists (select 1 from ops.asset_return x where x.asset_id = a.id and x.status = 'asked') then raise exception 'You have already asked to return this'; end if;
  if char_length(btrim(coalesce(p_note, ''))) > 500 then raise exception 'Keep the note under 500 letters'; end if;
  if cardinality(v_photos) > 3 then raise exception 'Add at most 3 pictures'; end if;
  foreach k in array v_photos loop
    if k !~ ('^ops/' || a.school_id || '/returns/' || a.unit_id || '/[A-Za-z0-9-]+\.(jpg|png|webp)$')
       or exists (select 1 from ops.asset_return x where k = any (x.photos)) then
      raise exception 'That file does not belong here';
    end if;
  end loop;
  insert into ops.asset_return (school_id, asset_id, staff_id, note, photos) values (a.school_id, a.id, v_me, nullif(btrim(p_note), ''), v_photos) returning id into v_id;
  select full_name into v_name from public.staff where id = v_me;
  for r in select distinct x.staff_id from (
             select us.staff_id from ops.ops_unit_staff us where us.unit_id = a.unit_id and us.unit_role in ('head', 'staff')
                and us.starts_on <= current_date and (us.ends_on is null or us.ends_on >= current_date)
             union select c.staff_id from ops.asset_category_staff c where c.school_id = a.school_id and lower(c.category) = lower(btrim(coalesce(a.category, '')))
             union select h.staff_id from app.ops_area_heads(a.school_id, a.unit_id) h) x
           join public.staff st on st.id = x.staff_id and st.left_on is null and st.school_id = a.school_id
           where x.staff_id <> v_me limit 10 loop
    perform public.notify_safe(a.school_id, 'announcement', 'ar-ask:' || v_id || ':' || r.staff_id, null, r.staff_id, null, '{}'::jsonb,
      'Return asked: ' || left(a.code || ' ' || a.name, 100), coalesce(v_name, 'A staff member') || ' wants to return ' || left(a.name, 100) || '. Accept it or send it back.', '/ops/assets/' || a.id);
  end loop;
  return v_id;
end $$;

create or replace function public.ops_asset_return_decide(p_id bigint, p_accept boolean, p_condition text default null, p_reply text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r ops.asset_return; a ops.asset; v_me bigint := app.my_staff_id(); v_reply text := nullif(btrim(coalesce(p_reply, '')), ''); v_cond text; v_holder text;
begin
  select * into r from ops.asset_return where id = p_id and school_id = public.current_school_id() for update;
  if r.id is null or not coalesce(app.asset_in_charge(r.asset_id), false) then raise exception 'Only the person in charge of this can decide'; end if;
  if r.staff_id = v_me and not coalesce(app.ops_manages('assets'), false) then raise exception 'Someone else must decide your own return'; end if;
  if r.status <> 'asked' then raise exception 'This was already decided'; end if;
  if p_accept is null then raise exception 'Accept it or send it back'; end if;
  if char_length(v_reply) > 300 then raise exception 'Keep it under 300 letters'; end if;
  select * into a from ops.asset where id = r.asset_id for update;
  if a.assigned_staff_id is distinct from r.staff_id then raise exception 'They no longer hold this'; end if;
  if p_accept then
    v_cond := case p_condition when 'good' then 'good' when 'damaged' then 'damaged' when 'not_working' then 'not working' end;
    if v_cond is null then raise exception 'Choose the condition it came back in'; end if;
  elsif coalesce(char_length(v_reply), 0) < 3 then
    raise exception 'Say why it is sent back';
  end if;
  update ops.asset_return set status = case when p_accept then 'accepted' else 'sent_back' end, condition = case when p_accept then p_condition end,
         reply = v_reply, decided_by = v_me, decided_at = now() where id = r.id;
  if p_accept then
    select full_name into v_holder from public.staff where id = r.staff_id;
    update ops.asset set assigned_staff_id = null, status = case when status = 'in_use' then 'in_store' else status end where id = a.id;
    insert into ops.asset_event (school_id, asset_id, kind, note, by_staff_id)
    values (a.school_id, a.id, 'return', left(concat_ws('. ', 'Returned by ' || coalesce(v_holder, 'staff'), 'Condition: ' || v_cond,
              'Their note: ' || r.note, 'Checked: ' || v_reply), 1000), v_me);
  end if;
  perform public.notify_safe(a.school_id, 'announcement', 'ar-dec:' || r.id, null, r.staff_id, null, '{}'::jsonb,
    case when p_accept then 'Return accepted: ' else 'Return sent back: ' end || left(a.code || ' ' || a.name, 100),
    case when p_accept then left(a.name, 100) || ' is taken back.' else left(a.name, 100) || ' is still with you: ' || v_reply end, '/dashboard/my-requests');
end $$;
revoke all on function public.ops_my_things(), public.ops_has_things(), public.ops_asset_return_ask(bigint, text, text[]), public.ops_asset_return_decide(bigint, boolean, text, text) from public, anon;
grant execute on function public.ops_my_things(), public.ops_has_things(), public.ops_asset_return_ask(bigint, text, text[]), public.ops_asset_return_decide(bigint, boolean, text, text) to authenticated;

notify pgrst, 'reload schema';
