-- 0382 (hotfix, Fable C1): password self-sign-up creates an already-confirmed login for ANY email,
-- which other products then link to that person's records by email. Until the proper fix (proof of
-- email or "no existing record anywhere" + excluding pw_signup logins from all email linking) lands,
-- refuse new password self-sign-ups. Google/Microsoft sign-up and institution-issued set-password links are unaffected.
create or replace function core.block_pw_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_app_meta_data ->> 'pw_signup', '') = 'true' then
    raise exception 'Sign-up with a password is paused. Please sign up with Google or Microsoft.' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function core.block_pw_signup() from public, anon, authenticated;
drop trigger if exists zz_block_pw_signup on auth.users;
create trigger zz_block_pw_signup before insert on auth.users for each row execute function core.block_pw_signup();
