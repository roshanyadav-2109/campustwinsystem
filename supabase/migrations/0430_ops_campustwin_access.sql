-- 0430 Operations package F (CampusTwin side): which Operations areas the signed-in person works in here.
-- CampusTwin uses it to send staff from its old hostel / transport / library / front desk / gate / inventory screens to
-- Eternity Operations (ops.campustwin.org), to trim those menu entries and to show one "Operations" link instead.
-- Students, parents and teachers without an Operations role get null: their CampusTwin pages are unchanged.
-- Read only; nothing here changes who may read or write any row (the Ops row rules from 0314-0320 still decide).
begin;

-- null = no Operations role here; else {areas: [...], admin: bool}. Areas = areas the person heads (read) + areas of the
-- units they are on + transport for bus crew; only areas whose module is on for this campus (app.ops_modules).
create or replace function public.ops_my_access() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_roles text[]; v_areas text[]; v_mods jsonb;
begin
  if v_school is null or app.my_staff_id() is null then return null; end if;
  v_roles := app.ops_roles();
  if cardinality(v_roles) = 0 then return null; end if;
  v_mods := app.ops_modules(v_school);
  select coalesce(array_agg(distinct a order by a), '{}') into v_areas
    from (select unnest(app.ops_head_areas(false)) a
          union select app.ops_area(u.kind) from public.ops_unit u where u.id = any(app.my_ops_unit_ids('viewer'))
          union select 'transport' where 'crew' = any(v_roles)) x
   where a is not null and coalesce((v_mods ->> a)::boolean, false);
  return jsonb_build_object('areas', to_jsonb(v_areas), 'admin', app.ops_admin());
end $$;

revoke all on function public.ops_my_access() from public, anon;
grant execute on function public.ops_my_access() to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
