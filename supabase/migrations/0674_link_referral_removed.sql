-- 0674 Links (placement_alumni_referrals): a referral offer deleted in Alumni, or an alumnus erased (privacy request), is
-- reflected in Placement.
--   * alum.job deleted -> alumni_job.removed: the Placement referral is closed with "(removed in Alumni)".
--   * alum.member erased (erased_at set) -> alumni_member.erased: every Placement referral from that alumnus loses the name,
--     batch and company ("An alumnus (details removed)"); the job details the office already used stay.

begin;

create or replace function alum.link_job_removed_emit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_acc uuid;
begin
  v_acc := core.account_of_org(old.org_id);
  if v_acc is null or not core.link_on(v_acc, 'placement_alumni_referrals') then return null; end if;
  perform core.emit_link_event(old.org_id, 'alumni', 'alumni_job.removed', jsonb_build_object('job_id', old.id), 'alumni_job.removed:' || old.id);
  return null;
exception when others then
  raise warning 'alum.link_job_removed_emit: %', sqlerrm;
  return null;
end $$;
drop trigger if exists zz_link_referral_del on alum.job;
create trigger zz_link_referral_del after delete on alum.job for each row execute function alum.link_job_removed_emit();

create or replace function alum.link_member_erased_emit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_acc uuid;
begin
  if new.erased_at is null or old.erased_at is not null then return null; end if;
  v_acc := core.account_of_org(new.org_id);
  if v_acc is null or not core.link_on(v_acc, 'placement_alumni_referrals') then return null; end if;
  perform core.emit_link_event(new.org_id, 'alumni', 'alumni_member.erased', jsonb_build_object('member_id', new.id), 'alumni_member.erased:' || new.id);
  return null;
exception when others then
  raise warning 'alum.link_member_erased_emit: %', sqlerrm;
  return null;
end $$;
drop trigger if exists zz_link_erased on alum.member;
create trigger zz_link_erased after update of erased_at on alum.member for each row execute function alum.link_member_erased_emit();

create or replace function plc.link_alumni_removed(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int := 0;
begin
  if p_event.kind = 'alumni_job.removed' then
    update plc.referral r set status = 'closed', note = left(coalesce(r.note, '') || ' (removed in Alumni)', 1000), updated_at = now()
     where r.org_id in (select x from core.account_orgs(p_event.account_id, 'placement') x)
       and r.source_product = 'alumni' and r.source_ref = 'alum-job:' || (p_event.payload ->> 'job_id') and r.status <> 'closed';
  else
    update plc.referral r set alumnus_ref = jsonb_build_object('name', 'An alumnus (details removed)'), updated_at = now()
     where r.org_id in (select x from core.account_orgs(p_event.account_id, 'placement') x)
       and r.source_product = 'alumni' and r.alumnus_ref ->> 'member_id' = p_event.payload ->> 'member_id';
  end if;
  get diagnostics n = row_count;
  return jsonb_build_object('changed', n);
end $$;

revoke all on function alum.link_job_removed_emit(), alum.link_member_erased_emit(), plc.link_alumni_removed(core.link_event)
  from public, anon, authenticated, service_role;

select core.link_register_handler('alumni_job.removed', 'placement_alumni_referrals', 'placement', 'plc.link_alumni_removed');
select core.link_register_handler('alumni_member.erased', 'placement_alumni_referrals', 'placement', 'plc.link_alumni_removed');

commit;
