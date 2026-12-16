-- Self-test for 1010: a Certificate request type always has a team; open requests without one get it. Rolled back.
begin;
do $$
declare v_org uuid; v_ty bigint; v_team bigint; n int;
begin
  select o.id into v_org from core.organisation o where exists (select 1 from desk.team_unit t where t.org_id = o.id and t.active) order by o.created_at limit 1;
  if v_org is null then raise notice 'test-1010: no Desk institution, skipped'; return; end if;
  v_ty := desk._cert_type(v_org);
  select default_team_id into v_team from desk.ticket_type where id = v_ty;
  if v_team is null then raise exception 'FAIL 1010: certificate type has no team'; end if;
  -- a type without a team gets one again the next time it is asked for
  update desk.ticket_type set default_team_id = null where id = v_ty;
  perform desk._cert_type(v_org);
  if (select default_team_id from desk.ticket_type where id = v_ty) is null then raise exception 'FAIL 1010: not healed'; end if;
  select count(*) into n from desk.ticket t join desk.ticket_type ty on ty.id = t.type_id
   where ty.system_key = 'certificate' and t.team_id is null and t.status not in ('resolved', 'closed') and ty.default_team_id is not null;
  if n > 0 then raise exception 'FAIL 1010: % open certificate requests without a team', n; end if;
  raise notice 'test-1010 OK';
end $$;
rollback;
