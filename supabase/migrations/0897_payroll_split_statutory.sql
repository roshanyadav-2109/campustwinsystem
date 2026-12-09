-- 0897 Split payroll: statutory dues stay with the employer's books (owner, 9 Dec; closes the gap 0896 left).
--
-- In India the employer entity (the trust or society) usually holds ONE PF code, ESI code, PT registration and TAN for all its
-- campuses, and pays each challan once, centrally. So the dues belong in the HR organisation's books (where HR challans already
-- post, 0582), not in the campus books.
-- When a payroll run is split across campus books (0896), the share posted to a campus's books whose books differ from the
-- HR organisation's books ("head office books") now goes like this:
--   campus books:       Dr salary and employer contributions (as before), Cr net salary payable and local deductions (as before),
--                       Cr "Due to head office" (2190, liability, made when missing; mappable as interunit:due_to_head_office)
--                       for the statutory part (PF, EPS, EDLI, PF admin, ESI, PT, LWF, TDS).
--   head office books:  a companion journal for that campus: Dr "Due from campuses" (1165, asset, made when missing; mappable as
--                       interunit:due_from_campus) / Cr each statutory payable (the same ledgers HR challans clear).
-- Every set of books balances on its own; the challan (unchanged) clears the payable in the head office books; the two inter-unit
-- balances show what each campus owes head office for its staff's dues and are settled when the campus remits. The companion
-- journal carries the campus (fin.voucher_campus), so the head office ledger can be filtered by campus. A reversed run reverses
-- both (fin.link_reverse already undoes every part in every set of books, 0896).
-- Not split (no campus route), or the campus share lands in the head office books: unchanged.
-- Split with statutory dues but no head office books chosen (several sets of books): held with a clear reason, nothing posted
-- (the challans could not post anywhere either).
-- Self-test: scripts/test-0897.sql (split and not split). Idempotent. Needs 0896.
begin;

create or replace function fin._payroll_statutory(p_key text) returns boolean
language sql immutable set search_path = '' as $$
  select p_key in ('payable:PF_EE', 'payable:PF_ER', 'payable:EPS_ER', 'payable:EDLI_ER', 'payable:PF_ADMIN', 'payable:ESI_EE', 'payable:ESI_ER',
                   'payable:PT', 'payable:LWF_EE', 'payable:LWF_ER', 'payable:TDS')
$$;

-- an inter-unit ledger: the mapped one, else the standard code (made in these books when missing)
create or replace function fin._payroll_interunit_acct(p_org uuid, p_key text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  select m.account_id into v from fin.link_map m join fin.account a on a.id = m.account_id and a.org_id = p_org and a.active and not a.is_group
   where m.org_id = p_org and m.link_key = 'hr_finance_payroll' and m.source_key = p_key;
  if v is not null then return v; end if;
  if p_key = 'interunit:due_to_head_office' then
    return fin._link_ensure_acct(p_org, '2190', 'Due to head office (staff statutory dues)', '2000', 'liability', null);
  end if;
  return fin._link_ensure_acct(p_org, '1165', 'Due from campuses (staff statutory dues)', '1100', 'asset', null);
end $$;

drop function if exists fin._link_payroll_salary_post(core.link_event, uuid, jsonb, bigint, text);
-- p_ho: the head office books when this share is posted to other books (statutory dues then move there); null = keep them here.
create or replace function fin._link_payroll_salary_post(p_event core.link_event, p_org uuid, s jsonb, p_school bigint, p_label text,
                                                         p_ho uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_lines jsonb; v_dr numeric; v_cr numeric; v_res jsonb; v_res2 jsonb; v_stat numeric := 0; v_move boolean := p_ho is not null and p_ho <> p_org;
begin
  if v_move then
    select coalesce(sum(x.amount), 0) into v_stat from jsonb_to_recordset(s -> 'lines') as x(side text, key text, amount numeric)
     where x.side = 'Cr' and fin._payroll_statutory(x.key);
  end if;
  select jsonb_agg(jsonb_build_object('account_id', fin._link_payroll_acct(p_org, x.key, x.label),
           'debit', case when x.side = 'Dr' then x.amount end, 'credit', case when x.side = 'Cr' then x.amount end,
           'memo', left(x.label || coalesce(' - ' || x.dept, ''), 200),
           'cost_centre_id', case when x.side = 'Dr' then fin._link_cc(p_org, 'hr_finance_payroll', 'cc:' || x.dept, x.dept) end)),
         coalesce(sum(x.amount) filter (where x.side = 'Dr'), 0), coalesce(sum(x.amount) filter (where x.side = 'Cr'), 0)
    into v_lines, v_dr, v_cr
    from jsonb_to_recordset(s -> 'lines') as x(side text, key text, label text, dept text, amount numeric)
   where not (v_move and x.side = 'Cr' and fin._payroll_statutory(x.key));
  if v_dr = 0 then return jsonb_build_object('skipped', 'empty run'); end if;
  if v_stat > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', fin._payroll_interunit_acct(p_org, 'interunit:due_to_head_office'),
                 'credit', v_stat, 'memo', 'PF, ESI, PT, LWF and TDS paid by head office'));
    v_cr := v_cr + v_stat;
  end if;
  if v_dr <> v_cr then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', fin._link_payroll_acct(p_org, 'net_payable', 'Net salary payable'),
                 'debit', case when v_cr > v_dr then v_cr - v_dr end, 'credit', case when v_dr > v_cr then v_dr - v_cr end, 'memo', 'Net salary payable'));
  end if;
  v_res := fin.link_post(p_event, p_org, 'hr_finance_payroll', 'payroll_run', s ->> 'run_id', 'salary', 'salary', greatest(v_dr, v_cr),
    jsonb_build_object('kind', 'journal', 'date', s ->> 'date', 'reference', 'HR-RUN-' || (s ->> 'run_id'),
      'narration', left((s ->> 'narration') || coalesce(p_label, ''), 500), 'lines', v_lines));
  if p_school is not null and v_res ? 'voucher' then
    insert into fin.voucher_campus (voucher_id, org_id, school_id) values ((v_res ->> 'voucher')::bigint, p_org, p_school)
    on conflict (voucher_id) do update set school_id = excluded.school_id;
  end if;
  if v_stat > 0 then
    -- the head office side: the dues it will pay, owed back by the campus
    select jsonb_build_array(jsonb_build_object('account_id', fin._payroll_interunit_acct(p_ho, 'interunit:due_from_campus'), 'debit', v_stat,
                                                'memo', left('Due from ' || coalesce((select o.name from core.organisation o where o.id = p_org), 'campus books') || coalesce(p_label, ''), 200)))
           || jsonb_agg(jsonb_build_object('account_id', fin._link_payroll_acct(p_ho, x.key, x.label), 'credit', x.amount, 'memo', x.label))
      into v_lines
      from jsonb_to_recordset(s -> 'lines') as x(side text, key text, label text, amount numeric)
     where x.side = 'Cr' and fin._payroll_statutory(x.key);
    v_res2 := fin.link_post(p_event, p_ho, 'hr_finance_payroll', 'payroll_run', s ->> 'run_id', left('salary:dues:' || p_org, 60), 'salary', v_stat,
      jsonb_build_object('kind', 'journal', 'date', s ->> 'date', 'reference', 'HR-RUN-' || (s ->> 'run_id'),
        'narration', left('Staff statutory dues for ' || substr(s ->> 'narration', 12) || coalesce(p_label, ''), 500), 'lines', v_lines));
    if p_school is not null and v_res2 ? 'voucher' then
      insert into fin.voucher_campus (voucher_id, org_id, school_id) values ((v_res2 ->> 'voucher')::bigint, p_ho, p_school)
      on conflict (voucher_id) do update set school_id = excluded.school_id;
    end if;
    v_res := v_res || jsonb_build_object('head_office', v_res2);
  end if;
  return v_res;
