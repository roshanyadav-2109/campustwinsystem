-- 0892 Campus-limited roles (owner, 9 Dec), part 2: Finance. The limit itself is 0891 (fin.campus_limit).
--
-- A person limited to some campuses of a Finance organisation that keeps several campuses' fees:
--   * row rules: payers of their campuses only (payers typed in Finance, with no campus, are hidden from them), fee demands and
--     receipts of those payers, fee structures of their campuses or with no campus;
--   * a receipt they make (also through the collection functions) must be for a payer of their campuses;
--   * the campus screens (fee_campus_catalog, fee_campus_classes, fee_campus_collection) show their campuses only;
--   * payer lists (fee_defaulters, fee_due_list, fee_concessions) list their campuses' payers; a payer statement opens only for
--     those payers; the whole-organisation totals (fee_ageing, fee_by_head, fee_collection, fee_day_summary) are refused with
--     a plain message, except a cashier's own collection.
-- Unlimited people (everyone today): one extra array check per row, nothing else changes.
begin;

create or replace function fin._payer_campus_ok(p_org uuid, p_payer bigint, p_keys text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from fin.payer p where p.id = p_payer and p.org_id = p_org and p.campus_school_id is not null
                   and (p_org::text || ':' || p.campus_school_id) = any (p_keys))
$$;
revoke all on function fin._payer_campus_ok(uuid, bigint, text[]) from public, anon;
grant execute on function fin._payer_campus_ok(uuid, bigint, text[]) to authenticated, service_role;

drop policy if exists campus_limit on fin.payer;
create policy campus_limit on fin.payer as restrictive for all to authenticated
  using (org_id <> all ((select fin._campus_limited())::uuid[]) or (org_id::text || ':' || campus_school_id) = any ((select fin._campus_keys())::text[]));
drop policy if exists campus_limit on fin.fee_structure;
create policy campus_limit on fin.fee_structure as restrictive for all to authenticated
  using (org_id <> all ((select fin._campus_limited())::uuid[]) or campus_school_id is null
         or (org_id::text || ':' || campus_school_id) = any ((select fin._campus_keys())::text[]));
drop policy if exists campus_limit on fin.fee_demand;
create policy campus_limit on fin.fee_demand as restrictive for all to authenticated
  using (org_id <> all ((select fin._campus_limited())::uuid[]) or fin._payer_campus_ok(org_id, payer_id, (select fin._campus_keys())));
drop policy if exists campus_limit on fin.fee_receipt;
create policy campus_limit on fin.fee_receipt as restrictive for all to authenticated
  using (org_id <> all ((select fin._campus_limited())::uuid[]) or fin._payer_campus_ok(org_id, payer_id, (select fin._campus_keys())));

-- receipts made through the collection functions (they bypass the row rules)
create or replace function fin._receipt_campus_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_lim bigint[];
begin
  if auth.uid() is null then return new; end if;
  if not exists (select 1 from fin.role_grant g where g.org_id = new.org_id and g.user_id = auth.uid() and cardinality(g.campuses) > 0) then return new; end if;
  v_lim := fin.campus_limit(new.org_id);
  if v_lim is not null and not exists (select 1 from fin.payer p where p.id = new.payer_id and p.org_id = new.org_id and p.campus_school_id = any (v_lim)) then
    raise exception 'That payer is not on your campuses';
  end if;
  return new;
end $$;
revoke all on function fin._receipt_campus_guard() from public, anon, authenticated;
drop trigger if exists campus_guard on fin.fee_receipt;
create trigger campus_guard before insert on fin.fee_receipt for each row execute function fin._receipt_campus_guard();

