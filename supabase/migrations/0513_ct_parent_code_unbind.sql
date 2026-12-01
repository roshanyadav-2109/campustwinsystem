-- 0513 (CT-E): a parent login made with a password through a parent code (0511, unproven: pw_signup, email_proven=false) is
-- linked to the child by login id only. If that login's email is later proven (a Google / Microsoft sign-in with the email in
-- any Eternity product: core.neutralise_login / email proof), the person proving it may not be the one who used the code, so the
-- links made by password-path codes are taken off that login (membership and profile), and the codes are marked so the office
-- sees it. The guardian record and its child link stay for the office; the real parent asks for a new code.
-- Trigger on auth.users, so it holds whatever path proves the email. Idempotent.

create or replace function public._ct_parent_unbind() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if core.login_unproven(old.raw_app_meta_data) and not core.login_unproven(new.raw_app_meta_data) then
    for r in select p.id, p.guardian_id, p.school_id from public.parent_code p where p.used_by = new.id and p.used_how = 'password' loop
      delete from public.person_membership m where m.user_id = new.id and m.guardian_id = r.guardian_id;
      delete from public.profile pr where pr.id = new.id and pr.guardian_id = r.guardian_id;
      update public.parent_code set used_how = 'password', revoked_at = coalesce(revoked_at, now()),
             label = left(coalesce(label, '') || ' (unlinked: the login''s email was proven by a Google or Microsoft sign-in)', 200)
       where id = r.id;
    end loop;
  end if;
  return new;
end $$;
revoke all on function public._ct_parent_unbind() from public, anon, authenticated;
drop trigger if exists zz_ct_parent_unbind on auth.users;
create trigger zz_ct_parent_unbind after update of raw_app_meta_data on auth.users for each row execute function public._ct_parent_unbind();