end $$;

create or replace function fin.link_payroll_salary(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s jsonb; v_org uuid; v_hr uuid; v_run bigint := (p_event.payload ->> 'run_id')::bigint; g record; v_out jsonb := '[]'::jsonb;
        v_ho uuid; v_ho_err text; sg jsonb;
begin
  s := hr.link_payroll_lines(v_run);
  if s is null then return jsonb_build_object('skipped', 'run not found'); end if;
  v_hr := (s ->> 'org_id')::uuid;
  if core.account_of_org(v_hr) is distinct from p_event.account_id then raise exception 'Payroll run is not in this institution'; end if;
  if s ->> 'status' not in ('approved', 'paid') then return jsonb_build_object('skipped', 'run is ' || (s ->> 'status')); end if;
  for g in select * from fin._payroll_groups(p_event, v_hr, v_run) loop
    if v_ho is null and v_ho_err is null then
      begin
        v_ho := fin._link_books(p_event, 'org:' || v_hr, core.link_fin_source_name('org:' || v_hr));
        if v_ho is null then v_ho_err := 'The HR organisation has no Finance books.'; end if;
      exception when others then v_ho_err := sqlerrm;
      end;
    end if;
    sg := hr.link_payroll_lines_part(v_run, g.employees);
    if v_ho is distinct from g.books and exists (select 1 from jsonb_to_recordset(sg -> 'lines') as x(side text, key text, amount numeric)
                                                  where x.side = 'Cr' and fin._payroll_statutory(x.key) and x.amount <> 0) then
      if v_ho is null then
        raise exception 'Payroll of % is split across campus books, and its PF, ESI, PT, LWF and TDS dues are paid from its own books, which are not chosen. %',
          coalesce(core.link_fin_source_name('org:' || v_hr), 'the HR organisation'), v_ho_err;
      end if;
    end if;
    v_out := v_out || jsonb_build_object('books', g.books, 'campus', g.school_id,
      'result', fin._link_payroll_salary_post(p_event, g.books, sg, g.school_id, fin._payroll_share_label(g.school_id, g.staff), v_ho));
  end loop;
  if jsonb_array_length(v_out) > 0 then return jsonb_build_object('split', v_out); end if;
  -- no campus route: the HR organisation's books, as before
  v_org := fin._link_books(p_event, 'org:' || v_hr, core.link_fin_source_name('org:' || v_hr));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  return fin._link_payroll_salary_post(p_event, v_org, s, null, null, null);
end $$;

-- the mapping screen offers the two inter-unit ledgers
create or replace function fin._link_keys_hr_finance_payroll(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select hr.link_map_keys(fin._payroll_hr_orgs(p_org))
      || jsonb_build_array(
           jsonb_build_object('key', 'interunit:due_to_head_office', 'label', 'Due to head office (campus share of PF, ESI, PT, LWF, TDS)', 'group', 'Payroll split by campus', 'default', '2190'),
           jsonb_build_object('key', 'interunit:due_from_campus', 'label', 'Due from campuses (their staff''s PF, ESI, PT, LWF, TDS)', 'group', 'Payroll split by campus', 'default', '1165'))
$$;

revoke all on function fin._payroll_statutory(text), fin._payroll_interunit_acct(uuid, text),
  fin._link_payroll_salary_post(core.link_event, uuid, jsonb, bigint, text, uuid), fin.link_payroll_salary(core.link_event),
  fin._link_keys_hr_finance_payroll(uuid)
  from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
