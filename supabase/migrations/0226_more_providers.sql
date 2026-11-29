-- More ready-made providers.
--   Payments: CCAvenue and HDFC SmartGateway can be switched on (each needs its public keys saved, besides its
--   secret in the vault).
--   Messages: MSG91 (SMS with DLT template ids), Twilio (SMS and WhatsApp) and the WhatsApp Cloud API (Meta) can be
--   chosen per channel, with their settings checked here as the http and ses ones are.
begin;
create or replace function public.set_active_gateway(p_gateway bigint, p_connected text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); g public.payment_gateway; d record;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office or the finance head can change payment settings'; end if;
  if p_gateway is not null then
    select * into g from public.payment_gateway where id = p_gateway and school_id = v_school;
    if g.id is null then raise exception 'Unknown gateway'; end if;
    if g.provider not in ('test', 'razorpay', 'payu', 'cashfree', 'easebuzz', 'ccavenue', 'hdfc') then raise exception 'This gateway is not connected yet'; end if;
    if g.provider <> 'test' and g.secret_id is null then raise exception 'Save the gateway keys first'; end if;
    if g.provider = 'razorpay' and coalesce(g.config ->> 'key_id', '') = '' then raise exception 'Save the gateway keys first'; end if;
    if g.provider in ('payu', 'easebuzz') and coalesce(g.config ->> 'key', '') = '' then raise exception 'Save the gateway keys first'; end if;
    if g.provider = 'cashfree' and coalesce(g.config ->> 'app_id', '') = '' then raise exception 'Save the gateway keys first'; end if;
    if g.provider = 'ccavenue' and (coalesce(g.config ->> 'merchant_id', '') = '' or coalesce(g.config ->> 'access_code', '') = '') then raise exception 'Save the gateway keys first'; end if;
    if g.provider = 'hdfc' and (coalesce(g.config ->> 'merchant_id', '') = '' or coalesce(g.config ->> 'reseller_id', '') = '') then raise exception 'Save the gateway keys first'; end if;
    if g.mode = 'test' and not coalesce((select is_sample from public.school where id = v_school), false) then
      raise exception 'Test mode is for trying the gateway out: switch on the live gateway for parents';
    end if;
    if g.mode = 'live' then
      select * into d from public.policy_details(v_school);
      if coalesce(d.address, '') = '' or (coalesce(d.phone, '') = '' and coalesce(d.email, '') = '') then
        raise exception 'Fill the gateway application first (address and phone or email): your policy pages show them';
      end if;
    end if;
  end if;
  update public.payment_gateway set active = false, updated_at = now() where school_id = v_school and active and id is distinct from p_gateway;
  if p_gateway is not null then update public.payment_gateway set active = true, updated_at = now() where id = p_gateway; end if;
end $$;
revoke all on function public.set_active_gateway(bigint, text[]) from public, anon;
grant execute on function public.set_active_gateway(bigint, text[]) to authenticated;

-- the providers a channel may use
do $$ declare c record; begin
  for c in select con.conname from pg_constraint con join pg_class t on t.oid = con.conrelid join pg_namespace n on n.oid = t.relnamespace
           where n.nspname = 'public' and t.relname = 'notification_setting' and con.contype = 'c' and pg_get_constraintdef(con.oid) ilike '%provider%' loop
    execute format('alter table public.notification_setting drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.notification_setting add constraint notification_setting_provider_check
  check (provider in ('off', 'log', 'http', 'ses', 'msg91', 'twilio', 'meta_wa'));

create or replace function public.check_notification_setting() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not (new.channel = 'email' and new.provider in ('off', 'log', 'ses')
       or new.channel = 'sms' and new.provider in ('off', 'log', 'http', 'msg91', 'twilio')
       or new.channel = 'whatsapp' and new.provider in ('off', 'log', 'http', 'meta_wa', 'twilio')) then
    raise exception 'That provider is not available for %', new.channel;
  end if;
  if new.provider = 'http' and coalesce(new.config ->> 'url', '') !~ '^https://[^\s/]+' then
    raise exception 'The provider address must start with https://';
  end if;
  if new.provider = 'ses' and (coalesce(new.config ->> 'region', '') !~ '^[a-z]{2}-[a-z]+-\d$' or coalesce(new.config ->> 'from', '') !~ '@') then
    raise exception 'Amazon SES needs a region and a from address';
  end if;
  if new.provider = 'msg91' and coalesce(new.config ->> 'sender', '') !~ '^[A-Za-z0-9]{6}$' then
    raise exception 'MSG91 needs the 6-character sender id approved on DLT';
  end if;
  if new.provider = 'twilio' and (coalesce(new.config ->> 'account_sid', '') !~ '^AC[0-9a-f]{32}$' or coalesce(new.config ->> 'from', '') !~ '^(\+\d{8,15}|MG[0-9a-f]{32})$') then
    raise exception 'Twilio needs the account SID and a sending number or Messaging Service id';
  end if;
  if new.provider = 'meta_wa' and coalesce(new.config ->> 'phone_number_id', '') !~ '^\d{5,25}$' then
    raise exception 'The WhatsApp Cloud API needs the phone number id';
  end if;
  if octet_length(new.config::text) > 6000 then raise exception 'Settings are too long'; end if;
  return new;
end $$;
commit;
notify pgrst, 'reload schema';
