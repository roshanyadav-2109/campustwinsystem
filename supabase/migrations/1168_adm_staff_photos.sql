-- The photo of each colleague in Admissions (the Google picture they signed in with), for lists and filters that show a face beside the name.
create or replace function adm.staff_photos(p_org uuid) returns table(user_id uuid, photo text)
language sql stable security definer set search_path to '' as $$
  select p.user_id, u.raw_user_meta_data ->> 'avatar_url'
    from adm.staff_people(p_org) p join auth.users u on u.id = p.user_id
   where u.raw_user_meta_data ->> 'avatar_url' like 'https://%'
$$;
revoke all on function adm.staff_photos(uuid) from public, anon;
grant execute on function adm.staff_photos(uuid) to authenticated, service_role;
