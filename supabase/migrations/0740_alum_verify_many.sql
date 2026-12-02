-- Eternity Alumni, ease of use: verify many requests to join in one step.
-- Same rules as alum.verify_member: only rows in the caller's scope (office admin: all; batch admin: their batches),
-- a batch admin's decision is logged as 'batch_admin'. Only rows still pending and not merged are touched; the rest are skipped.
-- One set-based update, then the log rows and in-app notifications for the rows that changed (no email).

create or replace function alum.verify_members(p_org uuid, p_ids bigint[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_via text := case when alum._office_admin(p_org) then 'office' else 'batch_admin' end;
  v_asked int := coalesce(cardinality(p_ids), 0);
  v_ids bigint[] := '{}';
begin
  if v_asked = 0 then return jsonb_build_object('verified', 0, 'skipped', 0); end if;
  if v_asked > 500 then raise exception 'Verify up to 500 at a time'; end if;
  if not alum.is_staff(p_org) then raise exception 'Only the alumni office can verify'; end if;

  perform set_config('alum.trusted', 'on', true);
  with done as (
    update alum.member m set status = 'verified', verified_via = v_via
     where m.org_id = p_org and m.id = any(p_ids) and m.status = 'pending' and m.merged_into is null
       and alum.scope_ok(p_org, null, m.batch_year)
    returning m.id
  ), logged as (
    insert into alum.verification_log (org_id, member_id, decision, via, reason)
    select p_org, d.id, 'verified', v_via, null from done d
    returning member_id
  )
  select coalesce(array_agg(member_id), '{}') into v_ids from logged;
  perform set_config('alum.trusted', 'off', true);

  -- in-app notice for each one now verified (same as verify_member)
  perform alum.notify(p_org, x, 'verification', 'verified') from unnest(v_ids) x;

  return jsonb_build_object('verified', cardinality(v_ids), 'skipped', v_asked - cardinality(v_ids));
end $$;

revoke all on function alum.verify_members(uuid, bigint[]) from public, anon;
grant execute on function alum.verify_members(uuid, bigint[]) to authenticated;
