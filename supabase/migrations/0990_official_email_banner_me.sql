-- 0990 The CampusTwin banner asks about the signed-in campus without knowing its organisation id (0988 follow-up). Idempotent.
begin;
create or replace function public.office_email_check_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid;
begin
  if auth.uid() is null then return jsonb_build_object('warn', false); end if;
  select s.org_id into v_org from public.school s where s.id = public.current_school_id();
  if v_org is null then return jsonb_build_object('warn', false); end if;
  return public.office_email_check(v_org);
end $$;
revoke all on function public.office_email_check_me() from public, anon;
grant execute on function public.office_email_check_me() to authenticated, service_role;
commit;
notify pgrst, 'reload schema';
