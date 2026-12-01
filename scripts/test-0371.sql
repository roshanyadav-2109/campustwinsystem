-- Self-test for 0371 (Alumni E: reports, NAAC 5.4 pack, NIRF helper). Run (0370 live):
--   SUPABASE_REF=uiakimzaixtfcklqlwqz python scripts/dry-run.py supabase/migrations/0371_alum_reports_naac.sql scripts/test-0371.sql
do $$
declare
  ua uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); u1 uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  m1 bigint; m2 bigint; m3 bigint; ev bigint; ev2 bigint; sv bigint; j jsonb; ans jsonb; n int; fy int := alum._fy_of(current_date);
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-e2-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[ua, uv, u1, ux]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — alum E reports'), (o2, 'Sample — alum E reports 2');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active'), (o2, 'alumni', 'active');
  insert into alum.settings (org_id, display_name) values (o1, 'x'), (o2, 'y');
  insert into alum.member (org_id, full_name, email, batch_year, programme, country, status, user_id, company) values
    (o1, 'R One', 'r1@example.com', 2010, 'MBA', 'India', 'verified', u1, 'Acme'), (o1, 'R Two', 'r2@example.com', 2010, 'MBA', 'India', 'verified', null, null),
    (o1, 'R Three', 'r3@example.com', 2012, 'BTech', 'USA', 'pending', null, null);
  select id into m1 from alum.member where org_id = o1 and email = 'r1@example.com'; select id into m2 from alum.member where org_id = o1 and email = 'r2@example.com';
  update alum.member set higher_studies = 'MS, Texas' where id = m2;
  insert into alum.role_grant (org_id, user_id, role, scope) values (o1, ua, 'office_admin', '{}'), (o1, uv, 'viewer', '{}');
  insert into core.membership (org_id, user_id, role) values (o2, ux, 'owner');
  insert into alum.event (org_id, title, starts_at, kind, status) values (o1, 'AGM', now() - interval '10 days', 'association_meeting', 'published') returning id into ev;
  insert into alum.event (org_id, title, starts_at, kind, status) values (o1, 'Guest talk', now() - interval '20 days', 'guest_lecture', 'published') returning id into ev2;
  insert into alum.registration (org_id, event_id, member_id, status, checked_in_at) values (o1, ev, m1, 'confirmed', now() - interval '10 days'), (o1, ev, m2, 'confirmed', null);
  insert into alum.campaign (org_id, title, fund_type) values (o1, 'Fund', 'corpus');
  insert into alum.donation (org_id, campaign_id, member_id, donor_name, donor_citizenship, amount, mode, donated_on, eligible_80g, receipt_number, status)
  values (o1, (select id from alum.campaign where org_id = o1 limit 1), m1, 'R One', 'indian', 300000, 'upi', current_date - 5, false, 'T-1', 'recorded');

  -- viewer reads; alumnus and strangers do not
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true); set local role authenticated;
  j := alum.report_overview(o1);
  if (j ->> 'total')::int <> 3 or (j ->> 'verified')::int <> 2 or (j ->> 'verified_pct')::numeric <> 66.7 then raise exception 'FAIL 1: overview %', j; end if;
  j := alum.report_employment(o1);
  if (j ->> 'employed')::int <> 1 or (j ->> 'higher_studies')::int <> 1 then raise exception 'FAIL 1: employment %', j; end if;
  j := alum.report_engagement(o1, current_date - 60, current_date);
  if (j ->> 'events')::int <> 2 or (j ->> 'attended')::int <> 1 or (j ->> 'registrations')::int <> 2 then raise exception 'FAIL 1: engagement %', j; end if;
  j := alum.report_giving(o1, fy);
  if (j ->> 'total')::numeric <> 300000 or (j ->> 'alumni_donors')::int <> 1 or (j ->> 'participation_pct')::numeric <> 50 then raise exception 'FAIL 1: giving %', j; end if;
  j := alum.nirf_helper(o1, 2009, 2013);
  if jsonb_array_length(j) <> 1 or (j -> 0 ->> 'graduated')::int <> 2 then raise exception 'FAIL 1: nirf %', j; end if;
  perform alum.report_chapters(o1);
  begin perform alum.association_save(o1, 'x', null, null, null, null, null, null); raise exception 'FAIL 1: viewer edited association'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into alum.contribution (org_id, description, amount, fy) values (o1, 'x', 1, fy); raise exception 'FAIL 1: viewer wrote contribution'; exception when insufficient_privilege or others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.report_overview(o1); raise exception 'FAIL 2: alumnus read reports'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.naac_54(o1, fy, fy); raise exception 'FAIL 2: other org read pack'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- NAAC pack: association, contributions with proofs, bands
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.association_save(o1, 'Sample Alumni Association', 'REG/1', 2005, 'Societies Registration Act', null, null, null);
  insert into alum.contribution (org_id, kind, description, amount, fy, proof_url) values (o1, 'in_kind', 'Lab equipment', 250000, fy, 'https://example.com/p.pdf');
  begin insert into alum.contribution (org_id, description, amount, fy, proof_url) values (o1, 'bad', 1, fy, 'http://x'); raise exception 'FAIL 3: http proof'; exception when check_violation then null; end;
  j := alum.naac_54(o1, fy - 1, fy);
  if (j ->> 'total_inr')::numeric <> 550000 or (j ->> 'total_lakhs')::numeric <> 5.5 then raise exception 'FAIL 3: total %', j; end if;
  if (j -> 'band') <> 'null'::jsonb and j -> 'band' is not null then raise exception 'FAIL 3: band before configuring'; end if;
  if (j -> 'association' ->> 'name') <> 'Sample Alumni Association' then raise exception 'FAIL 3: association'; end if;
  if (j -> 'years' -> 1 ->> 'meetings')::int <> 1 or (j -> 'years' -> 1 ->> 'meeting_attendance')::int <> 1 or (j -> 'years' -> 1 ->> 'lectures')::int <> 1 then raise exception 'FAIL 3: years %', j -> 'years'; end if;
  if (j -> 'years' -> 1 ->> 'contribution_proofs')::int <> 1 then raise exception 'FAIL 3: proofs'; end if;
  perform alum.naac_bands_defaults(o1);
  begin perform alum.naac_bands_defaults(o1); raise exception 'FAIL 3: defaults twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  j := alum.naac_54(o1, fy - 1, fy);
  if (j -> 'band' ->> 'label') <> '5 to 20 lakh' or (j -> 'band' ->> 'verified')::boolean then raise exception 'FAIL 3: band %', j -> 'band'; end if;
  begin perform alum.naac_54(o1, fy - 20, fy); raise exception 'FAIL 3: 20 years'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- feedback summary from the NAAC survey template
  sv := alum.survey_from_template(o1, 'naac_feedback');
  perform alum.survey_publish(o1, sv);
  select jsonb_object_agg(q.id::text, case q.type when 'scale' then to_jsonb(4) else to_jsonb('Yes'::text) end) into ans from alum.survey_question q where q.survey_id = sv and q.type in ('scale', 'choice');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.survey_respond(o1, sv, ans);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  j := alum.naac_54(o1, fy, fy);
  if (j -> 'feedback' ->> 'responses')::int <> 1 or (j -> 'feedback' -> 'questions' -> 0 ->> 'avg')::numeric <> 4 then raise exception 'FAIL 4: feedback %', j -> 'feedback'; end if;
  reset role;
end $$;
