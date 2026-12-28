-- 1163: the drawing for the sign-in page. Run after the migration; changes nothing (rolled back).
begin;
do $$
declare v_school bigint; v_uni bigint; v text;
begin
  if (select count(*) from information_schema.columns where table_schema = 'public' and table_name in ('school', 'university')
      and column_name = 'login_art_url' and data_type = 'text' and is_nullable = 'YES') <> 2 then raise exception '1163: a column is missing'; end if;
  -- signed out, nobody can write it: only the console (service role) does
  if has_column_privilege('anon', 'public.school', 'login_art_url', 'UPDATE') and not (select relrowsecurity from pg_class where oid = 'public.school'::regclass) then
    raise exception '1163: school is open to everybody'; end if;
  select id into v_school from public.school order by id limit 1;
  if v_school is not null then
    update public.school set login_art_url = 'https://example.org/a.webp' where id = v_school returning login_art_url into v;
    if v is distinct from 'https://example.org/a.webp' then raise exception '1163: a school''s drawing is not kept'; end if;
    update public.school set login_art_url = null where id = v_school returning login_art_url into v;
    if v is not null then raise exception '1163: a school''s drawing is not removed'; end if;
  end if;
  select id into v_uni from public.university order by id limit 1;
  if v_uni is not null then
    update public.university set login_art_url = 'https://example.org/b.webp' where id = v_uni returning login_art_url into v;
    if v is distinct from 'https://example.org/b.webp' then raise exception '1163: a university''s drawing is not kept'; end if;
  end if;
  raise notice '1163 ok';
end $$;
rollback;
