-- 0593 Product links (LINK-D, part 4): placement_alumni_referrals.
-- Alumni "referral offers" (alum.job with job_type 'referral_offer': an alumnus offers to refer students at their company),
-- once approved by the alumni office, reach the Placement office as plc.referral rows (source_product 'alumni',
-- source_ref 'alum-job:<id>', the key 0412's plc.import_alumni_referrals reserved). The office links an offer to one of
-- its jobs (it then shows under "Alumni referrals" on that job, 0412) or marks it forwarded / closed.
--   Alumni   trigger alum.link_job_emit on alum.job      emits alumni_job.referral when an offer is approved, closed or edited
--   Placement plc.link_alumni_referral(event)            handler: upserts the referral (never reopens what the office closed)
--   Placement plc.link_referrals(org) / plc.link_referral_set(org, id, job, status)   the office screen
-- Settings: {"job_types": ["referral_offer"]} (add "job" / "internship" to pass every alumni job post as well).
-- Only the alumnus' name, batch and company cross over; never their email or phone (students reach them through Alumni).

begin;

select core.link_register('placement_alumni_referrals', 'alumni', 'placement', 'Alumni referral offers to the placement office',
  'Referral offers that alumni post in Eternity Alumni (once the alumni office approves them) reach the Placement office, which can attach them to a placement job.',
  '{"job_types": ["referral_offer"]}'::jsonb, 60::smallint);

-- ------------------------------------------------------------ Alumni: source
create or replace function alum.link_job_emit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_acc uuid; v_types jsonb; m alum.member;
begin
  if new.moderation <> 'approved' then return null; end if;
  if tg_op = 'UPDATE' and old.moderation = 'approved' and old.status is not distinct from new.status and old.title is not distinct from new.title
     and old.company is not distinct from new.company and old.location is not distinct from new.location and old.description is not distinct from new.description
     and old.job_type is not distinct from new.job_type then
    return null;
  end if;
  v_acc := core.account_of_org(new.org_id);
  if v_acc is null or not core.link_on(v_acc, 'placement_alumni_referrals') then return null; end if;
  v_types := coalesce(core.link_settings(v_acc, 'placement_alumni_referrals') -> 'job_types', '["referral_offer"]'::jsonb);
  if not (v_types ? new.job_type) then return null; end if;
  select * into m from alum.member where id = new.member_id and org_id = new.org_id;
  perform core.emit_link_event(new.org_id, 'alumni', 'alumni_job.referral', jsonb_build_object(
      'job_id', new.id, 'title', new.title, 'company', new.company, 'location', new.location, 'job_type', new.job_type,
      'apply_url', new.apply_url, 'description', left(new.description, 500), 'status', new.status,
      'alumnus', jsonb_strip_nulls(jsonb_build_object('name', m.full_name, 'batch_year', m.batch_year, 'company', coalesce(m.company, new.company), 'member_id', m.id))),
    'alumni_job.referral:' || new.id || ':' || new.status || ':' || md5(concat_ws('|', new.title, new.company, new.location, new.description, new.job_type)));
  return null;
end $$;
drop trigger if exists zz_link_referral on alum.job;
create trigger zz_link_referral after insert or update on alum.job for each row execute function alum.link_job_emit();

-- ------------------------------------------------------------ Placement: handler
create or replace function plc.link_alumni_referral(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_id bigint; p jsonb := p_event.payload; v_note text;
begin
  select o.id into v_org from core.organisation o
   where o.id in (select x from core.account_orgs(p_event.account_id, 'placement') x) order by o.created_at, o.id limit 1;
  if v_org is null then return jsonb_build_object('skipped', 'no placement organisation'); end if;
  if nullif(p ->> 'job_id', '') is null then return jsonb_build_object('skipped', 'no job'); end if;
  v_note := left(concat_ws(E'\n',
      coalesce(p ->> 'title', 'Referral offer') || ' at ' || coalesce(p ->> 'company', 'their company') || coalesce(' (' || (p ->> 'location') || ')', ''),
      nullif(p ->> 'description', ''), case when p ->> 'apply_url' like 'https://%' then 'Apply: ' || (p ->> 'apply_url') end), 1000);
  insert into plc.referral (org_id, job_id, student_id, alumnus_ref, note, status, source_product, source_ref)
  values (v_org, null, null, coalesce(p -> 'alumnus', '{}'::jsonb), v_note, case when p ->> 'status' = 'closed' then 'closed' else 'received' end,
          'alumni', 'alum-job:' || (p ->> 'job_id'))
  on conflict (org_id, source_product, source_ref) do update
    set alumnus_ref = excluded.alumnus_ref, note = excluded.note,
        status = case when excluded.status = 'closed' then 'closed' else plc.referral.status end, updated_at = now()
  returning id into v_id;
  return jsonb_build_object('referral', v_id);
end $$;

-- ------------------------------------------------------------ Placement: the office screen
create or replace function plc.link_referrals(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(plc._rec_office(p_org), false) then return null; end if;
  return jsonb_build_object(
    'on', core.link_on_org(p_org, 'placement_alumni_referrals'),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'alumnus', r.alumnus_ref, 'note', r.note, 'status', r.status,
               'job_id', r.job_id, 'job', (select j.title from plc.job j where j.org_id = r.org_id and j.id = r.job_id), 'at', r.created_at, 'updated_at', r.updated_at)
               order by (r.status = 'closed'), r.updated_at desc)
             from plc.referral r where r.org_id = p_org and r.source_product = 'alumni'), '[]'::jsonb),
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'title', j.title, 'company', (select c.name from plc.company c where c.id = j.company_id)) order by j.created_at desc)
             from (select * from plc.job j where j.org_id = p_org and j.status in ('open', 'pending', 'draft') order by j.created_at desc limit 200) j), '[]'::jsonb));
end $$;

create or replace function plc.link_referral_set(p_org uuid, p_id bigint, p_job bigint, p_status text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(plc._rec_office(p_org), false) then return 'Only the placement office can change this.'; end if;
  if p_status is not null and p_status not in ('received', 'forwarded', 'closed') then return 'Choose a valid status.'; end if;
  if p_job is not null and not exists (select 1 from plc.job j where j.org_id = p_org and j.id = p_job) then return 'Job not found.'; end if;
  update plc.referral set job_id = p_job, status = coalesce(p_status, status), updated_at = now()
   where org_id = p_org and id = p_id and source_product = 'alumni';
  if not found then return 'Referral not found.'; end if;
  return null;
end $$;

revoke all on function alum.link_job_emit(), plc.link_alumni_referral(core.link_event) from public, anon, authenticated, service_role;
revoke all on function plc.link_referrals(uuid), plc.link_referral_set(uuid, bigint, bigint, text) from public, anon;
grant execute on function plc.link_referrals(uuid), plc.link_referral_set(uuid, bigint, bigint, text) to authenticated;
select core.link_register_handler('alumni_job.referral', 'placement_alumni_referrals', 'placement', 'plc.link_alumni_referral');

commit;
notify pgrst, 'reload schema';
