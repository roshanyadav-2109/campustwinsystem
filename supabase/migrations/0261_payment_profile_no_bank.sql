-- =============================================================================
-- 0261: CampusTwin no longer asks for or keeps the institution's PAN, bank
-- account, IFSC or expected monthly collection. The policy pages never used
-- them, and the payment gateway collects them itself during its own sign-up.
-- What is already saved is wiped (including the vault secret).
-- save_payment_profile is rebased on 0196 without those parts; the two old
-- parameters are kept (and ignored) so existing callers don't break.
-- =============================================================================
do $$ declare r record; begin
  for r in select secret_id from public.payment_profile where secret_id is not null loop
    delete from vault.secrets where id = r.secret_id;
  end loop;
end $$;
update public.payment_profile set pan_last4 = null, bank_last4 = null, bank_holder = null, bank_ifsc = null,
  expected_monthly = null, secret_id = null;

create or replace function public.save_payment_profile(p jsonb, p_pan text default null, p_bank_account text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office or the finance head can change payment settings'; end if;
  insert into public.payment_profile (school_id) values (v_school) on conflict (school_id) do nothing;
  update public.payment_profile set
    legal_name = nullif(trim(p ->> 'legal_name'), ''), entity_type = nullif(p ->> 'entity_type', ''), registration_no = nullif(trim(p ->> 'registration_no'), ''),
    gstin = nullif(upper(trim(p ->> 'gstin')), ''), contact_name = nullif(trim(p ->> 'contact_name'), ''), contact_phone = nullif(trim(p ->> 'contact_phone'), ''),
    contact_email = nullif(lower(trim(p ->> 'contact_email')), ''), address = nullif(trim(p ->> 'address'), ''),
    admission_refundable = coalesce((p ->> 'admission_refundable')::boolean, false), refund_days = coalesce(nullif(p ->> 'refund_days', '')::int, 15),
    hostel_rule = nullif(trim(p ->> 'hostel_rule'), ''), transport_rule = nullif(trim(p ->> 'transport_rule'), ''), extra_terms = nullif(trim(p ->> 'extra_terms'), ''),
    grievance_name = nullif(trim(p ->> 'grievance_name'), ''), updated_at = now()
  where school_id = v_school;
  insert into public.payment_event (school_id, kind, detail) values (v_school, 'profile_changed', jsonb_build_object('by', app.my_staff_id()));
end $$;
revoke all on function public.save_payment_profile(jsonb, text, text) from public, anon;
grant execute on function public.save_payment_profile(jsonb, text, text) to authenticated;
comment on column public.payment_profile.pan_last4 is 'Not used since 0261 (the gateway collects PAN itself).';
comment on column public.payment_profile.bank_last4 is 'Not used since 0261 (the gateway collects bank details itself).';
