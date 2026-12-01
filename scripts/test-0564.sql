-- Self-test for 0564 (account pins survive demo rebuilds). Rolled-back dry run; raises on failure.
do $$
declare o1 uuid; o2 uuid; a1 uuid; a2 uuid;
begin
  insert into core.organisation (name, kind) values ('QA Pin Home', 'school') returning id into o1;
  insert into core.organisation (name, kind) values ('QA Pin Demo HR', 'business') returning id into o2;
  a1 := core.account_of_org(o1);
  perform core.account_move_org(o2, a1, 'qa@example.com');
  if not exists (select 1 from core.account_pin where org = o2 and account_id = a1) then raise exception 'FAIL: move not pinned'; end if;

  -- a demo wipe (triggers off) and re-insert with the same id comes back to the pinned account
  set local session_replication_role = replica;
  delete from core.organisation where id = o2;
  set local session_replication_role = origin;
  perform core.link_housekeeping();
  if not exists (select 1 from core.institution_account where id = a1) then raise exception 'FAIL: pinned account removed'; end if;
  insert into core.organisation (id, name, kind) values (o2, 'QA Pin Demo HR', 'business');
  if core.account_of_org(o2) <> a1 then raise exception 'FAIL: re-inserted org not back in its account'; end if;

  -- detach re-pins to the new account; a real delete forgets the pin
  a2 := core.account_detach_org(o2, 'qa@example.com');
  if (select account_id from core.account_pin where org = o2) <> a2 then raise exception 'FAIL: detach pin'; end if;
  delete from core.organisation where id = o2;
  if exists (select 1 from core.account_pin where org = o2) then raise exception 'FAIL: pin kept after real delete'; end if;
  if exists (select 1 from core.institution_account where id = a2) then raise exception 'FAIL: emptied account kept'; end if;

  -- the backfilled group (Finance demo trust + sister school) is pinned
  if exists (select 1 from core.organisation o where (select count(*) from core.organisation x where x.account_id = o.account_id) > 1
               and o.created_at < now() - interval '1 minute' and not exists (select 1 from core.account_pin p where p.org = o.id)) then
    raise exception 'FAIL: grouped org not pinned';
  end if;
  raise notice 'test-0564 OK';
end $$;
