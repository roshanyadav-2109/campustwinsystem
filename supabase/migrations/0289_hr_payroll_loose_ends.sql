-- Eternity HR, payroll loose ends (0289).
--
--   1. Full-and-final TDS in the statutory ledger. When a settlement is approved, its tax (and the taxable pay it was
--      worked on) is added to the ledger row of the month of approval, so Form 130 / Form 138 data and the challan
--      allocation (0288) see it. What was posted is kept on the settlement (ledger_month, ledger_tds, ledger_taxable) and
--      added back after every path that rebuilds that month's row (stat_post, the run's own posting, reversing a run,
--      stat_unpost), so a payroll run for the same month never loses it. A settlement with no tax posts nothing.
--      A settlement cannot be reversed, so nothing is ever taken out.
--   2. Loan perquisite (the concessional-interest benefit, as hr.loan_get shows it) is taxable income but not pay:
--      it is a payslip line of its own kind ('perquisite', source 'statutory'), outside gross, net, PF/ESI/PT wages, the
--      bank file and arrears. hr._stat_calc adds the month's benefit and the benefit still to come this year (read from
--      the schedule) to the projected income and to the ledger's taxable figure.
--   3. Year-to-date figures from opening balances (0284): PF (old-regime deduction), PT (yearly cap) and months before the
--      switch (HRA / basic annualisation) are read in hr._stat_calc; ESI continuity is inferred only where it is clear.
--      Income and TDS already reach the projection through tax_declaration.prev_income / prev_tds.
--   4. Screens support: hr.held_payout_status (read-only count for the supplementary bank file); a friendlier message
--      when a run cannot be reversed because a later month is approved.
--   5. Demo: hr.demo_rebuild() gets two expense claims, a salary advance and a concessional loan with instalments, a
--      resignation in notice with clearance, and issued letters.
--
-- Changes to existing functions are made by patching the CURRENT live definition (so other builders' changes stay);
-- each patch carries a marker and is skipped when already applied. Idempotent.

begin;

-- the patch helper (session-only)
create or replace function pg_temp.patch_fn(p_sig text, p_old text, p_new text, p_marker text) returns void language plpgsql as $$
declare d text; n integer; v_crlf text := chr(13) || chr(10);
        v_old text := replace(p_old, chr(13) || chr(10), chr(10)); v_new text := replace(p_new, chr(13) || chr(10), chr(10));   -- the text as written, with plain line ends
begin
  d := pg_get_functiondef(p_sig::regprocedure);
  if position(p_marker in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, v_old, ''))) / greatest(length(v_old), 1);
  if n = 0 and position(v_crlf in d) > 0 then   -- a function made from a file with Windows line ends keeps them: write the patch the same way
    v_old := replace(v_old, chr(10), v_crlf); v_new := replace(v_new, chr(10), v_crlf);
    n := (length(d) - length(replace(d, v_old, ''))) / greatest(length(v_old), 1);
  end if;
  if n <> 1 then raise exception 'patch %: expected the text once, found % times: %', p_sig, n, left(p_old, 90); end if;
  execute replace(d, v_old, v_new);
end $$;

-- ============================================================ 1. settlement tax in the ledger
alter table hr.full_final add column if not exists ledger_month   date;
alter table hr.full_final add column if not exists ledger_tds     numeric not null default 0;
alter table hr.full_final add column if not exists ledger_taxable numeric not null default 0;

