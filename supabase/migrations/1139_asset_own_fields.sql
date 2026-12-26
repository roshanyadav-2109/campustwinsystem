-- 1139 Eternity Operations: the institution's own fields for a category of assets (27 December 2026).
-- The office or the head of facilities adds them; anyone who can change the asset fills them in. At most 12 for a category.
-- New table, one new empty column and new functions. An asset saved by any other path is not asked for these.
create table if not exists ops.asset_field (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school(id) on delete cascade,
  category   text not null check (char_length(btrim(category)) between 1 and 60),
  name       text not null check (char_length(btrim(name)) between 1 and 40),
  kind       text not null check (kind in ('text', 'number', 'date', 'yesno')),
  required   boolean not null default false,
  created_at timestamptz not null default now(),
  removed_at timestamptz
);
create unique index if not exists asset_field_name on ops.asset_field (school_id, lower(category), lower(name)) where removed_at is null;
alter table ops.asset add column if not exists extra jsonb check (jsonb_typeof(extra) = 'object');

-- people who work with assets: the manager, a zone or store, a category, or holding one. Not students or parents.
create or replace function app.asset_field_reader() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.not_device(), false) and app.my_staff_id() is not null and (
    coalesce(app.asset_category_manager(), false) or cardinality(app.my_ops_unit_ids('viewer')) > 0 or cardinality(app.my_asset_categories()) > 0
    or exists (select 1 from ops.asset a where a.school_id = public.current_school_id() and a.assigned_staff_id = app.my_staff_id()));
$$;
revoke all on function app.asset_field_reader() from public, anon;
grant execute on function app.asset_field_reader() to authenticated;

alter table ops.asset_field enable row level security;
drop policy if exists tenant_isolation on ops.asset_field;
create policy tenant_isolation on ops.asset_field as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists asset_field_read on ops.asset_field;
create policy asset_field_read on ops.asset_field for select to authenticated using ((select app.asset_field_reader()));
revoke all on ops.asset_field from public, anon, authenticated;
grant select on ops.asset_field to authenticated;
grant all on ops.asset_field to service_role;
drop trigger if exists trg_log_change on ops.asset_field;
create trigger trg_log_change after insert or update or delete on ops.asset_field for each row execute function public.log_change('asset_field');

create or replace function public.ops_asset_field_add(p_category text, p_name text, p_kind text, p_required boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_cat text := btrim(coalesce(p_category, '')); v_name text := btrim(coalesce(p_name, '')); v_id bigint;
begin
  if v_school is null or not coalesce(app.asset_category_manager(), false) then raise exception 'Only the office or the head of facilities can change this'; end if;
  if char_length(v_cat) not between 1 and 60 then raise exception 'Give the category'; end if;
  if char_length(v_name) not between 1 and 40 then raise exception 'Give the field a name of up to 40 letters'; end if;
  if coalesce(p_kind, '') not in ('text', 'number', 'date', 'yesno') then raise exception 'Choose text, number, date or yes/no'; end if;
  perform pg_advisory_xact_lock(hashtextextended('asset-field:' || v_school || ':' || lower(v_cat), 0));
  if exists (select 1 from ops.asset_field f where f.school_id = v_school and lower(f.category) = lower(v_cat) and lower(f.name) = lower(v_name) and f.removed_at is null) then
    raise exception 'This category already has a field with that name';
  end if;
  if (select count(*) from ops.asset_field f where f.school_id = v_school and lower(f.category) = lower(v_cat) and f.removed_at is null) >= 12 then
    raise exception 'A category can have at most 12 fields';
  end if;
  insert into ops.asset_field (school_id, category, name, kind, required) values (v_school, v_cat, v_name, p_kind, coalesce(p_required, false)) returning id into v_id;
  return v_id;
end $$;

-- taking a field away hides it; what was already filled in is kept
create or replace function public.ops_asset_field_remove(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(app.asset_category_manager(), false) then raise exception 'Only the office or the head of facilities can change this'; end if;
  update ops.asset_field set removed_at = now() where id = p_id and school_id = public.current_school_id() and removed_at is null;
  if not found then raise exception 'That field is not here'; end if;
end $$;
revoke all on function public.ops_asset_field_add(text, text, text, boolean), public.ops_asset_field_remove(bigint) from public, anon;
grant execute on function public.ops_asset_field_add(text, text, text, boolean), public.ops_asset_field_remove(bigint) to authenticated;

-- checks the values when a form sends them ({field id: value}); values of other or removed fields are kept as they were
create or replace function app.asset_extra_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare f record; v text; out jsonb := '{}';
begin
  if new.extra is null then
    if tg_op = 'UPDATE' then new.extra := old.extra; end if;
    return new;
  end if;
  if tg_op = 'UPDATE' then
    out := coalesce(old.extra, '{}') - coalesce((select array_agg(x.id::text) from ops.asset_field x
             where x.school_id = new.school_id and lower(x.category) = lower(btrim(coalesce(new.category, ''))) and x.removed_at is null), '{}');
  end if;
  for f in select x.id, x.name, x.kind, x.required from ops.asset_field x
            where x.school_id = new.school_id and lower(x.category) = lower(btrim(coalesce(new.category, ''))) and x.removed_at is null order by x.id loop
    v := btrim(coalesce(new.extra ->> f.id::text, ''));
    if v = '' then
      if f.required then raise exception '% is needed', f.name; end if;
      continue;
    end if;
    if f.kind = 'number' and v !~ '^-?[0-9]{1,12}(\.[0-9]{1,4})?$' then raise exception '% must be a number', f.name; end if;
    if f.kind = 'date' then
      if v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception '% must be a date', f.name; end if;
      begin perform v::date; exception when others then raise exception '% must be a date', f.name; end;
    end if;
    if f.kind = 'yesno' and v not in ('yes', 'no') then raise exception '% must be yes or no', f.name; end if;
    if char_length(v) > 200 then raise exception '% can be at most 200 letters', f.name; end if;
    out := out || jsonb_build_object(f.id::text, v);
  end loop;
  new.extra := out;
  return new;
end $$;
revoke all on function app.asset_extra_check() from public, anon;
drop trigger if exists fac_c_extra_check on ops.asset;
create trigger fac_c_extra_check before insert or update of extra on ops.asset for each row execute function app.asset_extra_check();

notify pgrst, 'reload schema';
