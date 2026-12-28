-- Self-test for 1161 (charge by users). Rolled back by the runner; raises on failure.
do $t$
declare
  eo text := 'qa-1161-owner@example.com'; card jsonb; o jsonb; u jsonb; r jsonb; s jsonb; v_lead bigint; v_q bigint; v_c bigint; v_c2 bigint; sc bigint; sc2 bigint; un bigint;
  uid uuid; f bigint; f2 bigint; i int; d text;
  base jsonb := '{"type":"school","avg_fee":50000,"years":2,"payment_plan":"yearly","campuses":[{"name":"Main","students":500,"staff":40,"growth_pct":10}]}';
begin
  select config into card from sales.rate_card where version = 1;
  -- A. the price: same rate for a teacher; without count_by nothing changes
  o := sales.calc(card, base); u := sales.calc(card, base || '{"count_by":"users"}');
  if o->>'unit' <> 'student' or (o#>>'{yearly,0,students}')::numeric <> 500 or o#>'{yearly,0}' ? 'staff_users' then raise exception '1161 A1 the old way changed: %', o; end if;
  if u->>'unit' is distinct from 'user' or jsonb_array_length(u->'yearly') <> 2 or (u#>>'{yearly,0,students}')::numeric is distinct from 540 or (u#>>'{yearly,0,student_users}')::numeric is distinct from 500
     or (u#>>'{yearly,0,staff_users}')::numeric is distinct from 40 or jsonb_array_length(u#>'{yearly,0,lines}') <> 1 or (u#>>'{yearly,0,lines,0,staff_users}')::numeric is distinct from 40 then raise exception '1161 A2 %', u; end if;
  if (u#>>'{yearly,0,amount}')::numeric <> 540 * (u#>>'{yearly,0,price_per_student}')::numeric or (u#>>'{yearly,0,price_per_student}')::numeric <> (o#>>'{yearly,0,price_per_student}')::numeric then raise exception '1161 A3 amount'; end if;
  if (u#>>'{yearly,1,students}')::numeric is distinct from 590 then raise exception '1161 A4 growth is for students only: %', u#>>'{yearly,1,students}'; end if;
  if (u->>'setup_fee') <> (o->>'setup_fee') then raise exception '1161 A5 the set-up fee moved'; end if;
  -- B. quote to invoice
  insert into public.platform_owner (email) values (eo);
  r := core.sales_lead_create(eo, jsonb_build_object('institution', 'QA 1161 School', 'type', 'school', 'state', 'Rajasthan', 'city', 'Jaipur', 'contact_email', 'p-qa1161@example.edu', 'contact_name', 'Dr QA', 'avg_fee', '50000'));
  v_lead := (r->>'id')::bigint;
  v_q := (core.sales_quote_save(eo, v_lead, '{"count_by":"users","years":1,"payment_plan":"yearly","discount_pct":0,"include_setup":true,"campuses":[{"name":"Main","students":3,"staff":1,"growth_pct":0}]}', current_date + 20)->>'id')::bigint;
  if (select result->>'unit' from sales.quote where id = v_q) <> 'user' then raise exception '1161 B1 the saved quote is not by users'; end if;
  if (select sales._public_quote(q)->>'unit' from sales.quote q where id = v_q) <> 'user' then raise exception '1161 B2 public quote'; end if;
  perform core.sales_quote_send(eo, v_q, null);
  v_c := (core.sales_quote_status(eo, v_q, 'accepted', 'Dr QA|Principal|')->>'customer_id')::bigint;
  if v_c is null then raise exception '1161 B2b accept: %', (select row_to_json(q) from (select status, approval, valid_until from sales.quote where id = v_q) q); end if;
  select i2.lines#>>'{0,detail}' into d from billing.invoice i2 where i2.customer_id = v_c order by id limit 1;
  if d is null or d not like '4 users (3 students with their parents, 1 teachers and staff) at % per user per year' then raise exception '1161 B3 invoice words: %', d; end if;
  -- C. the count: a person at two campuses once, someone who left never, no sign-in never
  insert into public.university (name, slug) values ('QA 1161 University', 'qa-1161-uni') returning id into un;
  insert into public.school (name, slug, is_sample, institution_type, university_id) values ('QA 1161 A', 'qa-1161-a', true, 'college', un) returning id into sc;
  insert into public.school (name, slug, is_sample, institution_type, university_id) values ('QA 1161 B', 'qa-1161-b', true, 'college', un) returning id into sc2;
  insert into public.student (admission_no, full_name, school_id) select 'Q1161-' || g, 'QA ' || g, sc from generate_series(1, 3) g;
  for i in 1..4 loop   -- 1, 2 work here; 3 has left; 4 has no sign-in
    insert into public.staff (full_name, role, school_id, employee_code, left_on) values ('QA staff ' || i, 'subject_teacher', sc, 'Q1161-' || i, case when i = 3 then current_date - 1 end) returning id into f;
    if i < 4 then
      uid := gen_random_uuid(); insert into auth.users (id, email) values (uid, 'qa1161-' || i || '@example.com');
      insert into public.person_membership (user_id, school_id, role, staff_id) values (uid, sc, 'staff', f) on conflict do nothing;
      if i = 1 then
        insert into public.staff (full_name, role, school_id, employee_code) values ('QA staff 1', 'subject_teacher', sc2, 'Q1161-1b') returning id into f2;
        insert into public.person_membership (user_id, school_id, role, staff_id) values (uid, sc2, 'staff', f2) on conflict do nothing;
      end if;
    end if;
  end loop;
  update billing.customer set live_at = now(), live_by = eo, university_id = un, allowance_pct = 0 where id = v_c;
  r := core.billing_count_now(eo, v_c);
  if (r->>'total')::int <> 5 then raise exception '1161 C1 3 students and 2 staff: % %', r, (select billing._active_students(c) from billing.customer c where id = v_c); end if;
  if (select extra from billing.trueup where id = (r->>'trueup')::bigint) is distinct from 1 then raise exception '1161 C2 one extra user: %', r; end if;
  perform core.billing_trueup_told(eo, (r->>'trueup')::bigint, 'Told'); update billing.trueup set told_at = now() - interval '9 days' where customer_id = v_c;
  s := core.billing_trueup_issue(eo, (r->>'trueup')::bigint);
  if s ? 'ok' then
    select i2.lines#>>'{0,detail}' into d from billing.invoice i2 where id = (s->>'invoice_id')::bigint;
    if d not like '1 users above 4%per user per year%' then raise exception '1161 C3 true-up words: %', d; end if;
  else raise exception '1161 C4 %', s; end if;
  -- D. a customer who signed on students is never counted for staff
  update sales.quote set result = result - 'unit' where id = v_q;
  if (select (x->>'staff')::int from billing.customer c, jsonb_array_elements(billing._active_students(c)) x where c.id = v_c and (x->>'school_id')::bigint = sc) <> 0 then raise exception '1161 D1 staff counted on a student contract'; end if;
end $t$;
