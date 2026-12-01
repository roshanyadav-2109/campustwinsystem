-- 0420 Eternity Operations, gap filler G (1): stock is drawn only from stores the person may use.
-- Before: the mess (0316 ops_mess_stock_issue) and maintenance parts (0320 work_order_issue_part) took stock from ANY
-- store of the campus, and their item pickers (ops_mess_items, fac_store_items) listed every store's stock.
-- Now:
--   * public.ops_unit_store: a mess or facilities zone is linked to the store(s) it draws from. Links are made only
--     from the store side (the store's head, the stores head, an Ops admin), so a mess or zone head cannot hand
--     themselves a store. Audited (change log + ops_audit); demo logins cannot change them.
--   * app.opsg_may_draw(store, for_unit): the store is active at this campus AND (the person is staff of the store,
--     or the store is linked to the unit the stock is for). The mess and work-order functions check it, and the move
--     records the consuming unit (inventory_move.to_unit_id) so store consumption reports name the mess / zone.
--   * public.opsg_draw_items(p_for, p_wo): the picker, item by item with its store, for one mess / zone / work order.
-- Backfill: where a campus has exactly one active store, every mess and facilities zone is linked to it (behaviour
-- unchanged there). A new mess / zone at a one-store campus is linked to that store, and a campus's first store is
-- linked to its messes and zones (trigger). Campuses with several stores start unlinked: the stores head links them.
-- B's and E's functions are replaced in place (taken from LIVE 1 Dec 2026; B and E are finished) so the old callable
-- names cannot be used to skip the check.
begin;

-- ============================================================ table
create table if not exists public.ops_unit_store (
  id            bigint generated always as identity primary key,
  school_id     bigint not null references public.school(id) on delete cascade,
  unit_id       bigint not null references public.ops_unit(id) on delete cascade,
  store_unit_id bigint not null references public.ops_unit(id) on delete cascade,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  unique (unit_id, store_unit_id)
);
create index if not exists ops_unit_store_store on public.ops_unit_store (school_id, store_unit_id);
create index if not exists ops_unit_store_unit on public.ops_unit_store (school_id, unit_id);

create or replace function app._opsg_store_link_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare u public.ops_unit; s public.ops_unit;
begin
  select * into u from public.ops_unit where id = new.unit_id;
  select * into s from public.ops_unit where id = new.store_unit_id;
  if u.id is null or u.kind not in ('mess', 'facility_zone') then raise exception 'Only a mess or a facilities zone draws from a store'; end if;
  if s.id is null or s.kind <> 'store' then raise exception 'Choose a store'; end if;
  if s.school_id <> u.school_id then raise exception 'The store is not at this campus'; end if;
  new.school_id := u.school_id;
  return new;
end $$;
drop trigger if exists opsg_store_link_check on public.ops_unit_store;
create trigger opsg_store_link_check before insert or update on public.ops_unit_store for each row execute function app._opsg_store_link_check();

alter table public.ops_unit_store enable row level security;
drop policy if exists tenant_isolation on public.ops_unit_store;
create policy tenant_isolation on public.ops_unit_store as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists opsg_read on public.ops_unit_store;
create policy opsg_read on public.ops_unit_store for select to authenticated
  using (unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]) or store_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[])
         or (select app.ops_admin()));
revoke all on public.ops_unit_store from anon, authenticated;
grant select on public.ops_unit_store to authenticated;
grant all on public.ops_unit_store to service_role;
select app.ops_audit_attach('public.ops_unit_store');
drop trigger if exists ops_demo_guard on public.ops_unit_store;
create trigger ops_demo_guard before insert or update or delete on public.ops_unit_store for each row execute function app._ops_demo_guard();

-- ============================================================ the rule
create or replace function app.opsg_may_draw(p_store bigint, p_for bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ops_unit s where s.id = p_store and s.kind = 'store' and s.active and s.school_id = public.current_school_id())
     and (app.ops_in_unit(p_store, 'staff')
          or exists (select 1 from public.ops_unit_store l where l.store_unit_id = p_store and l.unit_id = p_for))
