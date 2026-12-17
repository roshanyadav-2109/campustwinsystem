-- Eternity Admissions (1048): the settings the package F screens need. Which messages applicants get by themselves (adm.set_auto_messages),
-- and admissions heads may switch the Admissions links (Settings, Linked products) like the heads of the other products (core.link_can_manage
-- learns 'admissions'; text patch, anchor found exactly once). Also the linked-products list for the Admissions settings page.
-- Needs 1047. Idempotent. Self-test: scripts/test-1048.sql.
begin;

create or replace function adm.set_auto_messages(p_org uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb := '{}'::jsonb;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes these settings'; end if;
  foreach k in array array['received', 'offer', 'waitlist', 'accepted', 'admitted', 'reminder'] loop
    v := v || jsonb_build_object(k, coalesce((p ->> k)::boolean, false));
  end loop;
  update adm.settings set auto_messages = v where org_id = p_org;
end $$;

-- The Admissions links of this account with their state (head): key, name, description, the other product, on (switched on or never
-- switched off), whether the account has the other product.
create or replace function adm.my_links(p_org uuid) returns table (key text, name text, description text, other text, other_name text, is_on boolean, has_other boolean)
language sql stable security definer set search_path = '' as $$
  select d.key, d.name, d.description, case when d.product_a = 'admissions' then d.product_b else d.product_a end,
         (select p.name from core.product p where p.code = case when d.product_a = 'admissions' then d.product_b else d.product_a end),
         adm._link_ok(p_org, d.key),
         core.account_subscribed(core.account_of_org(p_org), case when d.product_a = 'admissions' then d.product_b else d.product_a end)
    from core.link_def d where 'admissions' in (d.product_a, d.product_b) and adm.has_role(p_org, 'head')
   order by d.sort
$$;

do $p$
declare d text := replace(pg_get_functiondef('core.link_can_manage(text,uuid)'::regprocedure), E'\r', '');
        f text := E'    else false end;';
        r text := E'    when ''admissions'' then coalesce(adm.has_role(p_org, ''head''), false)\n    else false end;';
        n int;
begin
  if position('''admissions''' in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, f, ''))) / length(f);
  if n <> 1 then raise exception 'patch anchor for core.link_can_manage found % times', n; end if;
  execute replace(d, f, r);
end $p$;

revoke execute on function adm.set_auto_messages(uuid, jsonb), adm.my_links(uuid) from public, anon;
grant execute on function adm.set_auto_messages(uuid, jsonb), adm.my_links(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
