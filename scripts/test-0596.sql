-- Self-test for 0596 (Desk side of the LINK-D combo demo). Rolled-back dry run; raises on failure.
do $$
declare o uuid := (select org_id from desk.demo_site limit 1); a uuid; n int;
begin
  if o is null then raise notice 'no Desk demo here; skipped'; return; end if;
  a := core.account_of_org(o);
  delete from core.link_setting where account_id = a and link_key like 'desk\_%\_requests';
  delete from desk.link_inbox where org_id = o;
  perform desk.demo_extend_link(o, '{}'::jsonb);
  if exists (select 1 from desk.link_inbox where org_id = o) then raise exception 'FAIL: mapped without a link'; end if;
  insert into core.link_setting (account_id, link_key, enabled) values (a, 'desk_hr_requests', true);
  perform desk.demo_extend_link(o, '{}'::jsonb);
  perform desk.demo_extend_link(o, '{}'::jsonb);
  select count(*) into n from desk.link_inbox where org_id = o;
  if n < 10 then raise exception 'FAIL: % queues mapped', n; end if;
  if (select count(*) from desk.ticket where org_id = o and source_product = 'demo' and source_ref like 'linkd-%') <> 2 then raise exception 'FAIL: demo requests'; end if;
  raise notice 'test-0596 OK';
end $$;