-- ---------------------------------------------------------------- campus screens (rebased on the live 0862 bodies)
create or replace function fin.fee_campus_catalog(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not fin._fee_read(p_org) then null else coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', sc.id, 'name', sc.name, 'higher_ed', public.is_higher_ed(sc.id),
      'years', coalesce((select jsonb_agg(jsonb_build_object('id', y.id, 'name', y.name, 'fy', fin.fee_year_label(y.name, y.start_date),
                   'start', y.start_date, 'end', y.end_date, 'current', y.is_current,
                   'semesters', coalesce((select jsonb_agg(jsonb_build_object('kind', se.kind, 'starts_on', se.starts_on, 'ends_on', se.ends_on) order by se.starts_on)
                                            from public.semester se where se.academic_year_id = y.id), '[]'::jsonb)) order by y.start_date desc)
                   from public.academic_year y where y.school_id = sc.id), '[]'::jsonb),
      'classes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'level', c.level, 'programme', pr.name, 'year_no', c.year_no)
                                            order by c.level, c.name)
                   from public.class c left join public.programme pr on pr.id = c.programme_id
                  where c.school_id = sc.id and not coalesce(c.exit_class, false)), '[]'::jsonb),
      'sections', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'class_id', s.class_id, 'name', s.name) order by s.name)
                   from public.section s where s.school_id = sc.id), '[]'::jsonb)) order by sc.name)
      from public.school sc cross join (select fin.campus_limit(p_org) a) lim
     where sc.id = any (fin._link_my_schools(p_org)) and (lim.a is null or sc.id = any (lim.a))), '[]'::jsonb) end
$$;

create or replace function fin.fee_campus_classes(p_org uuid, p_school bigint, p_year bigint, p_by text default 'class', p_as_of date default null)
returns table (class_id bigint, class_name text, section_id bigint, section_name text, payers bigint, demanded numeric, concession numeric,
               waived numeric, collected numeric, outstanding numeric, overdue numeric, defaulters bigint)
language sql stable security definer set search_path = '' as $$
  with y as (select a.start_date sd, a.end_date ed from public.academic_year a where a.id = p_year and a.school_id = p_school),
  x as (select coalesce(p_as_of, fin.today()) d),
  pe as (select e.payer_id, e.campus_class_id, e.class_name, e.campus_section_id, e.section_name
           from fin.payer_enrolment e join fin.payer p on p.id = e.payer_id and p.org_id = p_org
          where e.org_id = p_org and e.academic_year_id = p_year and p.campus_school_id = p_school),
  dl as (select l.payer_id, l.gross, l.concession, l.waived, l.paid, l.balance, l.due_date
           from y, fin.fee_demand_line l
           join fin.fee_demand d on d.id = l.demand_id and d.status <> 'cancelled'
           left join fin.fee_structure s on s.id = d.structure_id
           left join fin.fee_demand pd on pd.id = d.parent_id
           left join fin.fee_structure ps on ps.id = pd.structure_id
          where l.org_id = p_org and l.payer_id in (select payer_id from pe)
            and coalesce(s.academic_year_id, ps.academic_year_id, case when d.due_date between y.sd and y.ed then p_year end) = p_year),
  pp as (select pe.payer_id, pe.campus_class_id, pe.class_name, pe.campus_section_id, pe.section_name,
                coalesce(sum(dl.gross), 0) g, coalesce(sum(dl.concession), 0) c, coalesce(sum(dl.waived), 0) w, coalesce(sum(dl.paid), 0) pd,
                coalesce(sum(dl.balance), 0) b, coalesce(sum(dl.balance) filter (where dl.due_date < x.d), 0) od
           from x cross join pe left join dl on dl.payer_id = pe.payer_id
          group by pe.payer_id, pe.campus_class_id, pe.class_name, pe.campus_section_id, pe.section_name)
  select pp.campus_class_id, min(pp.class_name), case when p_by = 'section' then pp.campus_section_id end,
         case when p_by = 'section' then min(pp.section_name) end,
         count(*), sum(pp.g), sum(pp.c), sum(pp.w), sum(pp.pd), sum(pp.b), sum(pp.od), count(*) filter (where pp.od > 0)
    from pp left join public.class cl on cl.id = pp.campus_class_id
   where fin._fee_all(p_org) and (select coalesce(p_school = any (fin.campus_limit(p_org)), fin.campus_limit(p_org) is null))
   group by pp.campus_class_id, case when p_by = 'section' then pp.campus_section_id end
   order by min(cl.level), 2, 4
$$;

