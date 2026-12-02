-- Self-test for 0643 (past-month voucher cancel needs approval, year-close blockers for depreciation, pay-link excess kept).
-- Finance demo trust books. Rolled-back dry run; raises on failure.
do $$
declare v_org uuid := '904816c0-1f29-406b-8643-3d6dec22bf3c'; v_acc uuid; v_vid bigint; v_res text; v_fy text; v_n int; l fin.pay_link;
begin
  select user_id into v_acc from fin.role_grant where org_id = v_org and role = 'accountant' limit 1;
  if v_acc is null then raise exception 'FAIL setup'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_acc, 'role', 'authenticated')::text, true);
  -- 1. defaults: voucher_cancel needs approval, journal does not
  if not (select needed from fin._approval_rule(gen_random_uuid(), 'voucher_cancel', 10)) then raise exception 'FAIL cancel default'; end if;
  if (select needed from fin._approval_rule(gen_random_uuid(), 'journal', 10)) then raise exception 'FAIL journal default changed'; end if;
  -- a posted voucher from an earlier month in an open period: cancel asks for approval
  select v.id into v_vid from fin.voucher v where v.org_id = v_org and v.status = 'posted' and v.kind in ('journal', 'receipt', 'payment')
    and v.date < date_trunc('month', fin.today())::date
    and not exists (select 1 from fin.period p where p.org_id = v_org and p.month = date_trunc('month', v.date)::date and p.status <> 'open')
    and (select books_locked_until from fin.settings where org_id = v_org) is distinct from greatest(v.date, (select books_locked_until from fin.settings where org_id = v_org))
    and not exists (select 1 from fin.allocation a where a.against_id = v.id)
    and not exists (select 1 from fin.approval ap where ap.org_id = v_org and ap.ref = 'cancel:' || v.id)
    order by v.date desc limit 1;
  if v_vid is null then raise exception 'FAIL setup: no past-month voucher'; end if;
  if true then
    v_res := fin.cancel_voucher(v_vid);
    if coalesce(v_res, '') not like 'pending:%' then raise exception 'FAIL past-month cancel not held: %', v_res; end if;
  end if;
  -- 2. year close lists missing depreciation when active assets exist and no run covers 31 March
  v_fy := fin.fy(fin.today());
  if exists (select 1 from fin.asset a where a.org_id = v_org and a.status = 'active' and a.in_use_from <= (fin.fy_start(v_fy) + interval '1 year')::date - 1)
     and not exists (select 1 from fin.asset_run r where r.org_id = v_org and r.status = 'posted' and r.as_of >= (fin.fy_start(v_fy) + interval '1 year')::date - 1) then
    select count(*) into v_n from fin.year_close_blockers(v_org, v_fy) b where b.blocker = 'depreciation not run';
    if v_n <> 1 then raise exception 'FAIL depreciation blocker missing'; end if;
  end if;
  -- 3. pay link paid more than its amount keeps the full amount
  perform set_config('request.jwt.claims', '', true);
  select * into l from fin.pay_link where org_id = v_org and status in ('created', 'partially_paid') limit 1;
  if l.id is not null then
    perform fin._pay_link_apply(l, 'paid', ((l.amount + 50) * 100)::bigint, 'pay_QA');
    if (select paid_amount from fin.pay_link where id = l.id) <> l.amount + 50 then raise exception 'FAIL excess dropped'; end if;
  end if;
  raise notice 'test-0643 OK (voucher %, link %)', v_vid, l.id;
end $$;
