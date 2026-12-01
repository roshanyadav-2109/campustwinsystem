-- Self-test for 0600 (per-product summary functions for the institution overview). Rolled-back dry run; raises on failure.
-- Internal only (no API role can call them); empty input = null; real numbers on the Westbridge combo account;
-- only counts and totals (no names, e-mails or phones); each product reads only the organisations it is given.
do $$
declare v_acc uuid := core.account_of_school((select s.school_id from public.staff s where s.email = 'chancellor@westbridge.kv.demo' limit 1));
        v_other uuid := core.account_of_school(11);
        v_schools bigint[]; j jsonb; txt text; f text; r record;
begin
  if v_acc is null then raise exception 'FAIL setup: Westbridge account missing'; end if;
  v_schools := array(select core.account_schools(v_acc));

  -- 1. no API role may call any of them
  foreach f in array array['acad.mgmt_summary(bigint[])', 'ops.mgmt_summary(bigint[])', 'hr.mgmt_summary(uuid[])', 'fin.mgmt_summary(uuid[],boolean)',
                           'desk.mgmt_summary(uuid[])', 'plc.mgmt_summary(uuid[])', 'alum.mgmt_summary(uuid[])', 'core.link_health(uuid)'] loop
    if has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute') or has_function_privilege('service_role', f, 'execute') then
      raise exception 'FAIL grants on %', f;
    end if;
    if not exists (select 1 from pg_proc p where p.oid = f::regprocedure and p.prosecdef and 'search_path=""' = any(p.proconfig)) then
      raise exception 'FAIL % is not security definer with empty search_path', f;
    end if;
  end loop;

  -- 2. empty input = null
  if acad.mgmt_summary('{}') is not null or hr.mgmt_summary('{}') is not null or fin.mgmt_summary('{}', true) is not null
     or desk.mgmt_summary(null) is not null or plc.mgmt_summary('{}') is not null or alum.mgmt_summary('{}') is not null or core.link_health(null) is not null then
    raise exception 'FAIL empty input';
  end if;

  -- 3. real numbers on the combo account
  j := acad.mgmt_summary(v_schools);
  if (j ->> 'students')::int <= 0 or jsonb_array_length(j -> 'enrolment') = 0 or not (j ? 'attendance_30d') or not (j -> 'fees' ? 'collected_pct') then raise exception 'FAIL students %', j; end if;
  j := ops.mgmt_summary(v_schools);
  if not (j ? 'hostel' and j ? 'mess' and j ? 'transport' and j ? 'maintenance' and j ? 'work_orders' and j ? 'stock') then raise exception 'FAIL ops %', j; end if;
  j := hr.mgmt_summary(array(select core.account_orgs(v_acc, 'hr')));
  if (j ->> 'headcount')::int <= 0 or not (j ? 'statutory' and j ? 'payroll' and j ? 'attendance_today' and j ? 'on_leave_today') then raise exception 'FAIL hr %', j; end if;
  j := fin.mgmt_summary(array(select core.account_orgs(v_acc, 'finance')), true);
  if not (j ? 'cash' and j ? 'bank' and j ? 'receivable' and j ? 'payable' and j ? 'income_ytd' and j ? 'drafts' and j ? 'fee_recon') then raise exception 'FAIL finance %', j; end if;
  if fin.mgmt_summary(array(select core.account_orgs(v_acc, 'finance')), false) ? 'fee_recon' then raise exception 'FAIL finance recon shown without the link'; end if;
  j := desk.mgmt_summary(array(select core.account_orgs(v_acc, 'desk')));
  if not (j ? 'open' and j ? 'overdue' and j ? 'by_inbox') then raise exception 'FAIL desk %', j; end if;
  j := plc.mgmt_summary(array(select core.account_orgs(v_acc, 'placement')));
  if jsonb_array_length(j -> 'seasons') = 0 then raise exception 'FAIL placement %', j; end if;
  j := alum.mgmt_summary(array(select core.account_orgs(v_acc, 'alumni')));
  if not (j ? 'members' and j ? 'engaged_pct' and j -> 'donations' ? 'received') then raise exception 'FAIL alumni %', j; end if;
  j := core.link_health(v_acc);
  if (j ->> 'links')::int <= 0 or not (j ? 'dead' and j ? 'failing' and j ? 'events_24h') then raise exception 'FAIL links %', j; end if;

  -- 4. Desk never counts a confidential case: mark every open ticket confidential and the counts drop to zero
  update desk.ticket t set confidential = true where t.org_id in (select core.account_orgs(v_acc, 'desk')) and t.status not in ('resolved', 'closed');
  j := desk.mgmt_summary(array(select core.account_orgs(v_acc, 'desk')));
  if (j ->> 'open')::int <> 0 or jsonb_array_length(j -> 'by_inbox') <> 0 then raise exception 'FAIL desk counted confidential cases %', j; end if;

  -- 5. no personal data: no e-mail sign and none of the people's names of this account appear in any payload
  txt := concat_ws(' ', acad.mgmt_summary(v_schools), ops.mgmt_summary(v_schools), hr.mgmt_summary(array(select core.account_orgs(v_acc, 'hr'))),
                   fin.mgmt_summary(array(select core.account_orgs(v_acc, 'finance')), true), desk.mgmt_summary(array(select core.account_orgs(v_acc, 'desk'))),
                   plc.mgmt_summary(array(select core.account_orgs(v_acc, 'placement'))), alum.mgmt_summary(array(select core.account_orgs(v_acc, 'alumni'))),
                   core.link_health(v_acc));
  if position('@' in txt) > 0 then raise exception 'FAIL an e-mail address in a payload'; end if;
  for r in (select e.full_name n from hr.employee e where e.org_id in (select core.account_orgs(v_acc, 'hr'))
            union select s.full_name from plc.student s where s.org_id in (select core.account_orgs(v_acc, 'placement'))
            union select m.full_name from alum.member m where m.org_id in (select core.account_orgs(v_acc, 'alumni'))
            union select s.full_name from public.student s where s.school_id = any(v_schools)
            union select s.full_name from public.staff s where s.school_id = any(v_schools)) loop
    if length(r.n) >= 6 and position(r.n in txt) > 0 then raise exception 'FAIL a person''s name in a payload: %', r.n; end if;
  end loop;

  -- 6. each product counts only the organisations it is given: another account's orgs give none of Westbridge's numbers
  j := hr.mgmt_summary(array(select core.account_orgs(v_other, 'hr')));
  if j is not null then raise exception 'FAIL isolation: the other account has no HR but got %', j; end if;
  if (acad.mgmt_summary(array[11::bigint]) ->> 'students')::int <> (select count(*) from public.student s where s.school_id = 11 and coalesce(s.status, 'active') = 'active') then
    raise exception 'FAIL isolation students';
  end if;
  raise notice 'test-0600 OK';
end $$;
