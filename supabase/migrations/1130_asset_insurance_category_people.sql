-- 1130 Eternity Operations: asset sub-category and insurance, and people who look after a category (27 December 2026).
-- Insurance ending within 30 days is told to the area heads once, as the warranty already is. A person the office names for
-- a category can see and change assets of that category in any place; nothing is taken from anyone who had access.
alter table ops.asset add column if not exists sub_category text check (char_length(sub_category) <= 60);
alter table ops.asset add column if not exists insurer text check (char_length(insurer) <= 160);
alter table ops.asset add column if not exists policy_no text check (char_length(policy_no) <= 80);
alter table ops.asset add column if not exists insured_to date;
alter table ops.asset add column if not exists insurance_told_for date;

-- the daily reminders keep every line they had; insurance is added before the maintenance one
do $$
declare d text := replace(pg_get_functiondef('public.ops_due_alerts()'::regprocedure), E'\r', '');
  a text := 'for r in update ops.maintenance_request';
  add text := $new$for r in update ops.asset a set insurance_told_for = a.insured_to
            where a.insured_to between v_today and v_today + 30 and a.insurance_told_for is distinct from a.insured_to and a.status not in ('written_off', 'disposed', 'lost')
            returning a.id, a.school_id, a.unit_id, a.code, a.name, a.insured_to, a.insurer loop
    perform public.notify_safe(r.school_id, 'announcement', 'insured:' || r.id || ':' || r.insured_to, null, h.staff_id, null,
      jsonb_build_object('asset', left(coalesce(r.code || ' ', '') || r.name, 120), 'on', to_char(r.insured_to, 'DD Mon YYYY'), 'insurer', coalesce(r.insurer, 'the insurer')),
      'Insurance ends soon: {asset}', 'The insurance with {insurer} for {asset} ends on {on}. Renew it in time.', '/assets')
    from app.ops_area_heads(r.school_id, r.unit_id) h;
  end loop;
  $new$;
begin
  if position('insurance_told_for' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'anchor not found once'; end if;
  execute replace(d, a, add || a);
end $$;

create table if not exists ops.asset_category_staff (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school(id) on delete cascade,
  category   text not null check (char_length(btrim(category)) between 1 and 60),
  staff_id   bigint not null references public.staff(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (school_id, category, staff_id)
);
alter table ops.asset_category_staff enable row level security;
drop policy if exists tenant_isolation on ops.asset_category_staff;
create policy tenant_isolation on ops.asset_category_staff as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
revoke all on ops.asset_category_staff from public, anon, authenticated;
grant all on ops.asset_category_staff to service_role;
drop trigger if exists trg_log_change on ops.asset_category_staff;
create trigger trg_log_change after insert or update or delete on ops.asset_category_staff for each row execute function public.log_change('asset_category_staff');

-- the categories (lower case) the signed-in person looks after
create or replace function app.my_asset_categories() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(lower(btrim(c.category))), '{}') from ops.asset_category_staff c
   where c.school_id = public.current_school_id() and c.staff_id = app.my_staff_id() and coalesce(app.not_device(), false);
$$;
revoke all on function app.my_asset_categories() from public, anon;
grant execute on function app.my_asset_categories() to authenticated;

-- extra permissive rules; the existing ones are not touched
drop policy if exists asset_category_read on ops.asset;
create policy asset_category_read on ops.asset for select to authenticated using (lower(btrim(category)) = any ((select app.my_asset_categories())::text[]));
drop policy if exists asset_category_update on ops.asset;
create policy asset_category_update on ops.asset for update to authenticated
  using (lower(btrim(category)) = any ((select app.my_asset_categories())::text[]))
  with check (lower(btrim(category)) = any ((select app.my_asset_categories())::text[]));
drop policy if exists asset_category_event on ops.asset_event;
create policy asset_category_event on ops.asset_event for insert to authenticated
  with check (exists (select 1 from ops.asset a where a.id = asset_event.asset_id and a.school_id = asset_event.school_id
                       and lower(btrim(a.category)) = any ((select app.my_asset_categories())::text[])));

create or replace function public.ops_my_asset_categories() returns text[]
language sql stable security definer set search_path = '' as $$ select app.my_asset_categories() $$;

create or replace function app.asset_category_manager() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.not_device(), false) and (coalesce(app.ops_admin(), false) or coalesce(app.ops_manages('assets'), false) or coalesce(app.ops_manages('facilities'), false));
$$;
revoke all on function app.asset_category_manager() from public, anon;

-- for the manager: who is named, the categories in use, and the staff who already work with assets (a zone or a store)
create or replace function public.ops_asset_category_people() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not app.asset_category_manager() then return null; end if;
  return jsonb_build_object(
    'people', coalesce((select jsonb_agg(jsonb_build_object('category', c.category, 'staff_id', c.staff_id, 'name', s.full_name) order by c.category, s.full_name)
                          from ops.asset_category_staff c join public.staff s on s.id = c.staff_id and s.left_on is null where c.school_id = v_school), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(x.c order by x.c) from (select distinct btrim(a.category) c from ops.asset a where a.school_id = v_school and btrim(a.category) <> '') x), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name) order by s.full_name) from public.staff s
                        where s.school_id = v_school and s.left_on is null and exists (select 1 from ops.ops_unit_staff us join ops.ops_unit u on u.id = us.unit_id
                          where us.staff_id = s.id and u.kind in ('facility_zone', 'asset_store') and us.starts_on <= current_date and (us.ends_on is null or us.ends_on >= current_date))), '[]'::jsonb));
end $$;

create or replace function public.ops_asset_category_set(p_category text, p_staff bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_cat text := btrim(p_category);
begin
  if not app.asset_category_manager() then raise exception 'Only the office or the head of facilities can change this'; end if;
  if coalesce(char_length(v_cat), 0) not between 1 and 60 then raise exception 'Give the category'; end if;
  if not exists (select 1 from public.staff s where s.id = p_staff and s.school_id = v_school and s.left_on is null) then raise exception 'That person is not on the staff here'; end if;
  if p_on then
    insert into ops.asset_category_staff (school_id, category, staff_id) values (v_school, v_cat, p_staff) on conflict do nothing;
  else
    delete from ops.asset_category_staff where school_id = v_school and lower(category) = lower(v_cat) and staff_id = p_staff;
  end if;
end $$;
revoke all on function public.ops_my_asset_categories(), public.ops_asset_category_people(), public.ops_asset_category_set(text, bigint, boolean) from public, anon;
grant execute on function public.ops_my_asset_categories(), public.ops_asset_category_people(), public.ops_asset_category_set(text, bigint, boolean) to authenticated;

notify pgrst, 'reload schema';
