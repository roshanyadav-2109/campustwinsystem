-- 11 Eternity Finance: (A) the campus's Finance books are started (the Finance head's own "start the books" step, from 1 Apr 2025), the fees
-- link is switched on for the QA account, existing invoices and payments go through the link and are processed here for this campus only,
-- with the link's own handlers; (B) scholarship schemes, applications, decisions, fee credits / payouts and next year's renewal list (0983).
-- Run order: after 06-fees.sql. Nothing is mailed.
create temp table _fn on commit drop as
select q.id school_id, q.slug, q.higher,
       core.account_of_org((select org_id from public.school where id = q.id)) acc,
       core.campus_org_pref(core.account_of_org((select org_id from public.school where id = q.id)), 'finance', q.id) org
  from qa_s q;
do $$ declare r record; begin
  select * into r from _fn;
  if r.org is null or r.acc is distinct from 'a3e302b1-f20f-4dd0-994f-087ec2e9481a'::uuid
     or not exists (select 1 from core.organisation o where o.id = r.org and o.account_id = r.acc) or not fin.subscribed(r.org) then
    raise exception 'QA finance fill: no Finance organisation of the QA account routed for this campus, refusing';
  end if;
end $$;
create temp table _fh on commit drop as
select g.user_id from fin.role_grant g, _fn f where g.org_id = f.org and g.role = 'finance_head' order by (g.user_id = '9300edac-e6f5-4fe1-98f3-80cd2b7f0ff6') desc, g.user_id limit 1;
do $$ begin
  if not exists (select 1 from _fh) then raise exception 'QA finance fill: no Finance head for this campus'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', (select user_id from _fh), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', (select user_id::text from _fh), true);
end $$;

-- (A1) start the books (once)
do $$ declare f record; r jsonb;
begin
  select * into f from _fn;
  if exists (select 1 from fin.basic_org b where b.org_id = f.org and b.books_started_on is null) then
    r := fin.fee_books_start(f.org, date '2025-04-01', null);
    raise notice 'books started: %', r;
  end if;
end $$;

-- (A2) fees link on for the QA account, send existing invoices and payments, process this campus's events with the link's handlers
insert into core.link_setting (account_id, link_key, enabled, settings, updated_at)
select f.acc, 'campustwin_finance_fees', true, '{}'::jsonb, now() from _fn f
on conflict (account_id, link_key) do update set enabled = true, updated_at = now() where not core.link_setting.enabled;
-- events an earlier pass skipped only because the books were not started are opened again
update core.link_event e set status = 'pending', next_try = now(), done_at = null
  from core.link_delivery d, _fn f
 where d.event_id = e.id and e.account_id = f.acc and e.school_id = f.school_id and e.kind like 'fee.%' and d.result ->> 'skipped' = 'no Finance books';
delete from core.link_delivery d using core.link_event e, _fn f
 where d.event_id = e.id and e.account_id = f.acc and e.school_id = f.school_id and e.kind like 'fee.%' and d.result ->> 'skipped' = 'no Finance books';
do $$ declare f record; e core.link_event; h core.link_handler; v_res jsonb; n int := 0; r jsonb;
begin
  select * into f from _fn;
  r := fees.link_backfill(f.school_id, date '2020-01-01', 2000);
  raise notice 'fee events sent: %', r;
  for e in select * from core.link_event x where x.account_id = f.acc and x.school_id = f.school_id and x.status = 'pending'
              and x.kind in ('fee.invoice_changed', 'fee.paid', 'fee.application_paid', 'fee.cheque_cleared', 'students.fin_sync')
            order by x.id loop
    for h in select * from core.link_handler x where x.event_kind = e.kind and x.active
               and not exists (select 1 from core.link_delivery d where d.event_id = e.id and d.handler_id = x.id and d.status = 'done') order by x.id loop
      execute format('select %I.%I($1)', h.handler_schema, h.handler_name) into v_res using e;   -- any failure rolls this campus back
      if v_res ? 'skipped' and e.kind like 'fee.%' then raise exception 'fee event % skipped: %', e.id, v_res ->> 'skipped'; end if;
      insert into core.link_delivery (event_id, handler_id, status, attempts, result, done_at) values (e.id, h.id, 'done', 1, v_res, now())
      on conflict (event_id, handler_id) do update set status = 'done', attempts = core.link_delivery.attempts + 1, result = excluded.result, last_error = null, last_at = now(), done_at = now();
    end loop;
    update core.link_event set status = 'done', attempts = attempts + 1, last_error = null, done_at = now() where id = e.id;
    n := n + 1;
  end loop;
  raise notice 'fee events processed: %', n;
end $$;

