-- 0381: (1) HR payout temp-table updates lacked WHERE (pg-safeupdate rejects them from the app: Pay salaries would fail). (2) Alumni permission helpers were executable by anon.

CREATE OR REPLACE FUNCTION hr.payout_svc_next(p_run bigint, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r hr.payroll_run; v_key text; v_out jsonb;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or r.status <> 'approved' then return '[]'::jsonb; end if;
  v_key := hr._org_key(r.org_id);
  drop table if exists pg_temp._pn;
  create temp table _pn on commit drop as
  with pick as (
    select o.id from hr.payout o where o.run_id = p_run and o.status = 'queued' and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
     order by o.id limit greatest(1, least(coalesce(p_limit, 10), 50)) for update skip locked)
  select o.id, o.idem_key, o.amount, o.mode, o.provider, o.provider_mode, o.payslip_id, e.code,
         hr._bank_name(coalesce(nullif(pr.account_holder, ''), sl.snapshot ->> 'name')) as holder,
         regexp_replace(upper(extensions.pgp_sym_decrypt(x.bank_account_enc, v_key)), '[\s-]', '', 'g') as acct,
         regexp_replace(upper(extensions.pgp_sym_decrypt(x.ifsc_enc, v_key)), '\s', '', 'g') as ifsc
    from pick join hr.payout o on o.id = pick.id join hr.payslip sl on sl.id = o.payslip_id join hr.employee e on e.id = o.employee_id
    left join hr.employee_secret x on x.employee_id = o.employee_id and x.bank_account_enc is not null and x.ifsc_enc is not null
    left join hr.employee_private pr on pr.employee_id = o.employee_id;
  alter table pg_temp._pn add column issue text;
  update pg_temp._pn set issue = case when acct is null then 'No bank details' else hr._bank_issue(holder, acct, ifsc, amount) end where true;
  update hr.payout o set status = 'failed', reason = n.issue, updated_at = now() from pg_temp._pn n where o.id = n.id and n.issue is not null;
  update hr.payout o set claimed_at = now(), updated_at = now() from pg_temp._pn n where o.id = n.id and n.issue is null;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'ref', idem_key, 'name', holder, 'account', acct, 'ifsc', ifsc, 'amount', amount, 'mode', mode,
           'code', code, 'month', to_char(r.month, 'Mon YYYY'), 'provider', provider, 'provider_mode', provider_mode) order by id), '[]'::jsonb) into v_out from pg_temp._pn where issue is null;
  return v_out;
end $function$
;

CREATE OR REPLACE FUNCTION hr.payout_start(p_run bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r hr.payroll_run; s hr.payout_setting; v_key text; v_made integer; v_skipped jsonb;
begin
  r := hr._payout_gate(p_run);
  select * into s from hr.payout_setting where org_id = r.org_id;
  v_key := hr._org_key(r.org_id);
  drop table if exists pg_temp._po;
  create temp table _po on commit drop as
  select sl.id as sid, sl.employee_id as eid, sl.snapshot ->> 'code' as code, sl.snapshot ->> 'name' as nm, sl.net_pay as amt,
         hr._bank_name(coalesce(nullif(pr.account_holder, ''), sl.snapshot ->> 'name')) as holder,
         regexp_replace(upper(extensions.pgp_sym_decrypt(x.bank_account_enc, v_key)), '[\s-]', '', 'g') as acct,
         regexp_replace(upper(extensions.pgp_sym_decrypt(x.ifsc_enc, v_key)), '\s', '', 'g') as ifsc,
         hr._slip_held(sl.id) as held, true as has_bank
    from hr.payslip sl
    left join hr.employee_secret x on x.employee_id = sl.employee_id and x.bank_account_enc is not null and x.ifsc_enc is not null
    left join hr.employee_private pr on pr.employee_id = sl.employee_id
   where sl.run_id = p_run and sl.net_pay > 0 and sl.currency = 'INR'
     and not exists (select 1 from hr.payout o where o.payslip_id = sl.id);
  alter table pg_temp._po add column issue text;
  update pg_temp._po set issue = case when held then 'Salary on hold' when acct is null then 'No bank details' else hr._bank_issue(holder, acct, ifsc, amt) end where true;
  with ins as (
    insert into hr.payout (org_id, run_id, payslip_id, employee_id, attempt, amount, mode, provider, provider_mode, idem_key, created_by)
    select r.org_id, p_run, sid, eid, 1, amt, hr._bank_mode(amt, ifsc, null), s.provider, s.mode, 'ETH' || sid || 'A1', auth.uid()
      from pg_temp._po where issue is null
    returning 1)
  select count(*) into v_made from ins;
  select coalesce(jsonb_agg(jsonb_build_object('code', code, 'name', nm, 'reason', issue) order by code), '[]'::jsonb) into v_skipped from pg_temp._po where issue is not null;
  -- amounts are not written to the log (counts only)
  perform hr.log_event(r.org_id, 'change', 'pay_started', 'payroll_run', p_run::text, to_char(r.month, 'Mon YYYY'),
    null, jsonb_build_object('queued', v_made, 'left_out', jsonb_array_length(v_skipped), 'provider', s.provider, 'mode', s.mode));
  return jsonb_build_object('queued', v_made, 'left_out', v_skipped, 'provider', s.provider, 'mode', s.mode);
end $function$
;

revoke execute on function alum._money(uuid), alum._office(uuid), alum._member_rw(uuid), alum._member_ro(uuid, integer), alum._member_scope(uuid, bigint) from public, anon;
grant execute on function alum._money(uuid), alum._office(uuid), alum._member_rw(uuid), alum._member_ro(uuid, integer), alum._member_scope(uuid, bigint) to authenticated, service_role;
