-- Self-test for migration 0345 (Connect Meritto). Run with scripts/dry-run.py (rolls back).
do $$
declare
  sa bigint; sb bigint; cl bigint; yr bigint; r jsonb; n int; v_id bigint; e1 bigint; e2 bigint; v_hv text := 'hdr-secret-1';
  tokA text := 'mt_testtokenA_000000000000000000000000'; tokB text := 'mt_testtokenB_000000000000000000000000';
  pay jsonb;
begin
  select c.school_id into sa from public.class c join public.academic_year y on y.school_id = c.school_id and y.is_current order by c.school_id limit 1;
  select id into sb from public.school where id <> sa order by id limit 1;
  select id into cl from public.class where school_id = sa order by id limit 1;
  select id into yr from public.academic_year where school_id = sa and is_current;
  if sa is null or sb is null or cl is null then raise exception 'TEST SETUP: need two schools and a class'; end if;
  insert into public.meritto_setting (school_id, enabled, token_hash, header_name, header_hash)
    values (sa, true, encode(extensions.digest(tokA, 'sha256'), 'hex'), 'X-Meritto-Key', encode(extensions.digest(v_hv, 'sha256'), 'hex'));
  insert into public.meritto_setting (school_id, enabled, token_hash) values (sb, true, encode(extensions.digest(tokB, 'sha256'), 'hex'));

  pay := jsonb_build_object('event','Application Submit','status','Admission Confirmed','lead_id','L-1','application_no','APP-1','name','Asha Rao',
    'dob','12/05/2008','phone','+91 98765 43210','email','Asha@Example.com','guardian_name','R Rao','course', (select name from public.class where id = cl),
    'fee_amount','Rs 10,000','payment_ref','TXN9','payment_date','2026-11-30');

  -- token and header auth
  r := public.meritto_ingest('nope', v_hv, pay);                 if r->>'code' <> 'unauthorized' then raise exception 'bad token accepted'; end if;
  r := public.meritto_ingest(tokA, null, pay);                   if r->>'code' <> 'unauthorized' then raise exception 'missing header accepted'; end if;
  r := public.meritto_ingest(tokA, 'wrong', pay);                if r->>'code' <> 'unauthorized' then raise exception 'wrong header accepted'; end if;
  if (select count(*) from public.meritto_log where school_id in (sa, sb) and outcome <> 'config') <> 0 then raise exception 'unauthorized call logged'; end if;
  r := public.meritto_ingest(tokA, v_hv, '"text"'::jsonb);       if r->>'code' <> 'bad_request' then raise exception 'scalar body accepted'; end if;

  -- unconfirmed is acknowledged and only logged
  r := public.meritto_ingest(tokA, v_hv, pay || '{"status":"Interested"}');
  if (r->>'ignored')::int <> 1 or exists (select 1 from public.meritto_intake where school_id = sa) then raise exception 'unconfirmed was imported: %', r; end if;
  if not exists (select 1 from public.meritto_log where school_id = sa and outcome = 'ignored') then raise exception 'ignored push not logged'; end if;

  -- confirmed creates an intake, mapped, with no problems
  r := public.meritto_ingest(tokA, v_hv, pay);
  if (r->>'imported')::int <> 1 then raise exception 'not imported: %', r; end if;
  select id into v_id from public.meritto_intake where school_id = sa and external_id = 'L-1';
  if (select class_id from public.meritto_intake where id = v_id) is distinct from cl then raise exception 'class not mapped'; end if;
  if (select phone from public.meritto_intake where id = v_id) <> '9876543210' then raise exception 'phone not cleaned'; end if;
  if (select dob from public.meritto_intake where id = v_id) <> date '2008-05-12' then raise exception 'dob not parsed'; end if;
  if (select fee_amount from public.meritto_intake where id = v_id) <> 10000 then raise exception 'fee not parsed'; end if;
  if cardinality((select problems from public.meritto_intake where id = v_id)) <> 0 then raise exception 'unexpected problems %', (select problems from public.meritto_intake where id = v_id); end if;
  if (select payload->>'phone' from public.meritto_log where intake_id = v_id order by id desc limit 1) like '%98765%' then raise exception 'log not masked'; end if;

  -- idempotent: a repeat updates, never duplicates
  r := public.meritto_ingest(tokA, v_hv, pay || '{"name":"Asha R Rao"}');
  if (r->>'updated')::int <> 1 then raise exception 'repeat not an update: %', r; end if;
  select count(*) into n from public.meritto_intake where school_id = sa and external_id = 'L-1';
  if n <> 1 or (select child_name from public.meritto_intake where id = v_id) <> 'Asha R Rao' then raise exception 'repeat duplicated or not updated'; end if;
  -- confirmed by event alone (Token Fees); unknown course is flagged
  r := public.meritto_ingest(tokA, v_hv, jsonb_build_object('event','Token Fees','status','Pending','lead_id','L-2','name','Ben','phone','9000000001','course','Unknown Course XYZ'));
  if (r->>'imported')::int <> 1 then raise exception 'token fee event not imported: %', r; end if;
  if not ((select problems from public.meritto_intake where school_id = sa and external_id = 'L-2') @> array['Course not recognised: Unknown Course XYZ']) then raise exception 'unknown course not flagged'; end if;
  begin perform public.meritto_do_accept((select id from public.meritto_intake where external_id = 'L-2' and school_id = sa), null, null); raise exception 'accepted without class';
  exception when sqlstate 'P0001' then null; end;
  -- an array in one call
  r := public.meritto_ingest(tokA, v_hv, jsonb_build_array(pay || '{"lead_id":"L-3","name":"Cy","phone":"9000000002"}', '{"status":"junk"}'::jsonb));
  if (r->>'imported')::int <> 1 or (r->>'ignored')::int <> 1 then raise exception 'array handling: %', r; end if;

  -- accept creates a normal admission enquiry (applied) with the fee note
  e1 := public.meritto_do_accept(v_id, cl, null);
  if not exists (select 1 from public.admission_enquiry where id = e1 and status = 'applied' and source = 'meritto' and school_id = sa and academic_year_id = yr and message like '%Token/admission fee Rs 10000%') then
    raise exception 'enquiry not created properly'; end if;
  if (select status from public.meritto_intake where id = v_id) <> 'accepted' then raise exception 'intake not accepted'; end if;
  r := public.meritto_ingest(tokA, v_hv, pay || '{"payment_ref":"TXN10"}');
  if (select count(*) from public.admission_enquiry where school_id = sa and source = 'meritto') <> 1 or (select pay_ref from public.meritto_intake where id = v_id) <> 'TXN10' then raise exception 'post-accept repeat wrong'; end if;

  -- duplicate detection and merge: same child and phone as an existing enquiry
  insert into public.admission_enquiry (school_id, child_name, class_id, guardian_name, phone, source, status, academic_year_id)
    values (sa, 'Dev Mehta', cl, 'P Mehta', '9111111111', 'walk_in', 'contacted', yr) returning id into e2;
  r := public.meritto_ingest(tokA, v_hv, pay || jsonb_build_object('lead_id','L-9','name','dev mehta','phone','91 9111111111'));
  select id into v_id from public.meritto_intake where school_id = sa and external_id = 'L-9';
  if (select duplicate_enquiry from public.meritto_intake where id = v_id) is distinct from e2 then raise exception 'duplicate not detected'; end if;
  perform public.meritto_do_accept(v_id, null, e2);
  if (select status from public.admission_enquiry where id = e2) <> 'applied' or (select status from public.meritto_intake where id = v_id) <> 'merged' then raise exception 'merge failed'; end if;
  if (select count(*) from public.admission_enquiry where school_id = sa and lower(child_name) = 'dev mehta') <> 1 then raise exception 'merge created a duplicate'; end if;

  -- isolation: B has none of the data from A, and each token writes only to its own school
  if exists (select 1 from public.meritto_intake where school_id = sb) or exists (select 1 from public.meritto_log where school_id = sb and outcome <> 'config') then raise exception 'leak into B'; end if;
  r := public.meritto_ingest(tokB, null, pay || '{"lead_id":"B-1"}');
  if not exists (select 1 from public.meritto_intake where school_id = sb and external_id = 'B-1') or exists (select 1 from public.meritto_intake where school_id = sa and external_id = 'B-1') then raise exception 'isolation broken'; end if;
  update public.meritto_setting set enabled = false where school_id = sb;
  r := public.meritto_ingest(tokB, null, pay || '{"lead_id":"B-2"}');
  if r->>'code' <> 'unauthorized' then raise exception 'disabled accepted'; end if;

  -- auto-accept
  update public.meritto_setting set auto_accept = true where school_id = sa;
  r := public.meritto_ingest(tokA, v_hv, pay || jsonb_build_object('lead_id','L-AUTO','name','Eli Auto','phone','9222222222','application_no','APP-AUTO'));
  if (select status from public.meritto_intake where school_id = sa and external_id = 'L-AUTO') <> 'accepted' then raise exception 'auto accept failed'; end if;

  -- purge
  update public.meritto_log set received_at = now() - interval '31 days' where school_id = sa;
  update public.meritto_intake set updated_at = now() - interval '31 days' where school_id = sa;
  perform public.meritto_purge();
  if exists (select 1 from public.meritto_log where school_id = sa and payload is not null) or exists (select 1 from public.meritto_intake where school_id = sa and status <> 'new' and raw is not null) then raise exception 'purge incomplete'; end if;

  -- an ordinary signed-in user cannot run setup or ingest
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.meritto_setup_get(); raise exception 'SETUP OPEN TO ANYONE'; exception when others then if sqlerrm = 'SETUP OPEN TO ANYONE' then raise; end if; end;
  begin perform public.meritto_ingest(tokA, v_hv, pay); raise exception 'INGEST OPEN TO USERS'; exception when insufficient_privilege then null; end;
  reset role;
end $$;
select 'TEST 0345 OK';
