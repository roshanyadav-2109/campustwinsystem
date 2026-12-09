-- Self-test for 0829 (Finance permissions worked out once per query). For every sign-in tied to an organisation (membership,
-- finance grant, finance team, platform owner) and 15 without, signed in with the second step done (the first 5 also with it
-- pending);
-- for the system (no one signed in, with and without fin.system); and with the cashier-posting switch on and off for can_write:
-- every check fin._orgs offers lists exactly the organisations where its helper is true, for all organisations. That is what
-- makes each rewritten rule give the same answer as the old one, row by row. Rolled back.
begin;
do $$
declare u record; k text; v uuid[]; want_list uuid[]; bad int := 0; n int := 0; first_bad text; n_org int; k_users int := 0;
  keys text[] := array['_bank_manage', '_bank_secret_admin', '_bank_view', '_fee_all', '_fee_approve', '_fee_read', '_fee_setup', '_link_view', '_tax_read', 'can_write', 'has_role:accountant', 'has_role:approver', 'has_role:auditor', 'has_role:cashier', 'has_role:finance_head', 'has_role:owner', 'has_role:viewer', 'role', 'role=admin'];
  claims jsonb; variant int; cp int;
begin
  select count(*) into n_org from core.organisation;
  -- One sign-in for every kind of tie (each organisation x membership role x status, each login in several organisations),
  -- every finance grant and finance team member, the platform-owner list, 15 others (they must get nothing), and the system.
  -- (With 1000+ members (live too, 10 Dec) checking each
  -- one against every organisation ran past the statement limit; one per kind of tie keeps every shape of answer covered.)
  for u in (select x.id from auth.users x where x.id in (select distinct on (m.org_id, m.role, m.status) m.user_id from core.membership m order by m.org_id, m.role, m.status, m.user_id)
              or x.id in (select m.user_id from core.membership m group by m.user_id having count(*) > 1 order by count(*) desc, m.user_id limit 20)
              or exists (select 1 from fin.role_grant g where g.user_id = x.id) or exists (select 1 from fin.team t where t.user_id = x.id)
              or exists (select 1 from public.platform_owner po where lower(po.email) = lower(x.email)))
           union all (select x.id from auth.users x where not exists (select 1 from core.membership m where m.user_id = x.id) order by x.id limit 15)
           union all select null::uuid loop
    if u.id is not null then k_users := k_users + 1; end if;
    for variant in 1 .. 2 loop
      continue when variant = 2 and u.id is not null and k_users > 5;
      for cp in 0 .. 1 loop  -- the cashier-posting switch matters to can_write only; the other checks run once
        continue when cp = 1 and not ('can_write' = any(keys));
        if u.id is null then
          perform set_config('request.jwt.claims', '', true);
          perform set_config('fin.system', case variant when 1 then '1' else '' end, true);
        else
          claims := jsonb_build_object('sub', u.id, 'role', 'authenticated', 'session_id', gen_random_uuid(),
            'aal', case variant when 1 then 'aal2' else 'aal1' end,
            'amr', jsonb_build_array(jsonb_build_object('method', 'password')));
          perform set_config('request.jwt.claims', claims::text, true);
          perform set_config('fin.system', '', true);
        end if;
        perform set_config('fin.cashier_post', case cp when 1 then '1' else '' end, true);
        foreach k in array keys loop
          continue when cp = 1 and k <> 'can_write';
          v := fin._orgs(k);
          if k = 'role' then want_list := array(select o.id from core.organisation o where fin.role(o.id) is not null order by o.id);
          elsif k = 'role=admin' then want_list := array(select o.id from core.organisation o where fin.role(o.id) = 'admin' order by o.id);
          elsif k like 'has_role:%' then want_list := array(select o.id from core.organisation o where coalesce(fin.has_role(o.id, substr(k, 10)), false) order by o.id);
          else execute format('select array(select o.id from core.organisation o where coalesce(fin.%I(o.id), false) order by o.id)', k) into want_list;
          end if;
          n := n + n_org;
          if want_list is distinct from v then
            bad := bad + 1;
            first_bad := coalesce(first_bad, format('user %s variant %s cashier_post %s check %s: helper says %s, list says %s', u.id, variant, cp, k, want_list, v));
          end if;
        end loop;
      end loop;
    end loop;
  end loop;
  if bad > 0 then raise exception 'FAIL % of % checks differ; first: %', bad, n, first_bad; end if;
  -- No Finance rule calls one of these helpers row by row any more (a new rule must use fin._orgs too).
  select string_agg(c.relname || '.' || pol.polname, ', ') into first_bad
  from pg_policy pol join pg_class c on c.oid = pol.polrelid
  where c.relnamespace = 'fin'::regnamespace
    and concat(pg_get_expr(pol.polqual, pol.polrelid), ' ', pg_get_expr(pol.polwithcheck, pol.polrelid))
        ~ 'fin\.(role|has_role|can_write|_fee_setup|_fee_read|_tax_read|_bank_view|_bank_manage|_fee_all|_fee_approve|_link_view|_bank_secret_admin|_fee_collect)\(';
  if first_bad is not null then raise exception 'FAIL Finance rules still checking row by row: %', first_bad; end if;
  raise notice 'test-0829 OK: % checks (sign-ins x variants x checks x organisations), helper and list agree in all', n;
end $$;
rollback;