create or replace function fin.fee_campus_collection(p_org uuid, p_from date, p_to date, p_school bigint default null, p_by text default 'class')
returns table (campus text, class_name text, section_name text, receipts bigint, amount numeric)
language sql stable security definer set search_path = '' as $$
  select coalesce(sc.name, '(not from a campus)'),
         case when p_by in ('class', 'section') then coalesce(p.class_key, '(none)') end,
         case when p_by = 'section' then p.section end,
         count(*), sum(r.amount)
    from fin.fee_receipt r join fin.payer p on p.id = r.payer_id left join public.school sc on sc.id = p.campus_school_id
    cross join (select fin.campus_limit(p_org) a) lim
   where fin._fee_all(p_org) and r.org_id = p_org and r.status = 'posted' and r.receipt_date between p_from and p_to
     and (p_school is null or p.campus_school_id = p_school)
     and (lim.a is null or p.campus_school_id = any (lim.a))
   group by 1, 2, 3 order by 1, 2, 3
$$;

-- ---------------------------------------------------------------- payer lists, one payer, and whole-organisation totals
do $w$
declare r record; v_oid oid; v_args text; v_res text; v_vol text; v_all text; v_body text;
begin
  for r in select * from (values
    ('fee_defaulters', 'uuid, date, integer, text, integer, integer', 'p_org, p_as_of, p_min_days, p_class, p_limit, p_offset', 'list'),
    ('fee_due_list', 'uuid, date, integer, text, integer, integer', 'p_org, p_as_of, p_ahead, p_class, p_limit, p_offset', 'list'),
    ('fee_concessions', 'uuid, date, date', 'p_org, p_from, p_to', 'list'),
    ('fee_payer_statement', 'uuid, bigint', 'p_org, p_payer', 'one'),
    ('fee_ageing', 'uuid, date', 'p_org, p_as_of', 'total'),
    ('fee_by_head', 'uuid, date, date', 'p_org, p_from, p_to', 'total'),
    ('fee_collection', 'uuid, date, date, text, uuid', 'p_org, p_from, p_to, p_by, p_cashier', 'cashier'),
    ('fee_day_summary', 'uuid, date, uuid', 'p_org, p_day, p_cashier', 'cashier')) t(fn, sig, call, kind)
  loop
    v_all := '_' || r.fn || '_all';
    if to_regprocedure('fin.' || v_all || '(' || r.sig || ')') is null then
      execute format('alter function fin.%I(%s) rename to %I', r.fn, r.sig, v_all);
    end if;
    v_oid := to_regprocedure('fin.' || v_all || '(' || r.sig || ')');
    select pg_get_function_arguments(p.oid), pg_get_function_result(p.oid),
           case p.provolatile when 'v' then 'volatile' else 'stable' end
      into v_args, v_res, v_vol from pg_proc p where p.oid = v_oid;
    v_body := case r.kind
      when 'list' then format($b$
  return query select x.* from fin.%I(%s) x
   where x.payer_id in (select p.id from fin.payer p where p.org_id = p_org and p.campus_school_id = any (v_lim));$b$, v_all, r.call)
      when 'one' then format($b$
  if not exists (select 1 from fin.payer p where p.id = p_payer and p.org_id = p_org and p.campus_school_id = any (v_lim)) then
    raise exception 'That payer is not on your campuses';
  end if;
  return query select * from fin.%I(%s);$b$, v_all, r.call)
      when 'total' then $b$
  raise exception 'This report covers every campus. Ask a Finance Head for it.';$b$
      else format($b$
  if p_cashier is distinct from auth.uid() then raise exception 'This report covers every campus. Ask a Finance Head for it.'; end if;
  return query select * from fin.%I(%s);$b$, v_all, r.call) end;
    execute format($f$create or replace function fin.%I(%s) returns %s language plpgsql %s security definer set search_path = '' as $c$
declare v_lim bigint[] := fin.campus_limit(p_org);
begin
  if v_lim is null then return query select * from fin.%I(%s); return; end if;%s
end $c$$f$, r.fn, v_args, v_res, v_vol, v_all, r.call, v_body);
    execute format('revoke all on function fin.%I(%s) from public, anon, authenticated', v_all, r.sig);
    execute format('grant execute on function fin.%I(%s) to service_role', v_all, r.sig);
    execute format('revoke all on function fin.%I(%s) from public, anon', r.fn, r.sig);
    execute format('grant execute on function fin.%I(%s) to authenticated, service_role', r.fn, r.sig);
  end loop;
end $w$;

commit;
