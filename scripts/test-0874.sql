-- Self-test for 0874 (college kind, Basic on for new institutions). Rolled-back dry run; raises on failure.
do $$
declare
  c bigint; sc bigint; o_c uuid; o_s uuid; uni bigint; camp bigint; o_u uuid; v_n int;
begin
  if not core.fin_basic_auto() or not core.ops_basic_auto() then raise exception 'FAIL: Basic auto-provisioning is not on'; end if;
  -- no organisation of a standalone college is left as "school"
  if exists (select 1 from core.organisation o where o.kind = 'school' and (select count(*) from public.school s where s.org_id = o.id) = 1
               and exists (select 1 from public.school s where s.org_id = o.id and s.institution_type = 'college' and s.university_id is null)) then
    raise exception 'FAIL: a college organisation is still "school"';
  end if;
  -- a new college: kind college, free Finance Basic and Operations Basic on its own organisation
  insert into public.school (name, slug, institution_type, is_sample) values ('QA Kind College', 'qa-kind-' || substr(md5(random()::text), 1, 8), 'college', true) returning id, org_id into c, o_c;
  if (select kind from core.organisation where id = o_c) <> 'college' then raise exception 'FAIL: new college organisation kind'; end if;
  if not core.fin_is_basic(o_c) then raise exception 'FAIL: new college has no Finance Basic'; end if;
  if not core.ops_is_basic(o_c) then raise exception 'FAIL: new college has no Operations Basic'; end if;
  -- a new school stays "school" and also gets both
  insert into public.school (name, slug, is_sample) values ('QA Kind School', 'qa-kind-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into sc, o_s;
  if (select kind from core.organisation where id = o_s) <> 'school' or not core.fin_is_basic(o_s) or not core.ops_is_basic(o_s) then raise exception 'FAIL: new school'; end if;
  -- changing the type follows through, both ways
  update public.school set institution_type = 'college' where id = sc;
  if (select kind from core.organisation where id = o_s) <> 'college' then raise exception 'FAIL: type change school to college not followed'; end if;
  update public.school set institution_type = 'school' where id = sc;
  if (select kind from core.organisation where id = o_s) <> 'school' then raise exception 'FAIL: type change back not followed'; end if;
  -- a new university and its new campus: Basic on the university's organisation, the campus on the same one
  insert into public.university (name, slug) values ('QA Kind University', 'qa-kind-u-' || substr(md5(random()::text), 1, 8)) returning id, org_id into uni, o_u;
  if (select kind from core.organisation where id = o_u) <> 'university' or not core.fin_is_basic(o_u) or not core.ops_is_basic(o_u) then raise exception 'FAIL: new university'; end if;
  insert into public.school (name, slug, university_id, is_sample) values ('QA Kind Campus', 'qa-kind-' || substr(md5(random()::text), 1, 8), uni, true) returning id into camp;
  if (select org_id from public.school where id = camp) <> o_u then raise exception 'FAIL: campus not on the university organisation'; end if;
  select count(*) into v_n from core.link_fin_route r where r.org_id = o_u and r.source_ref = 'school:' || camp;
  if v_n <> 1 then raise exception 'FAIL: new campus is not routed to the university''s Finance Basic (%)', v_n; end if;
end $$;
