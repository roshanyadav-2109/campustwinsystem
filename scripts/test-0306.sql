-- Self-test for migration 0306: one hand-worked Labour Welfare Fund case per state. Run via scripts/dry-run.py (rolls back).
begin;
create or replace function pg_temp.amt(r jsonb, c text) returns numeric language sql as $$
  select coalesce((select (x ->> 'amount')::numeric from jsonb_array_elements(r -> 'lines') x where x ->> 'code' = c limit 1), 0)
$$;
create or replace function pg_temp.t(o uuid, st text, m date, g numeric, ee numeric, er numeric) returns void language plpgsql as $$
declare l bigint; e bigint; r jsonb;
begin
  insert into hr.location (org_id, name, state) values (o, 'L ' || st || m || g, st) returning id into l;
  insert into hr.employee (org_id, code, full_name, date_of_joining, gender, location_id) values (o, 'E' || l, 'T ' || st, '2022-01-01', 'male', l) returning id into e;
  r := hr.statutory_for_run(o, m, e, jsonb_build_array(jsonb_build_object('code', 'BASIC', 'kind', 'earning', 'amount', g, 'pf_wage', true, 'esi_wage', false, 'taxable', true)));
  if pg_temp.amt(r, 'LWF_EE') is distinct from ee or pg_temp.amt(r, 'LWF_ER') is distinct from er then
    raise exception 'FAIL % %: got % / %, wanted % / %', st, m, pg_temp.amt(r, 'LWF_EE'), pg_temp.amt(r, 'LWF_ER'), ee, er;
  end if;
end $$;
do $$
declare o uuid; ua uuid;
begin
  select id into ua from auth.users order by created_at limit 1;
  insert into core.organisation (name, kind) values ('Sample - LWF states', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o, ua, 'owner');
  insert into hr.settings (org_id, brand_name, default_state) values (o, 'Sample LWF', 'Karnataka');
  -- half-yearly June / December
  perform pg_temp.t(o, 'Maharashtra', '2026-06-01', 30000, 25, 75);
  perform pg_temp.t(o, 'Maharashtra', '2026-07-01', 30000, 0, 0);
  perform pg_temp.t(o, 'West Bengal', '2026-12-01', 30000, 3, 30);
  if (select employer_amount from hr.lwf_rule where state = 'West Bengal' and effective_from <= '2024-06-30' order by effective_from desc limit 1) <> 15 then raise exception 'FAIL WB before 2 Dec 2024'; end if;
  perform pg_temp.t(o, 'Gujarat', '2026-06-01', 30000, 6, 12);
  perform pg_temp.t(o, 'Madhya Pradesh', '2026-12-01', 30000, 10, 50);
  perform pg_temp.t(o, 'Madhya Pradesh', '2025-12-01', 30000, 10, 30);    -- before the 30 Jan 2026 notification
  perform pg_temp.t(o, 'Delhi', '2026-12-01', 30000, 0.75, 2.25);
  perform pg_temp.t(o, 'Kerala', '2026-06-01', 30000, 45, 45);
  perform pg_temp.t(o, 'Goa', '2026-12-01', 30000, 10, 30);
  perform pg_temp.t(o, 'Odisha', '2026-06-01', 30000, 10, 20);
  perform pg_temp.t(o, 'Chhattisgarh', '2026-12-01', 30000, 15, 45);
  perform pg_temp.t(o, 'Chhattisgarh', '2026-09-01', 30000, 0, 0);
  -- yearly in December
  perform pg_temp.t(o, 'Karnataka', '2026-12-01', 30000, 50, 100);
  perform pg_temp.t(o, 'Karnataka', '2026-06-01', 30000, 0, 0);
  perform pg_temp.t(o, 'Tamil Nadu', '2026-12-01', 30000, 20, 40);
  perform pg_temp.t(o, 'Andhra Pradesh', '2026-12-01', 30000, 30, 70);
  perform pg_temp.t(o, 'Telangana', '2026-12-01', 30000, 2, 5);
  perform pg_temp.t(o, 'Telangana', '2026-11-01', 30000, 0, 0);
  -- monthly
  perform pg_temp.t(o, 'Punjab', '2026-03-01', 30000, 5, 20);
  perform pg_temp.t(o, 'Chandigarh', '2026-08-01', 30000, 5, 20);
  -- Haryana: 0.2% of gross capped Rs 35, employer 0.4% capped Rs 70
  perform pg_temp.t(o, 'Haryana', '2026-03-01', 10000, 20, 40);           -- 0.2% x 10,000 = 20; double = 40
  perform pg_temp.t(o, 'Haryana', '2026-03-01', 30000, 35, 70);           -- 60 capped to 35; 120 capped to 70
  perform pg_temp.t(o, 'Haryana', '2025-12-01', 30000, 34, 68);           -- earlier cap
  -- state without LWF
  perform pg_temp.t(o, 'Rajasthan', '2026-06-01', 30000, 0, 0);
  raise notice 'test-0306 OK';
end $$;
rollback;
