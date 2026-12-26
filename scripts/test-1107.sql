-- Self-test for 1107 (own payment proof). Rolled back.
begin;
do $$
declare o uuid := 'b2f123d7-cd73-4377-9578-c2148e35200b'; org uuid := '904816c0-1f29-406b-8643-3d6dec22bf3c'; v bigint; s bigint := 3736;
begin
  insert into fin.role_grant (org_id, user_id, role) values (org, o, 'accountant') on conflict do nothing;
  insert into fees.payment_proof (school_id, org_id, student_id, source, items, amount, paid_on, method, reference, ref_key, file_key, submitted_by, client_token)
  select 14, org, s, fees.school_source(14), jsonb_build_array(jsonb_build_object('ref', i.id, 'bill', i.id, 'title', i.title, 'open', 1)), 1, current_date - 1, 'upi', 'SELF1107', 'utr:SELF1107', 'self-test-1107', o, gen_random_uuid()
    from fees.fee_invoice i where i.school_id = 14 and i.student_id = s limit 1 returning id into v;
  if v is null then raise exception 'SKIP: no bill to test with'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', o, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
  perform set_config('app.m_csi', '', true); perform set_config('app.m_mem', '', true);
  begin perform app.fee_proof_claim(org, v, 1); raise exception 'FAIL: approved the own proof';
  exception when others then if sqlerrm not like 'Someone else must approve this%' then raise; end if; end;
  update fees.payment_proof set submitted_by = gen_random_uuid() where id = v;
  begin perform app.fee_proof_claim(org, v, 1); exception when others then if sqlerrm like 'Someone else must approve this%' then raise exception 'FAIL: refused another person''s proof'; end if; end;
  raise notice 'test-1107 OK';
end $$;
rollback;
