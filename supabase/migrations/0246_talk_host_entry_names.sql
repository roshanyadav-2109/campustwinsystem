-- TALK's own site also shows the person's institution ("Back to Westbridge City Campus") and their name. Rebased on 0244.
begin;
create or replace function public.talk_host_entry(p_label text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare sp public.talk_space; v_uid uuid := auth.uid(); p public.profile; v_slug text; v_base jsonb; v_sname text;
begin
  select * into sp from public.talk_space x where x.host_label = lower(btrim(coalesce(p_label, '')));
  if sp.id is null then return jsonb_build_object('exists', false); end if;
  v_base := jsonb_build_object('exists', true, 'name', sp.name, 'color', sp.color, 'description', sp.description, 'university', sp.university_id is not null,
                               'host', sp.host_label);
  if v_uid is null then return v_base || jsonb_build_object('signed_in', false, 'member', false); end if;
  select * into p from public.profile x where x.id = v_uid;
  -- a student's or staff member's own institution among the TALK's institutions (their home campus first)
  select s.slug, s.name into v_slug, v_sname from public.person_membership m join public.school s on s.id = m.school_id
   where m.user_id = v_uid and m.role::text in ('staff', 'student') and s.id in (select app.talk_space_schools(sp.id))
   order by (s.id = coalesce(p.active_campus_id, p.school_id)) desc, (m.role::text = 'staff') desc, s.id
   limit 1;
  -- a university's central admins act from the campus they have chosen
  if v_slug is null and p.university_id is not null and p.university_id = sp.university_id then
    select s.slug, s.name into v_slug, v_sname from public.school s where s.university_id = sp.university_id
     order by (s.id = coalesce(p.active_campus_id, p.school_id)) desc, s.id limit 1;
  end if;
  if v_slug is null then
    return v_base || jsonb_build_object('signed_in', true, 'member', false, 'reason', 'You''re not a member of ' || sp.name || '.');
  end if;
  return v_base || jsonb_build_object('signed_in', true, 'member', true, 'school', v_slug, 'school_name', v_sname, 'person', coalesce(nullif(btrim(p.full_name), ''), 'You'));
end $$;
revoke all on function public.talk_host_entry(text) from public;
grant execute on function public.talk_host_entry(text) to anon, authenticated;
commit;
notify pgrst, 'reload schema';