-- Adds what approved settlements posted for a month into the ledger rows (made if missing). Call only right after
-- the row was made fresh (rebuilt or deleted), or when a settlement is first posted: it adds, it does not set.
create or replace function hr._ff_ledger_add(p_org uuid, p_month date, p_employees bigint[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer; m1 date := date_trunc('month', p_month)::date;
begin
  with f as (select ff.employee_id, sum(ff.ledger_tds) as t, sum(ff.ledger_taxable) as x from hr.full_final ff
              where ff.org_id = p_org and ff.ledger_month = m1 and ff.ledger_tds > 0 and ff.status in ('approved', 'paid')
                and (p_employees is null or ff.employee_id = any (p_employees))
              group by ff.employee_id)
  insert into hr.stat_ledger (org_id, employee_id, month, taxable, tds, posted_by)
  select p_org, f.employee_id, m1, f.x, f.t, auth.uid() from f
  on conflict (org_id, employee_id, month) do update
    set taxable = hr.stat_ledger.taxable + excluded.taxable, tds = hr.stat_ledger.tds + excluded.tds, posted_at = now();
  get diagnostics n = row_count;
  return n;
end $$;

-- A settlement has just been approved: remember its tax and add it to this month's ledger row.
create or replace function hr._ff_post_tds(p_ff bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare f hr.full_final; v_tds numeric; v_x numeric; v_m date := date_trunc('month', hr.today())::date;
begin
  select * into f from hr.full_final where id = p_ff for update;
  v_tds := coalesce((select sum(l.amount) from hr.full_final_line l where l.ff_id = f.id and l.source = 'tax' and l.code = 'TDS'), 0);
  v_x := coalesce(nullif(f.tax ->> 'settlement_taxable', '')::numeric, 0);
  update hr.full_final set ledger_month = case when v_tds > 0 then v_m end, ledger_tds = v_tds, ledger_taxable = case when v_tds > 0 then v_x else 0 end where id = f.id;
  if v_tds > 0 then
    perform hr._ff_ledger_add(f.org_id, v_m, array[f.employee_id]);
    perform hr.log_event(f.org_id, 'change', 'posted', 'full_final_tds', f.id::text, 'Tax Rs ' || v_tds || ' in ' || to_char(v_m, 'Mon YYYY'));
  end if;
end $$;
revoke all on function hr._ff_ledger_add(uuid, date, bigint[]), hr._ff_post_tds(bigint) from public, anon, authenticated;

select pg_temp.patch_fn('hr.approve_ff(bigint)',
  $q$  update hr.full_final set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = f.id;$q$,
  $q$  update hr.full_final set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = f.id;
  perform hr._ff_post_tds(f.id);   -- 0289: the settlement's tax goes to the statutory ledger$q$,
  '-- 0289: the settlement''s tax');
select pg_temp.patch_fn('hr.stat_post(uuid,date,bigint,jsonb,numeric,numeric)',
  $q$  return jsonb_build_object('lines', c -> 'lines', 'notes', c -> 'notes');$q$,
  $q$  perform hr._ff_ledger_add(p_org, m1, array[p_employee]);   -- 0289: a settlement posted for this month stays
  return jsonb_build_object('lines', c -> 'lines', 'notes', c -> 'notes');$q$,
  '-- 0289: a settlement posted for this month stays');
select pg_temp.patch_fn('hr._stat_post_run(bigint)',
  $q$  get diagnostics n = row_count;$q$,
  $q$  get diagnostics n = row_count;
  perform hr._ff_ledger_add(r.org_id, r.month, (select array_agg(p.employee_id) from hr.payslip p where p.run_id = p_run));   -- 0289: settlements for this month stay$q$,
  '-- 0289: settlements for this month stay');
select pg_temp.patch_fn('hr.stat_unpost(uuid,date)',
  $q$  get diagnostics n = row_count;$q$,
  $q$  get diagnostics n = row_count;
  perform hr._ff_ledger_add(p_org, date_trunc('month', p_month)::date);   -- 0289: settlements for this month stay$q$,
  '-- 0289: settlements for this month stay');
-- reversing a run: the run's people leave the ledger, except what a settlement posted; and a message that says what to do
select pg_temp.patch_fn('hr.reverse_run(bigint,text)',
  $q$   where p.run_id = p_run and l.org_id = r.org_id and l.employee_id = p.employee_id and l.month = r.month;$q$,
  $q$   where p.run_id = p_run and l.org_id = r.org_id and l.employee_id = p.employee_id and l.month = r.month;
  perform hr._ff_ledger_add(r.org_id, r.month, (select array_agg(p.employee_id) from hr.payslip p where p.run_id = p_run));   -- 0289: settlements for this month stay$q$,
  '-- 0289: settlements for this month stay');
select pg_temp.patch_fn('hr.reverse_run(bigint,text)',
  $q$    raise exception 'A later month is already approved or paid. Reverse the later month first.';$q$,
  $q$    raise exception 'This run cannot be reversed yet: % is already approved or paid. Reverse the latest month first and work back to %.',   -- 0289: B6, says which months
      (select string_agg(to_char(x.month, 'Mon YYYY'), ', ' order by x.month desc) from hr.payroll_run x
        where x.org_id = r.org_id and x.month > r.month and x.status in ('approved', 'paid') and (x.location_ids is null or r.location_ids is null or x.location_ids && r.location_ids)),
      to_char(r.month, 'Mon YYYY');$q$,
  '-- 0289: B6, says which months');

-- ============================================================ 2. loan perquisite
alter table hr.payslip_line drop constraint if exists payslip_line_kind_check;
alter table hr.payslip_line add constraint payslip_line_kind_check check (kind = any (array['earning', 'deduction', 'employer', 'perquisite']));

-- The benefit of each instalment month: opening balance x (benchmark - loan rate) / 12 / 100, as hr.loan_get shows it.
create or replace function hr._loan_perq_month(p_org uuid, p_month date, p_employees bigint[]) returns table (employee_id bigint, amount numeric)
language sql stable security definer set search_path = '' as $$
  select l.employee_id, sum(round(i.opening * (fl.loan_benchmark_rate - l.annual_rate) / 1200, 2))
  from hr.loan l join hr.loan_installment i on i.loan_id = l.id and i.org_id = l.org_id
  join hr.flow_setting fl on fl.org_id = l.org_id and fl.loan_benchmark_rate is not null
  where l.org_id = p_org and l.perquisite and l.kind = 'loan' and l.status in ('active', 'closed', 'foreclosed')
    and i.status <> 'cancelled' and i.due_month = date_trunc('month', p_month)::date and l.employee_id = any (p_employees)
    and l.annual_rate < fl.loan_benchmark_rate
  group by l.employee_id
$$;
-- The benefit still to come for an active loan, from one month up to (not including) another.
create or replace function hr._loan_perq_future(p_org uuid, p_employee bigint, p_from date, p_to date) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(round(i.opening * (fl.loan_benchmark_rate - l.annual_rate) / 1200, 2)), 0)
  from hr.loan l join hr.loan_installment i on i.loan_id = l.id and i.org_id = l.org_id
  join hr.flow_setting fl on fl.org_id = l.org_id and fl.loan_benchmark_rate is not null
  where l.org_id = p_org and l.employee_id = p_employee and l.perquisite and l.kind = 'loan' and l.status = 'active'
    and i.status <> 'cancelled' and i.due_month >= p_from and i.due_month < p_to and l.annual_rate < fl.loan_benchmark_rate
$$;
revoke all on function hr._loan_perq_month(uuid, date, bigint[]), hr._loan_perq_future(uuid, bigint, date, date) from public, anon, authenticated;

-- the payslip line (calculate_run): non-cash, so a line of its own kind that no total of earnings or deductions picks up
select pg_temp.patch_fn('hr.calculate_run(bigint,bigint,bigint)',
  $q$  v_t2 := extract(milliseconds from clock_timestamp() - v_t);
  -- 4. payslips (totals filled below)$q$,
  $q$  -- 0289: loan interest benefit (perquisite): taxable, not paid in cash
  insert into _pr_line (employee_id, code, label, kind, amount, sort, source)
  select q.employee_id, 'LOAN_PERQ', 'Loan interest benefit (taxable perquisite, not paid in cash)', 'perquisite', q.amount, 850, 'statutory'
  from hr._loan_perq_month(r.org_id, m1, (select coalesce(array_agg(employee_id), '{}') from _pr_emp)) q
  where q.amount > 0 and exists (select 1 from _pr_line x where x.employee_id = q.employee_id and x.kind = 'earning');

  v_t2 := extract(milliseconds from clock_timestamp() - v_t);
  -- 4. payslips (totals filled below)$q$,
  '-- 0289: loan interest benefit');

-- the tax projection (_stat_calc): the perquisite, and year-to-date PF / PT / ESI / months from opening balances
select pg_temp.patch_fn('hr._stat_calc(uuid,date,bigint,jsonb)',
  $q$  ann_pf numeric; ann_pt numeric; ann_basic numeric; ann_hra numeric; remaining numeric;$q$,
  $q$  ann_pf numeric; ann_pt numeric; ann_basic numeric; ann_hra numeric; remaining numeric;
  ob hr.opening_balance; ob_pf numeric := 0; ob_pt numeric := 0; ob_n integer := 0; v_perq numeric := 0; v_perq_fut numeric := 0;   -- 0289: loan perquisite, opening balances$q$,
  '-- 0289: loan perquisite, opening balances');
select pg_temp.patch_fn('hr._stat_calc(uuid,date,bigint,jsonb)',
  $q$  v_rule := v_pct > 0;
$q$,
  $q$  v_rule := v_pct > 0;
  -- 0289: figures brought from the previous system for this year (only once the first month in Eternity has come)
  select * into ob from hr.opening_balance b where b.org_id = p_org and b.employee_id = p_employee and b.as_of <= m1
     and b.fy_start = (case when extract(month from m1) >= 4 then make_date(extract(year from m1)::int, 4, 1) else make_date(extract(year from m1)::int - 1, 4, 1) end);
  if found then
    ob_pf := ob.ytd_pf; ob_pt := ob.ytd_pt;
    ob_n := (extract(year from ob.as_of)::int - extract(year from ob.fy_start)::int) * 12 + extract(month from ob.as_of)::int - extract(month from ob.fy_start)::int;
  end if;
  select coalesce(sum(x.amount), 0) into v_perq from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(kind text, amount numeric) where x.kind = 'perquisite';
$q$,
  '-- 0289: figures brought from the previous system');
select pg_temp.patch_fn('hr._stat_calc(uuid,date,bigint,jsonb)',
  $q$     order by l.month limit 1;
$q$,
  $q$     order by l.month limit 1;
    -- 0289: ESI paid before the switch in the same April-September period means the person is already covered (October-March cannot be told from a year-to-date total)
    if prev_cov is null and ob.id is not null and ob.ytd_esi > 0 and ps = ob.fy_start and ob.as_of > ps then prev_cov := true; end if;
$q$,
  '-- 0289: ESI paid before the switch');
select pg_temp.patch_fn('hr._stat_calc(uuid,date,bigint,jsonb)',
  $q$          pt := greatest(least(coalesce(amt, 0), cap - y.pt), 0);$q$,
  $q$          pt := greatest(least(coalesce(amt, 0), cap - y.pt - ob_pt), 0);   -- 0289: the yearly cap counts tax paid before the switch$q$,
  '-- 0289: the yearly cap counts tax paid before the switch');
select pg_temp.patch_fn('hr._stat_calc(uuid,date,bigint,jsonb)',
  $q$    t_proj := coalesce(dd.prev_income, 0) + y.taxable + tax_reg * m_left + tax_one;
    ann_pf := y.pf + (pf_ee + vpf) * m_left;
    ann_pt := y.pt + pt * m_left;
    ann_basic := basic_c * (m_left + y.n);
    ann_hra := hra_c * (m_left + y.n);$q$,
  $q$    v_perq_fut := hr._loan_perq_future(p_org, p_employee, (m1 + interval '1 month')::date, fy_end);   -- 0289: the benefit still to come this year (it shrinks with the balance)
    t_proj := coalesce(dd.prev_income, 0) + y.taxable + tax_reg * m_left + tax_one + v_perq + v_perq_fut;
    ann_pf := y.pf + ob_pf + (pf_ee + vpf) * m_left;   -- 0289: opening PF, PT and months
    ann_pt := y.pt + ob_pt + pt * m_left;
    ann_basic := basic_c * (m_left + y.n + ob_n);
    ann_hra := hra_c * (m_left + y.n + ob_n);$q$,
  '-- 0289: opening PF, PT and months');
select pg_temp.patch_fn('hr._stat_calc(uuid,date,bigint,jsonb)',
  $q$    'taxable', tax_reg + tax_one, 'pf_ee', pf_ee,$q$,
  $q$    'taxable', tax_reg + tax_one + v_perq, 'pf_ee', pf_ee,$q$,
  'tax_reg + tax_one + v_perq');

-- the settlement's own tax working: old-regime PF / PT include what was brought from the previous system
select pg_temp.patch_fn('hr._ff_finish(bigint)',
  $q$    ded := hr._tax_deductions(f.org_id, f.employee_id, v_fy, reg, y.pf, y.pt, y.basic, y.hra);$q$,
  $q$    ded := hr._tax_deductions(f.org_id, f.employee_id, v_fy, reg,
             y.pf + coalesce((select b.ytd_pf from hr.opening_balance b where b.org_id = f.org_id and b.employee_id = f.employee_id and b.fy_start = v_fy and b.as_of <= s.last_working_day), 0),   -- 0289
             y.pt + coalesce((select b.ytd_pt from hr.opening_balance b where b.org_id = f.org_id and b.employee_id = f.employee_id and b.fy_start = v_fy and b.as_of <= s.last_working_day), 0), y.basic, y.hra);$q$,
  '-- 0289');

-- ============================================================ 4. screens: held salary file waiting
create or replace function hr.held_payout_status(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_n integer; v_total numeric; v_recent integer; v_nobank integer;
begin
  if auth.uid() is null or not (hr._pay_manage(p_org) or hr.has_role(p_org, 'accounts')) then raise exception 'You cannot see this'; end if;
  with c as (
    select s.id as sid, s.net_pay, (x.bank_account_enc is not null and x.ifsc_enc is not null) as has_bank,
           exists (select 1 from hr.hold_payout o where o.payslip_id = s.id) as made,
           exists (select 1 from hr.hold_payout o where o.payslip_id = s.id and o.made_at > now() - interval '30 days') as recent
      from hr.payslip s join hr.payroll_run r on r.id = s.run_id and r.status in ('approved', 'paid')
      left join hr.employee_secret x on x.employee_id = s.employee_id
     where s.org_id = p_org and s.net_pay > 0
       and exists (select 1 from hr.salary_hold h where h.org_id = s.org_id and h.employee_id = s.employee_id and h.from_month <= s.month
                    and h.released_on is not null and h.released_on > coalesce((r.approved_at at time zone 'Asia/Kolkata')::date, hr.today()))
       and not exists (select 1 from hr.salary_hold h2 where h2.org_id = s.org_id and h2.employee_id = s.employee_id and h2.released_on is null and h2.from_month <= s.month))
  select count(*) filter (where has_bank and not made), coalesce(sum(net_pay) filter (where has_bank and not made), 0),
         count(*) filter (where has_bank and recent), count(*) filter (where not has_bank and not made)
    into v_n, v_total, v_recent, v_nobank from c;
  return jsonb_build_object('waiting', v_n, 'total', v_total, 'made_recently', v_recent, 'without_bank', v_nobank);
end $$;
revoke all on function hr.held_payout_status(uuid) from public, anon;
grant execute on function hr.held_payout_status(uuid) to authenticated;

-- ============================================================ 5. demo: claims, advance, loan, resignation, letters
-- A: claims and the benchmark rate, before the paid run (the first claim is paid in it)
select pg_temp.patch_fn('hr.demo_rebuild()',
  $q$  perform hr._demo_as(u_pay);
  run2 := hr.create_run(o, m2, null, 'Regular monthly run');$q$,
  $q$  -- 0289 demo extras A: expense claims (one approved and paid with the run of the month before last, one waiting) and the loan benchmark rate
  perform hr._demo_as(u_head);
  perform hr.save_flow_setting(o, '{"loan_benchmark_rate": 9.5, "claim_review_above": 25000}'::jsonb);
  perform hr.seed_claim_defaults(o);
  perform hr._demo_as(null);
  update hr.claim_type set needs_receipt = false where org_id = o;      -- the demo has no receipt files
  declare v_c1 bigint; v_c2 bigint; v_t bigint;
  begin
    select id into v_t from hr.claim_type where org_id = o and code = 'TRAINING';
    perform hr._demo_as(u_tea);
    v_c1 := hr.save_claim(o, null, 'Books and kits for the Class 8 science fair', jsonb_build_array(
      jsonb_build_object('type_id', v_t, 'spent_on', (m2 + 9)::text, 'description', 'Reference books', 'amount', 1850),
      jsonb_build_object('type_id', v_t, 'spent_on', (m2 + 9)::text, 'description', 'Model-making kits', 'amount', 1200)));
    perform hr.submit_claim(v_c1);
    perform hr._demo_as(u_mgr);
    perform hr.decide_claim(v_c1, true, 'Approved, for the science fair');
    perform hr._demo_as(u_pay);
    perform hr.queue_claims(o, array[v_c1], m2);
    select id into v_t from hr.claim_type where org_id = o and code = 'TRAVEL';
    perform hr._demo_as(u_mgr);
    v_c2 := hr.save_claim(o, null, 'Travel to the district education office', jsonb_build_array(
      jsonb_build_object('type_id', v_t, 'spent_on', (today - 4)::text, 'description', 'Cab to the district office and back', 'amount', 940),
      jsonb_build_object('type_id', v_t, 'spent_on', (today - 4)::text, 'description', 'Parking', 'amount', 120)));
    perform hr.submit_claim(v_c2);
    perform hr._demo_as(null);
  end;
  perform hr._demo_as(u_pay);
  run2 := hr.create_run(o, m2, null, 'Regular monthly run');$q$,
  '-- 0289 demo extras A');
-- B: a salary advance with three instalments and a concessional loan, before last month's run is calculated
select pg_temp.patch_fn('hr.demo_rebuild()',
  $q$  run1 := hr.create_run(o, m1, null, 'Regular monthly run');$q$,
  $q$  -- 0289 demo extras B: a salary advance (three instalments) and a concessional loan (interest below the benchmark: a perquisite on the payslip)
  declare v_l1 bigint; v_l2 bigint;
  begin
    perform hr._demo_as(u_pay);
    v_l1 := hr.request_loan(o, (select id from _demo_e where code = 'E011'), 'advance', 30000, 3, 'Medical expense in the family');
    v_l2 := hr.request_loan(o, (select id from _demo_e where code = 'E013'), 'loan', 60000, 24, 'Two-wheeler purchase');
    perform hr._demo_as(u_head);
    perform hr.sanction_loan(v_l1, 0, 3, 'reducing', m1, today - 3, 'Recovered over three months');
    perform hr.sanction_loan(v_l2, 4, 24, 'reducing', m1, today - 3, 'Staff loan at 4 percent');
    perform hr._demo_as(u_pay);
  end;
  run1 := hr.create_run(o, m1, null, 'Regular monthly run');$q$,
  '-- 0289 demo extras B');
-- C: a resignation in notice with part of the clearance done, and letters
select pg_temp.patch_fn('hr.demo_rebuild()',
  $q$  perform hr._demo_as(u_head);
  perform hr.seed_recruit_defaults(o);$q$,
  $q$  -- 0289 demo extras C: a teacher on notice (clearance half done) and issued letters
  declare v_s bigint; v_i record; v_n integer := 0; v_t record;
  begin
    perform hr._demo_as(u_head);
    v_s := hr.start_separation((select id from _demo_e where code = 'E015'), 'resignation', today - 12, today + 45, 'Relocating to another city with family');
    for v_i in select i.id, i.department from hr.clearance_item i where i.separation_id = v_s order by i.sort, i.id loop
      v_n := v_n + 1;
      exit when v_n > 2;
      perform hr.clear_item(v_i.id, 'cleared', 0, 'Done');
    end loop;
    if not exists (select 1 from hr.letter_template where org_id = o and kind in ('appointment', 'confirmation')) then
      perform hr.seed_letter_templates(o);
    end if;
    for v_t in select t.id, t.kind, c.code from (values ('appointment', 'E017'), ('appointment', 'E018'), ('confirmation', 'E014')) c (kind, code)
               join hr.letter_template t on t.org_id = o and t.kind = c.kind and t.active loop
      perform hr.issue_letter((select id from _demo_e where code = v_t.code), v_t.id, '{}'::jsonb, today - 20);
    end loop;
    perform hr._demo_as(null);
  end;
  perform hr._demo_as(u_head);
  perform hr.seed_recruit_defaults(o);$q$,
  '-- 0289 demo extras C');

notify pgrst, 'reload schema';
commit;
