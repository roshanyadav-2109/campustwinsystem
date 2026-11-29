-- 0250b: access-log alerts also reach the institution's management (staff role from 0249), not only principals.
create or replace function app.access_alert(p_school bigint, p_dedupe text, p_title text, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select st.id from public.staff st where st.school_id = p_school and st.role::text in ('principal', 'management') loop
    perform public.notify_safe(p_school, 'access_alert', p_dedupe || ':' || r.id, null, r.id, null, '{}'::jsonb, p_title, p_body, '/dashboard/settings/access-log');
  end loop;
end $$;
