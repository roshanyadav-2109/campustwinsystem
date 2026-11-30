-- Eternity Finance review fixes, part 3 (0339c): TDS threshold arithmetic (H5). Body is the LIVE fin._tds_calc, changed in two places.
-- 1. Earlier payments that were below the threshold (reason 'Y', no tax) are added to the tax base once, by the payment that takes the
--    year over the yearly limit (not by one payment over the single-payment limit). They used to be added again to every later payment of the year (a 10,000 bill taxed on 39,000). They count as "caught up"
--    when a later deduction of the same party, section and year has a tax base above its own amount (it took them in). Worked out from the rows, not stored: cancelling
--    that deduction puts them back by itself.
-- 2. A deduction recorded without a bill (voucher_id null, as from "deduct on a payment") was dropped from the earlier-payments total
--    whenever p_exclude was null, because null is distinct from null is false. Now `p_exclude is null or ...`.
begin;
CREATE OR REPLACE FUNCTION fin._tds_calc(p_org uuid, p_party bigint, p_code text, p_date date, p_base numeric, p_exclude bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  rr fin.tds_rate_ref; pt fin.party_tax; tp fin.tax_profile; v_code text := p_code; v_pan text; v_valid boolean;
  v_rate numeric; v_prior numeric; v_prior_untaxed numeric; v_cross boolean; v_taxbase numeric := p_base; v_reason text; v_cert text; v_tds numeric;
  v_why text := ''; v_ty smallint := fin.tds_ty(p_date);
begin
  select * into pt from fin.party_tax where org_id = p_org and party_id = p_party;
  v_pan := upper(coalesce(pt.pan, ''));
  v_valid := v_pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$';
  if v_code in ('1023', '1024') then v_code := case when v_valid and fin._pan_ind(v_pan) then '1023' else '1024' end; end if;
  select * into rr from fin.tds_rate_ref where section_code = v_code and valid_from <= p_date and (valid_to is null or p_date <= valid_to)
   order by valid_from desc limit 1;
  if not found then raise exception 'No TDS rate is set for section code % on %', v_code, to_char(p_date, 'DD Mon YYYY'); end if;
  select * into tp from fin.tax_profile where org_id = p_org;
  if rr.min_prev_turnover is not null and coalesce(tp.prev_fy_turnover, 0) <= rr.min_prev_turnover then
    return jsonb_build_object('section_code', v_code, 'rate', 0, 'tds', 0, 'tax_base', 0, 'reason', null, 'why', 'Not applicable: the payer''s turnover in the year before is not above the limit', 'applies', false,
      'prior', 0, 'pan', nullif(v_pan, ''), 'rate_verified', rr.verified);
  end if;
  select coalesce(sum(d.amount_paid), 0),
         coalesce(sum(d.amount_paid) filter (where d.tds_amount = 0 and d.reason = 'Y' and d.id > coalesce(
           (select max(t2.id) from fin.tds_deduction t2
             where t2.org_id = p_org and t2.party_id = p_party and t2.section_code = v_code and t2.tax_year = v_ty and t2.status = 'deducted'
               and t2.tax_base > t2.amount_paid and (p_exclude is null or t2.voucher_id is distinct from p_exclude)), 0)), 0)
    into v_prior, v_prior_untaxed
    from fin.tds_deduction d where d.org_id = p_org and d.party_id = p_party and d.section_code = v_code and d.tax_year = v_ty and d.status = 'deducted'
     and (p_exclude is null or d.voucher_id is distinct from p_exclude);
  v_cross := (rr.threshold_single is null and rr.threshold_year is null)
          or (rr.threshold_single is not null and p_base > rr.threshold_single)
          or (rr.threshold_year is not null and v_prior + p_base > rr.threshold_year);
  v_rate := rr.rate;
  if pt.no_deduction_until is not null and pt.no_deduction_until >= p_date then
    return jsonb_build_object('section_code', v_code, 'rate', 0, 'tds', 0, 'tax_base', 0, 'reason', 'B', 'why', 'No deduction: declaration under section 393(6) valid to ' || to_char(pt.no_deduction_until, 'DD Mon YYYY'), 'applies', true,
      'prior', v_prior, 'pan', nullif(v_pan, ''), 'rate_verified', rr.verified);
  end if;
  if not v_cross then
    return jsonb_build_object('section_code', v_code, 'rate', 0, 'tds', 0, 'tax_base', 0, 'reason', 'Y', 'why', 'Below the threshold: no tax yet (earlier payments Rs ' || v_prior || ')', 'applies', true,
      'prior', v_prior, 'pan', nullif(v_pan, ''), 'rate_verified', rr.verified);
  end if;
  if not v_valid then
    v_rate := greatest(rr.rate, rr.rate_no_pan); v_reason := 'C'; v_why := 'No valid PAN: higher rate (section 397(2)). ';
  elsif pt.lower_cert_no is not null and pt.lower_rate is not null and (pt.lower_from is null or pt.lower_from <= p_date) and (pt.lower_to is null or p_date <= pt.lower_to)
        and (pt.lower_limit is null or v_prior + p_base <= pt.lower_limit) then
    v_rate := pt.lower_rate; v_reason := 'A'; v_cert := pt.lower_cert_no; v_why := 'Lower deduction under certificate ' || pt.lower_cert_no || '. ';
  end if;
  -- earlier small payments are pulled in only when the payments of the year have crossed the yearly limit; a single payment over the
  -- single-payment limit is taxed on its own
  v_taxbase := p_base + case when rr.threshold_year is not null and v_prior + p_base > rr.threshold_year then v_prior_untaxed else 0 end;
  if v_taxbase > p_base then v_why := v_why || 'Includes Rs ' || (v_taxbase - p_base) || ' paid earlier below the threshold. '; end if;
  v_tds := round(v_taxbase * v_rate / 100);
  return jsonb_build_object('section_code', v_code, 'rate', v_rate, 'tds', v_tds, 'tax_base', v_taxbase, 'reason', v_reason, 'cert', v_cert,
    'why', v_why || 'Rate ' || v_rate || '% on Rs ' || v_taxbase, 'applies', true, 'prior', v_prior, 'pan', nullif(v_pan, ''), 'rate_verified', rr.verified);
end $function$;

commit;