$$;
revoke all on function app.opsg_may_draw(bigint, bigint) from public, anon, authenticated;

-- link / unlink (store side only)
create or replace function public.opsg_store_link(p_store bigint, p_unit bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.ops_unit; u public.ops_unit;
begin
  select * into s from public.ops_unit where id = p_store and school_id = v_school and kind = 'store';
  if s.id is null then raise exception 'Choose a store' using errcode = 'P0001'; end if;
  select * into u from public.ops_unit where id = p_unit and school_id = v_school and kind in ('mess', 'facility_zone');
  if u.id is null then raise exception 'Choose a mess or a facilities zone' using errcode = 'P0001'; end if;
  if not (app.ops_admin() or app.ops_in_unit(p_store, 'head')) then
    raise exception 'Only the store''s head, the stores head or an Operations administrator decides who draws from this store' using errcode = 'P0001';
  end if;
  if p_on then
    insert into public.ops_unit_store (school_id, unit_id, store_unit_id) values (v_school, p_unit, p_store) on conflict (unit_id, store_unit_id) do nothing;
  else
    delete from public.ops_unit_store where unit_id = p_unit and store_unit_id = p_store;
  end if;
  if found then
    perform app.ops_audit_write('inventory', p_store, case when p_on then 'store_link_added' else 'store_link_removed' end, 'ops_unit', p_unit::text,
      u.name || case when p_on then ' draws from ' else ' no longer draws from ' end || s.name, jsonb_build_object('store', p_store, 'unit', p_unit));
  end if;
end $$;

-- ============================================================ pickers
-- Items one mess / zone / work order may draw, with their store. p_wo: a work order (its zone; zone staff or the assignee).
create or replace function public.opsg_draw_items(p_for bigint default null, p_wo bigint default null)
returns table (item_id bigint, name text, unit text, stock numeric, category text, store_id bigint, store_name text)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_for bigint := p_for; w record;
begin
  if p_wo is not null then
    select x.id, x.unit_id, x.assignee_staff_id, x.status into w from public.work_order x where x.id = p_wo and x.school_id = v_school;
    if w.id is null or not (app.ops_in_unit(w.unit_id, 'staff') or (w.assignee_staff_id is not null and w.assignee_staff_id = app.my_staff_id())) then return; end if;
    v_for := w.unit_id;
  elsif not exists (select 1 from public.ops_unit u where u.id = v_for and u.school_id = v_school and u.kind in ('mess', 'facility_zone'))
        or not app.ops_in_unit(v_for, 'staff') then
    return;
  end if;
  return query
    select i.id, i.name, i.unit, i.stock, i.category, s.id, s.name
      from public.inventory_item i join public.ops_unit s on s.id = i.store_unit_id
     where i.school_id = v_school and coalesce(i.active, true) and s.active
       and (s.id = any(app.my_ops_unit_ids('staff')) or s.id in (select l.store_unit_id from public.ops_unit_store l where l.unit_id = v_for))
     order by s.name, i.category nulls last, i.name limit 2000;
end $$;

-- Stores linked to a unit (for the screens).
create or replace function public.opsg_unit_stores(p_unit bigint)
returns table (store_id bigint, store_name text, linked boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name, exists (select 1 from public.ops_unit_store l where l.unit_id = p_unit and l.store_unit_id = s.id)
    from public.ops_unit s
   where s.school_id = public.current_school_id() and s.kind = 'store' and s.active
     and (app.ops_in_unit(p_unit, 'viewer') or app.ops_in_unit(s.id, 'viewer') or app.ops_admin())
   order by s.name
$$;

-- ============================================================ B's and E's functions, now store-checked (LIVE definitions + the check)
-- the old pickers: only stores linked to a mess / zone I work in, or stores I work in
create or replace function public.ops_mess_items()
 returns table (item_id bigint, name text, unit text, stock numeric, category text)
 language sql stable security definer set search_path to ''
as $function$
  select i.id, i.name, i.unit, i.stock, i.category from public.inventory_item i
   where i.school_id = public.current_school_id() and coalesce(i.active, true)
     and (i.store_unit_id = any(app.my_ops_unit_ids('staff'))
          or i.store_unit_id in (select l.store_unit_id from public.ops_unit_store l join public.ops_unit u on u.id = l.unit_id
                                  where u.kind = 'mess' and u.id = any(app.my_ops_unit_ids('staff'))))
     and exists (select 1 from public.ops_unit u where u.school_id = i.school_id and u.kind = 'mess' and u.id = any(app.my_ops_unit_ids('staff')))
   order by i.category nulls last, i.name limit 2000;
$function$;

create or replace function public.fac_store_items()
 returns table (id bigint, name text, unit text, stock numeric, category text)
 language sql stable security definer set search_path to ''
as $function$
  select i.id, i.name, i.unit, i.stock, i.category from public.inventory_item i
   where i.school_id = public.current_school_id() and coalesce(i.active, true)
     and (i.store_unit_id = any(app.my_ops_unit_ids('staff'))
          or i.store_unit_id in (select l.store_unit_id from public.ops_unit_store l
                                  where l.unit_id in (select u.id from public.ops_unit u where u.kind = 'facility_zone' and u.id = any(app.my_ops_unit_ids('staff')))
                                     or l.unit_id in (select w.unit_id from public.work_order w where w.school_id = i.school_id and w.assignee_staff_id = app.my_staff_id()
                                                       and w.status in ('open', 'assigned', 'in_progress', 'on_hold'))))
     and (exists (select 1 from public.ops_unit u where u.id = any(app.my_ops_unit_ids('staff')) and u.kind = 'facility_zone')
          or exists (select 1 from public.work_order w where w.school_id = i.school_id and w.assignee_staff_id = app.my_staff_id()
                      and w.status in ('open', 'assigned', 'in_progress', 'on_hold')))
   order by i.name limit 2000;
$function$;

create or replace function public.ops_mess_stock_issue(p_mess bigint, p_item bigint, p_qty numeric, p_note text default null::text)
 returns bigint
 language plpgsql security definer set search_path to ''
as $function$
declare v_move bigint; v_id bigint; v_store bigint;
begin
  if not app.opsb_is_mess(p_mess) or not app.ops_in_unit(p_mess, 'staff') then raise exception 'Only the mess staff can take stock for the mess'; end if;
  if p_qty is null or p_qty <= 0 or p_qty > 100000 then raise exception 'Give how many'; end if;
  select store_unit_id into v_store from public.inventory_item where id = p_item and school_id = public.current_school_id();
  if not found then raise exception 'Unknown item'; end if;
  if not app.opsg_may_draw(v_store, p_mess) then raise exception 'This item is in a store the mess does not draw from. Ask the stores head to link the store to the mess.'; end if;
  insert into public.inventory_move (school_id, item_id, kind, qty, person, note, by_staff, to_unit_id)
  values (public.current_school_id(), p_item, 'issued', round(p_qty, 2), left('Mess: ' || app.opsb_mess_name(p_mess), 80), left(nullif(trim(p_note), ''), 200), app.my_staff_id(), p_mess)
  returning id into v_move;
  insert into public.mess_stock_issue (school_id, mess_id, item_id, qty, note, move_id, by_staff)
  values (public.current_school_id(), p_mess, p_item, round(p_qty, 2), left(nullif(trim(p_note), ''), 200), v_move, app.my_staff_id()) returning id into v_id;
  return v_id;
end $function$;

create or replace function public.work_order_issue_part(p_wo bigint, p_item bigint, p_qty numeric, p_note text default null::text)
 returns bigint
 language plpgsql security definer set search_path to ''
as $function$
declare w record; v_item record; v_move bigint; v_part bigint;
begin
  select * into w from public.work_order where id = p_wo and school_id = public.current_school_id() for update;
  if not found then raise exception 'Work order not found'; end if;
  if not (app.ops_in_unit(w.unit_id, 'staff') or (w.assignee_staff_id is not null and w.assignee_staff_id = app.my_staff_id())) then raise exception 'This work order is not yours'; end if;
  if w.status in ('done', 'cancelled') then raise exception 'This work order is finished'; end if;
  if p_qty is null or p_qty <= 0 or p_qty > 100000 then raise exception 'Enter a quantity'; end if;
  select * into v_item from public.inventory_item where id = p_item and school_id = w.school_id;
  if not found then raise exception 'That item is not in the store here'; end if;
  if not app.opsg_may_draw(v_item.store_unit_id, w.unit_id) then raise exception 'This item is in a store this zone does not draw from. Ask the stores head to link the store to the zone.'; end if;
  insert into public.inventory_move (school_id, item_id, kind, qty, person, note, by_staff, to_unit_id)
  values (w.school_id, v_item.id, 'issued', p_qty, (select full_name from public.staff where id = w.assignee_staff_id),
          left('Work order #' || w.id || coalesce(': ' || nullif(btrim(coalesce(p_note, '')), ''), ''), 300), app.my_staff_id(), w.unit_id)
  returning id into v_move;
  insert into public.work_order_part (school_id, work_order_id, item_id, qty, move_id, issued_by)
  values (w.school_id, w.id, v_item.id, p_qty, v_move, app.my_staff_id()) returning id into v_part;
  perform app.ops_audit_write('facilities', w.unit_id, 'parts_issued', 'work_order', w.id::text, v_item.name, jsonb_build_object('item', v_item.id, 'qty', p_qty, 'move', v_move, 'store', v_item.store_unit_id));
  perform app._fac_log(w.school_id, w.request_id, w.id, 'Parts issued: ' || p_qty || ' ' || v_item.unit || ' ' || v_item.name, p_note);
  return v_part;
end $function$;

-- ============================================================ one-store campuses: linked automatically
create or replace function app._opsg_autolink() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_store bigint; n int;
begin
  if not new.active then return null; end if;
  select count(*), min(s.id) into n, v_store from public.ops_unit s where s.school_id = new.school_id and s.kind = 'store' and s.active;
  if n <> 1 then return null; end if;
  if new.kind in ('mess', 'facility_zone') then
    insert into public.ops_unit_store (school_id, unit_id, store_unit_id) values (new.school_id, new.id, v_store) on conflict do nothing;
  elsif new.kind = 'store' then
    insert into public.ops_unit_store (school_id, unit_id, store_unit_id)
    select new.school_id, u.id, new.id from public.ops_unit u where u.school_id = new.school_id and u.kind in ('mess', 'facility_zone') and u.active
    on conflict do nothing;
  end if;
  return null;
end $$;
revoke all on function app._opsg_autolink() from public, anon, authenticated;
drop trigger if exists opsg_autolink on public.ops_unit;
create trigger opsg_autolink after insert on public.ops_unit for each row when (new.kind in ('mess', 'facility_zone', 'store')) execute function app._opsg_autolink();

select set_config('audit.quiet', 'on', true);
insert into public.ops_unit_store (school_id, unit_id, store_unit_id)
select u.school_id, u.id, s.id
  from public.ops_unit u
  join (select school_id, min(id) id from public.ops_unit where kind = 'store' and active group by school_id having count(*) = 1) s on s.school_id = u.school_id
 where u.kind in ('mess', 'facility_zone') and u.active
on conflict do nothing;
select set_config('audit.quiet', 'off', true);

-- ============================================================ grants
revoke all on function public.opsg_store_link(bigint, bigint, boolean), public.opsg_draw_items(bigint, bigint), public.opsg_unit_stores(bigint) from public, anon;
grant execute on function public.opsg_store_link(bigint, bigint, boolean), public.opsg_draw_items(bigint, bigint), public.opsg_unit_stores(bigint) to authenticated, service_role;
revoke all on function app._opsg_store_link_check() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