-- (B) scholarships, as the campus Finance head
do $$ declare f record; v_s bigint; sc record; v_app bigint; p record; n int; v_demand bigint; v_acc bigint; r jsonb; v_new bigint; i int := 0;
begin
  select * into f from _fn;
  if exists (select 1 from fin.scholarship_scheme where org_id = f.org) then raise notice 'scholarship schemes already there'; return; end if;
  for sc in select * from (values
    ('Vidyanidhi Merit Scholarship', 'merit', 'percent', 25, 6, 150000, 'Top performers of the last year with 85 per cent or more.', 12, 4, 2, 2),
    ('Need-based Fee Bursary', 'need', 'amount', 15000, 10, 150000, 'Family income below Rs 3 lakh a year. Income certificate needed.', 9, 3, 1, 2),
    ('Sports Excellence Award', 'sports', 'amount', 10000, 4, 40000, 'State or national level players. Certificate of participation needed.', 5, 2, 1, 1),
    ('State Post-matric Scholarship (government)', 'government', 'amount', 12000, null, null, 'Government scheme: applications are forwarded to the portal.', 4, 0, 0, 1)) x(nm, kd, ak, amt, seats, fund, el, n_app, n_ok, n_short, n_rej) loop
    v_s := fin.scholarship_scheme_save(f.org, jsonb_build_object('name', sc.nm, 'kind', sc.kd, 'fy', '2026-27', 'amount_kind', sc.ak, 'amount', sc.amt, 'seats', sc.seats, 'fund_total', sc.fund,
             'eligibility', sc.el, 'docs_required', case sc.kd when 'need' then jsonb_build_array('Income certificate', 'Mark sheet') when 'sports' then jsonb_build_array('Participation certificate') else jsonb_build_array('Mark sheet') end,
             'opens_on', '2026-06-15', 'closes_on', '2027-01-31'));
    perform fin.scholarship_scheme_status(f.org, v_s, 'open');
    if sc.kd = 'merit' then update fin.scholarship_scheme set renewal = 'year', min_attendance = 75, max_backlogs = 1, min_cgpa = 6.0 where id = v_s; end if;
    i := 0;
    for p in select y.id, y.name from fin.payer y where y.org_id = f.org and y.status = 'active'
              order by pg_temp.hz(y.id::text || sc.nm, 100000) limit sc.n_app loop
      i := i + 1;
      begin
        v_app := fin.scholarship_enter(f.org, v_s, jsonb_build_object('payer_id', p.id), 'I request the scholarship. My family will find it a great support.', 'Documents attached with the form.');
        if i <= sc.n_ok then
          perform fin.scholarship_decide(f.org, v_app, 'approved', null, case when sc.ak = 'percent' then 12500 else sc.amt end, true);
        elsif i <= sc.n_ok + sc.n_short then perform fin.scholarship_decide(f.org, v_app, 'shortlisted', null, null, null);
        elsif i <= sc.n_ok + sc.n_short + sc.n_rej then perform fin.scholarship_decide(f.org, v_app, 'rejected', 'Documents are incomplete or the criteria are not met.', null, false);
        end if;
      exception when others then raise notice 'scholarship application skipped (%): %', sc.nm, sqlerrm; end;
    end loop;
  end loop;
  -- disbursements: fee credit against an open demand when the student has one, else a bank payout
  select a.id into v_acc from fin.account a where a.org_id = f.org and a.account_type = 'bank' and a.active and not a.is_group order by a.id limit 1;
  n := 0;
  for p in select ap.id, ap.awarded, ap.payer_id, ap.scheme_id from fin.scholarship_application ap where ap.org_id = f.org and ap.status = 'approved' order by ap.id loop
    n := n + 1; exit when n > 6;
    begin
      select d.id into v_demand from fin.fee_demand d where d.org_id = f.org and d.payer_id = p.payer_id and d.status = 'open' and d.net - d.paid >= 1000 order by d.id limit 1;
      if v_demand is not null and n % 2 = 1 then
        r := fin.scholarship_disburse(f.org, p.id, 'fee_credit', least(p.awarded, 1000 * (1 + n)), v_demand, null, null, null, 'Credited to the fee bill');
      else
        r := fin.scholarship_disburse(f.org, p.id, 'paid_out', round(p.awarded / 2, 2), null, v_acc, 'NEFT' || lpad((410000 + n * 37)::text, 8, '0'), date '2026-11-20' + n, 'First half paid by transfer');
      end if;
    exception when others then raise notice 'disbursement skipped: %', sqlerrm; end;
  end loop;
  -- next year's scheme with the renewal list for this year's approved students (0983)
  select id into v_s from fin.scholarship_scheme where org_id = f.org and name = 'Vidyanidhi Merit Scholarship' and fy = '2026-27';
  if v_s is not null then r := fin.scholarship_renew(f.org, v_s, '2027-28', null); raise notice 'renewals: %', r; end if;
end $$;

update comms.notification_outbox set processed_at = now(), sent = 0, error = 'qa-fill: seeded data, not sent' where school_id = pg_temp.qa_id() and processed_at is null;
