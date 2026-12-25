-- Self-test for 1060 (a principal sees no money; own institution only). Rolled-back dry run; raises on failure.
do $$
declare v_mgmt uuid; v_head uuid; v_school bigint; j jsonb; s text;
begin
  select pr.id, s.school_id into v_mgmt, v_school from public.profile pr join public.staff s on s.id = pr.staff_id where s.email = 'chancellor@westbridge.kv.demo' limit 1;
  if v_mgmt is null then raise exception 'FAIL setup: demo logins missing'; end if;
  -- a principal of the same institution: head, not management, no finance head position
  select pr.id into v_head from public.profile pr join public.staff s on s.id = pr.staff_id
   where s.school_id = v_school and s.role = 'principal' and pr.university_id is null
     and not exists (select 1 from public.staff_position p join public.position_title t on t.id = p.title_id
                      where p.staff_id = s.id and t.access_type in ('governing', 'finance_head'))
   limit 1;
  if v_head is null then raise exception 'FAIL setup: no principal in the demo institution'; end if;

  -- management keeps the money
  perform set_config('request.jwt.claims', json_build_object('sub', v_mgmt, 'role', 'authenticated')::text, true);
  if not (public.institution_overview('sections') -> 'sections') ? 'finance' then raise exception 'FAIL management lost the Finance part'; end if;
  if not ((public.institution_overview('finance') ->> 'shown')::boolean) then raise exception 'FAIL management cannot read Finance'; end if;

  -- the principal: no Finance part, and no money inside the other parts
  perform set_config('request.jwt.claims', json_build_object('sub', v_head, 'role', 'authenticated')::text, true);
  j := public.institution_overview('sections');
  if (j -> 'sections') ? 'finance' then raise exception 'FAIL the principal is offered Finance: %', j; end if;
  if (public.institution_overview('finance') ->> 'shown')::boolean then raise exception 'FAIL the principal read Finance'; end if;
  foreach s in array array['students', 'hr', 'ops', 'alumni'] loop
    j := public.institution_overview(s) -> 'data';
    if j ?| array['fees', 'collected_month', 'payroll', 'statutory', 'mess', 'donations'] then raise exception 'FAIL money in % for the principal: %', s, j; end if;
  end loop;
  perform set_config('request.jwt.claims', '', true);

  -- the helper is not for users
  if has_function_privilege('authenticated', 'core.overview_own_orgs(uuid,bigint[],text)', 'execute') then raise exception 'FAIL overview_own_orgs open'; end if;
end $$;
