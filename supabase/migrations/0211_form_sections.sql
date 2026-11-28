-- The sections a member of staff may send a form to (all of them for the office), for the form builder.
begin;
create or replace function public.form_sections()
returns table (id bigint, label text)
language sql stable security definer set search_path = '' as $$
  select s.id, c.name || '-' || s.name from public.section s join public.class c on c.id = s.class_id
  where s.school_id = public.current_school_id() and app.my_staff_id() is not null
    and (coalesce(app.is_admin_scope(), false) or s.id = any(app.form_reach()))
  order by c.level, c.name, s.name;
$$;
revoke all on function public.form_sections() from public, anon;
grant execute on function public.form_sections() to authenticated;
commit;
notify pgrst, 'reload schema';
