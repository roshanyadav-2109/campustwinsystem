-- 0655 (conditions check, Operations): purchase approval limits by amount.
-- Store head up to Rs 50,000; the stores head (or the office) up to Rs 2,00,000; above that the principal or management.
-- Limits per campus in ops.purchase_rule (the ops head or office sets them with ops_purchase_rule_set). Audited with the level.

create table if not exists ops.purchase_rule (
  school_id bigint primary key references public.school(id) on delete cascade,
  store_head_max numeric(14,2) not null default 50000 check (store_head_max >= 0),
  stores_head_max numeric(14,2) not null default 200000 check (stores_head_max >= 0),
  updated_by uuid, updated_at timestamptz not null default now(),
  check (stores_head_max >= store_head_max)
);
alter table ops.purchase_rule enable row level security;
drop policy if exists tenant_isolation on ops.purchase_rule;
create policy tenant_isolation on ops.purchase_rule as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists pr_read on ops.purchase_rule;
create policy pr_read on ops.purchase_rule for select to authenticated using (true);
grant select on ops.purchase_rule to authenticated;
drop trigger if exists trg_log_change on ops.purchase_rule;
create trigger trg_log_change after insert or delete or update on ops.purchase_rule for each row execute function public.log_change('purchase_rule');

create or replace function public.ops_purchase_rule_set(p_store_max numeric, p_stores_max numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (coalesce(app.ops_admin(), false) or coalesce(app.is_management(), false)) then raise exception 'Only the ops head, the office or management sets purchase limits'; end if;
  if p_store_max is null or p_stores_max is null or p_store_max < 0 or p_stores_max < p_store_max then raise exception 'The stores head''s limit must be at least the store head''s'; end if;
  insert into ops.purchase_rule (school_id, store_head_max, stores_head_max, updated_by, updated_at)
  values (public.current_school_id(), p_store_max, p_stores_max, auth.uid(), now())
  on conflict (school_id) do update set store_head_max = excluded.store_head_max, stores_head_max = excluded.stores_head_max, updated_by = excluded.updated_by, updated_at = now();
end $$;
revoke all on function public.ops_purchase_rule_set(numeric, numeric) from public, anon;
grant execute on function public.ops_purchase_rule_set(numeric, numeric) to authenticated;

CREATE OR REPLACE FUNCTION public.ops_inv_pr_decide(p_id bigint, p_action text, p_note text DEFAULT NULL::text, p_vendor text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record; v_head boolean; v_top boolean; v_lim record; v_cost numeric;
begin
  select * into r from ops.inventory_purchase_request where id = p_id and school_id = public.current_school_id() for update;
  if r.id is null then raise exception 'Unknown request'; end if;
  -- 0655: the principal and management decide purchases above the stores head's limit, so they may act here too
  v_top := coalesce(app.is_principal_here(), false) or coalesce(app.is_management(), false);
  if not (app.ops_in_unit(r.store_unit_id, 'staff') or (v_top and p_action in ('approved', 'rejected'))) then raise exception 'You do not work at this store'; end if;
  v_head := app.ops_in_unit(r.store_unit_id, 'head') or v_top;
  if p_action in ('approved', 'rejected') then
    if not v_head then raise exception 'Only the store head or the stores head decides purchase requests'; end if;
    if r.status <> 'requested' then raise exception 'This request is already %', r.status; end if;
    if r.requested_by = app.my_staff_id() then raise exception 'Someone else must approve your own request'; end if;
    -- 0655: approval limits by amount: the store head up to store_head_max, the stores head (or the office) up to
    -- stores_head_max, above that the principal or management. A request with no cost needs at least the stores head.
    if p_action = 'approved' then
      select coalesce(pr.store_head_max, 50000) store_max, coalesce(pr.stores_head_max, 200000) stores_max into v_lim
        from (select 1) x left join ops.purchase_rule pr on pr.school_id = r.school_id;
      v_cost := r.est_cost;
      if v_cost is null or v_cost > v_lim.store_max then
        if not (v_top or app.ops_manages('inventory') or coalesce(app.ops_admin(), false)) then
          raise exception '%', case when v_cost is null then 'No estimated cost: the stores head (or the office) approves this'
                                    else 'Above Rs ' || v_lim.store_max || ': the stores head (or the office) approves this' end;
        end if;
      end if;
      if v_cost > v_lim.stores_max and not v_top then
        raise exception 'Above Rs %: the principal or management approves this', v_lim.stores_max;
      end if;
    end if;
  elsif p_action = 'ordered' then
    if r.status <> 'approved' then raise exception 'Only an approved request can be ordered'; end if;
  elsif p_action = 'cancelled' then
    if r.status not in ('requested', 'approved', 'ordered') then raise exception 'This request is closed'; end if;
    if not (v_head or r.requested_by = app.my_staff_id()) then raise exception 'Only the requester or the store head can cancel'; end if;
  else raise exception 'Unknown action'; end if;
  perform set_config('opsd.pr_ok', 'on', true);
  update ops.inventory_purchase_request
     set status = p_action,
         decided_by = case when p_action in ('approved', 'rejected') then app.my_staff_id() else decided_by end,
         decided_at = case when p_action in ('approved', 'rejected') then now() else decided_at end,
         decision_note = coalesce(left(nullif(trim(coalesce(p_note, '')), ''), 200), decision_note),
         vendor = coalesce(left(nullif(trim(coalesce(p_vendor, '')), ''), 120), vendor)
   where id = r.id;
  perform set_config('opsd.pr_ok', 'off', true);
  if p_action in ('approved', 'rejected') then
    perform app.ops_audit_write('inventory', r.store_unit_id, 'purchase_' || p_action, 'inventory_purchase_request', r.id::text, r.item_name,
      jsonb_build_object('qty', r.qty, 'est_cost', r.est_cost, 'level', case when v_top then 'principal_or_management' when app.ops_in_unit(r.store_unit_id, 'head') then 'store_head' else 'stores_head' end));
  end if;
end $function$;

notify pgrst, 'reload schema';
