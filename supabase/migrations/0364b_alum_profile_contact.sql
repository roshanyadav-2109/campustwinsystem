-- 0364b (package B): contact details the alumnus chose to share (email, phone) come through alum.profile_view, to the people their privacy
-- choice allows. Never to the office through this function (the office uses alum.reveal_contact, which is logged), never by default.
begin;

create or replace function alum.profile_view(p_org uuid, p_member bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_staff boolean := alum.is_staff(p_org); v_me bigint := alum.my_member(p_org); v_vb int; v_mates bigint[] := '{}';
  m alum.member; pj jsonb; v_all boolean; v_sh boolean; row_ jsonb; v_career jsonb := '[]'; v_study jsonb := '[]';
begin
  select to_jsonb(r) into row_ from alum._dir_rows(p_org) r where r.id = p_member;
  if row_ is null then return null; end if;
  select * into m from alum.member where id = p_member and org_id = p_org;
  select jsonb_object_agg(p.field, p.visible_to) into pj from alum.privacy p where p.member_id = p_member;
  if v_me is not null then select x.batch_year into v_vb from alum.member x where x.id = v_me; v_mates := alum._chapter_mates(p_org, v_me); end if;
  v_all := v_staff or coalesce(p_member = v_me, false); v_sh := p_member = any (v_mates);
  if alum._can(pj, 'employer', v_all, v_vb, m.batch_year, v_sh) then
    select coalesce(jsonb_agg(to_jsonb(c) - 'org_id' - 'member_id' order by c.is_current desc, c.from_date desc nulls last), '[]') into v_career from alum.career c where c.member_id = p_member;
  end if;
  if alum._can(pj, 'higher_studies', v_all, v_vb, m.batch_year, v_sh) then
    select coalesce(jsonb_agg(to_jsonb(s) - 'org_id' - 'member_id' order by s.year desc nulls last), '[]') into v_study from alum.study s where s.member_id = p_member;
  end if;
  return row_ || jsonb_strip_nulls(jsonb_build_object(
      'email', case when p_member = v_me or (not v_staff and alum._can(pj, 'email', false, v_vb, m.batch_year, v_sh)) then m.email end,
      'phone', case when p_member = v_me or (not v_staff and alum._can(pj, 'phone', false, v_vb, m.batch_year, v_sh)) then m.phone end))
    || jsonb_build_object('career', v_career, 'study', v_study,
    'bio', case when alum._can(pj, 'bio', v_all, v_vb, m.batch_year, v_sh) then m.bio end,
    'links', case when alum._can(pj, 'links', v_all, v_vb, m.batch_year, v_sh) then m.links else '{}'::jsonb end,
    'last_confirmed_at', m.last_confirmed_at);
end $$;

revoke all on function alum.profile_view(uuid, bigint) from public, anon;
grant execute on function alum.profile_view(uuid, bigint) to authenticated, service_role;
commit;
