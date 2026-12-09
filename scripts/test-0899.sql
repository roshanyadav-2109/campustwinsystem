-- Guard for the campus filter (0891, 0892, 0893, 0900). Read-only; raises on failure.
--
-- To put the campus filter in front of the HR and Finance list functions, 0891/0892 RENAMED each original to <schema>._<fn>_all
-- (server only) and made the public name a wrapper that calls <schema>.campus_limit(...) first. If someone later runs
-- `create or replace function <schema>.<fn>` with an old body (no filter), the campus filter silently disappears; if someone
-- grants the inner function to the apps, it can be called around the filter. This test catches both, and also checks the
-- functions that carry the filter inline, the row rules and the guard triggers.
--
-- The lists below are explicit on purpose: wrapping or filtering a new function means adding it here.
do $t$
declare r record; v_src text; v_oid oid; v_bad text[] := '{}';
begin
  -- 1. wrappers: public name -> must call the campus filter and the inner body; inner body must be server only
  for r in select * from (values
    ('hr',  'pay_people',         'uuid',                                     '_pay_people_all',         'hr.campus_limit('),
    ('hr',  'payroll_people',     'uuid',                                     '_payroll_people_all',     'hr.campus_limit('),
    ('hr',  'payroll_register',   'bigint, boolean',                          '_payroll_register_all',   'hr.campus_limit('),
    ('hr',  'attendance_summary', 'uuid, date',                               '_attendance_summary_all', 'hr.campus_limit('),
    ('hr',  'team_leave',         'uuid, date, date',                         '_team_leave_all',         'hr.campus_limit('),
    ('fin', 'fee_defaulters',     'uuid, date, integer, text, integer, integer', '_fee_defaulters_all',  'fin.campus_limit('),
    ('fin', 'fee_due_list',       'uuid, date, integer, text, integer, integer', '_fee_due_list_all',    'fin.campus_limit('),
    ('fin', 'fee_concessions',    'uuid, date, date',                         '_fee_concessions_all',    'fin.campus_limit('),
    ('fin', 'fee_payer_statement','uuid, bigint',                             '_fee_payer_statement_all','fin.campus_limit('),
    ('fin', 'fee_ageing',         'uuid, date',                               '_fee_ageing_all',         'fin.campus_limit('),
    ('fin', 'fee_by_head',        'uuid, date, date',                         '_fee_by_head_all',        'fin.campus_limit('),
    ('fin', 'fee_collection',     'uuid, date, date, text, uuid',             '_fee_collection_all',     'fin.campus_limit('),
    ('fin', 'fee_day_summary',    'uuid, date, uuid',                         '_fee_day_summary_all',    'fin.campus_limit(')
  ) t(sch, fn, sig, inner_fn, filter_call)
  loop
    v_oid := to_regprocedure(r.sch || '.' || r.fn || '(' || r.sig || ')');
    if v_oid is null then v_bad := v_bad || (r.sch || '.' || r.fn || ': missing'); continue; end if;
    select replace(p.prosrc, E'\r', '') into v_src from pg_proc p where p.oid = v_oid;
    if position(r.filter_call in v_src) = 0 then
      v_bad := v_bad || (r.sch || '.' || r.fn || ': does not call ' || r.filter_call || ') (redefined without the campus filter?)');
    end if;
    if position(r.sch || '.' || r.inner_fn || '(' in v_src) = 0 then
      v_bad := v_bad || (r.sch || '.' || r.fn || ': does not call ' || r.sch || '.' || r.inner_fn);
    end if;
    if not (select p.prosecdef from pg_proc p where p.oid = v_oid) then
      v_bad := v_bad || (r.sch || '.' || r.fn || ': not security definer');
    end if;
    if not has_function_privilege('authenticated', v_oid, 'EXECUTE') then
      v_bad := v_bad || (r.sch || '.' || r.fn || ': the apps cannot call it');
    end if;
    if has_function_privilege('anon', v_oid, 'EXECUTE') then
      v_bad := v_bad || (r.sch || '.' || r.fn || ': open to anon');
    end if;
    v_oid := to_regprocedure(r.sch || '.' || r.inner_fn || '(' || r.sig || ')');
    if v_oid is null then
      v_bad := v_bad || (r.sch || '.' || r.inner_fn || ': inner body missing');
    elsif has_function_privilege('authenticated', v_oid, 'EXECUTE') or has_function_privilege('anon', v_oid, 'EXECUTE') then
      v_bad := v_bad || (r.sch || '.' || r.inner_fn || ': inner body callable by the apps (goes around the campus filter)');
    end if;
  end loop;

  -- 2. the campus-only bodies the Finance wrappers call when someone is limited: server only
  for r in select * from (values
    ('fin._fee_ageing_campus(uuid, date, bigint[])'),
    ('fin._fee_by_head_campus(uuid, date, date, bigint[])'),
    ('fin._fee_collection_campus(uuid, date, date, text, uuid, bigint[])'),
    ('fin._fee_day_summary_campus(uuid, date, uuid, bigint[])')
  ) t(sig)
  loop
    v_oid := to_regprocedure(r.sig);
    if v_oid is null then v_bad := v_bad || (r.sig || ': missing');
    elsif has_function_privilege('authenticated', v_oid, 'EXECUTE') or has_function_privilege('anon', v_oid, 'EXECUTE') then
      v_bad := v_bad || (r.sig || ': callable by the apps');
    else
      select replace(p.prosrc, E'\r', '') into v_src from pg_proc p where p.oid = v_oid;
      if position('p_lim' in v_src) = 0 then v_bad := v_bad || (r.sig || ': does not use the campuses it is given'); end if;
    end if;
  end loop;

  -- 3. functions with the filter written inline (not wrappers): must still call it
  for r in select * from (values
    ('fin.fee_campus_catalog(uuid)',                                'fin.campus_limit('),
    ('fin.fee_campus_classes(uuid, bigint, bigint, text, date)',    'fin.campus_limit('),
    ('fin.fee_campus_collection(uuid, date, date, bigint, text)',   'fin.campus_limit('),
    ('desk.campus_choices(uuid)',                                   'desk.campus_limit('),
    ('desk.team_counts(uuid)',                                      'desk.campus_limit('),
    ('desk.unrouted_cases(uuid)',                                   'desk.campus_limit('),
    ('desk.hidden_case_counts(uuid)',                               'desk.campus_limit('),
    ('hr.run_totals(bigint)',                                       'hr.campus_limit('),
    ('hr.run_campus_totals(uuid)',                                  'hr.campus_limit('),
    ('core._role_grant_campus_guard()',                             'campus_limit('),
    ('fin._receipt_campus_guard()',                                 'fin.campus_limit('),
    ('desk._ticket_campus_guard()',                                 'desk.campus_limit(')
  ) t(sig, filter_call)
  loop
    v_oid := to_regprocedure(r.sig);
    if v_oid is null then v_bad := v_bad || (r.sig || ': missing'); continue; end if;
    select replace(p.prosrc, E'\r', '') into v_src from pg_proc p where p.oid = v_oid;
    if position(r.filter_call in v_src) = 0 then v_bad := v_bad || (r.sig || ': does not call ' || r.filter_call || ')'); end if;
  end loop;

  -- 4. the row rules (restrictive) and the guard triggers
  for r in select * from (values
    ('hr.employee', 'hr._campus_limited'), ('hr.attendance', 'hr._campus_limited'), ('hr.leave_request', 'hr._campus_limited'),
    ('fin.payer', 'fin._campus_limited'), ('fin.fee_structure', 'fin._campus_limited'), ('fin.fee_demand', 'fin._campus_limited'),
    ('fin.fee_receipt', 'fin._campus_limited'), ('desk.ticket', 'desk._campus_limited')
  ) t(tbl, fn)
  loop
    if not exists (select 1 from pg_policy p where p.polrelid = r.tbl::regclass and p.polname = 'campus_limit' and not p.polpermissive
                     and position(r.fn || '(' in pg_get_expr(p.polqual, p.polrelid)) > 0) then
      v_bad := v_bad || (r.tbl || ': restrictive campus_limit row rule missing or changed');
    end if;
  end loop;
  for r in select * from (values
    ('hr.role_grant', 'campus_guard'), ('fin.role_grant', 'campus_guard'), ('desk.role_grant', 'campus_guard'),
    ('fin.fee_receipt', 'campus_guard'), ('desk.ticket', 'campus_guard')
  ) t(tbl, trg)
  loop
    if not exists (select 1 from pg_trigger g where g.tgrelid = r.tbl::regclass and g.tgname = r.trg and g.tgenabled <> 'D') then
      v_bad := v_bad || (r.tbl || ': trigger ' || r.trg || ' missing or disabled');
    end if;
  end loop;

  if cardinality(v_bad) > 0 then raise exception '0899: campus filter broken: %', array_to_string(v_bad, '; '); end if;
  raise notice '0899 ok';
end $t$;
