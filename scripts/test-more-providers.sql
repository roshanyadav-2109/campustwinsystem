-- Self-test for 0226 on Greenfield (8): the office can choose MSG91 for SMS and the WhatsApp Cloud API for WhatsApp
-- (bad settings refused, a provider on the wrong channel refused); a CCAvenue gateway with its keys can be switched
-- on in test mode at a sample institution, and refused without its access code. Rolled back.
begin;
do $$ declare ou uuid := gen_random_uuid(); v_of bigint; v_g bigint; ok boolean;
begin
  insert into auth.users (id, email, aud, role) values (ou, 'qa-mp-o@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Office', 'qa-mp-o@example.com', 'office') returning id into v_of;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Office', 8, v_of);
  delete from public.notification_setting where school_id = 8 and channel in ('sms', 'whatsapp');
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into public.notification_setting (channel, provider, config) values ('sms', 'msg91', '{"sender": "SCHOOL", "route": "4"}');
  ok := false; begin update public.notification_setting set config = '{"sender": "SCH"}' where channel = 'sms'; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a bad MSG91 sender id was saved'; end if;
  insert into public.notification_setting (channel, provider, config) values ('whatsapp', 'meta_wa', '{"phone_number_id": "106540352242922", "language": "en"}');
  ok := false; begin update public.notification_setting set provider = 'msg91' where channel = 'whatsapp'; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL MSG91 accepted for WhatsApp'; end if;
  update public.notification_setting set provider = 'twilio', config = jsonb_build_object('account_sid', 'AC' || repeat('0', 32), 'from', '+14155238886') where channel = 'whatsapp';
  reset role;
  if (select provider from public.notification_setting where school_id = 8 and channel = 'whatsapp') <> 'twilio' then raise exception 'FAIL Twilio WhatsApp not saved'; end if;

  -- a CCAvenue gateway in test mode
  insert into public.payment_gateway (school_id, provider, mode, config) values (8, 'ccavenue', 'test', '{"merchant_id": "123456"}') returning id into v_g;
  update public.payment_gateway set secret_id = gen_random_uuid() where id = v_g;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.set_active_gateway(v_g, array['ccavenue']); exception when others then ok := sqlerrm like 'Save the gateway keys%'; end;
  if not ok then raise exception 'FAIL switched on without the access code'; end if;
  reset role;
  update public.payment_gateway set config = '{"merchant_id": "123456", "access_code": "AVAB00XX00AB00ABAB"}' where id = v_g;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_active_gateway(v_g, array['ccavenue']);
  reset role;
  if not (select active from public.payment_gateway where id = v_g) then raise exception 'FAIL CCAvenue not switched on'; end if;
  raise notice 'more providers ok';
end $$;
rollback;
