-- Desk demo: three canned replies for everyone on the demo desk, so the canned-reply picker on a request shows in the demo.
-- Runs as one more demo extension (desk.demo_rebuild calls every desk.demo_extend_* after the set-up; the nightly wipe
-- removes them with the rest of the demo organisation). Demo organisation only.
create or replace function desk.demo_extend_zz_canned(p_org uuid, p_users jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from desk.demo_site where org_id = p_org) then raise exception 'Demo organisation only'; end if;
  insert into desk.canned (org_id, name, body, scope, owner_id)
  select p_org, x.name, x.body, 'org', nullif(p_users->>'admin', '')::uuid
  from (values
    ('Received, looking into it', E'Dear {requester},\n\nThank you for writing to us. We have received your request {number} and are looking into it. We will update you here as soon as we have news.\n\nRegards,\n{agent}, {org}'),
    ('Need more details', E'Dear {requester},\n\nTo help with {number}, could you please reply with a few more details (for example your roll number, the date, and a screenshot or receipt if you have one)?\n\nRegards,\n{agent}, {org}'),
    ('Resolved', E'Dear {requester},\n\nThis has now been done, so we are marking {number} as resolved. If anything is still not right, reply here or reopen the request from your tracking link.\n\nRegards,\n{agent}, {org}')
  ) as x(name, body)
  where not exists (select 1 from desk.canned c where c.org_id = p_org and c.name = x.name);
end $$;

revoke all on function desk.demo_extend_zz_canned(uuid, jsonb) from public, anon, authenticated;

-- fill the current demo now (the nightly rebuild keeps it from here)
do $$
declare v_org uuid; v_admin uuid;
begin
  select org_id into v_org from desk.demo_site limit 1;
  if v_org is null then return; end if;
  select user_id into v_admin from desk.role_grant where org_id = v_org and role = 'desk_admin' limit 1;
  perform desk.demo_extend_zz_canned(v_org, jsonb_build_object('admin', v_admin));
end $$;
