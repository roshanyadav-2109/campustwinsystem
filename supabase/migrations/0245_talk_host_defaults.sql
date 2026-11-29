-- TALK addresses follow the TALK's short name ("TALK MIT": talkmit), not the institution's full name when its short name
-- field holds the whole name. Rebased on 0244; the two sample addresses made from full names are redone.
begin;
create or replace function app.talk_host_default(p_space bigint) returns text
language plpgsql stable security definer set search_path = '' as $$
declare sp public.talk_space; v_short text; v_name text; v_base text; v_try text; n int := 1;
begin
  select * into sp from public.talk_space where id = p_space;
  if sp.university_id is not null then select u.short_name, u.name into v_short, v_name from public.university u where u.id = sp.university_id;
  else select s.short_name, s.name into v_short, v_name from public.school s where s.id = sp.school_id; end if;
  -- the same short form the default TALK name uses ("TALK SNU": snu)
  v_base := lower(regexp_replace(regexp_replace(app.talk_default_name(v_short, v_name), '^TALK\s*', ''), '[^A-Za-z0-9]', '', 'g'));
  if char_length(v_base) < 2 then v_base := 'space' || sp.id; end if;
  v_base := left('talk' || v_base, 36);
  v_try := v_base;
  while app.talk_host_taken(v_try, p_space) is not null and n < 200 loop
    n := n + 1; v_try := v_base || n;
  end loop;
  return v_try;
end $$;
revoke all on function app.talk_host_default(bigint) from public, anon, authenticated;

do $$ declare r record; begin
  for r in select id from public.talk_space where char_length(host_label) > 24 order by id loop
    update public.talk_space set host_label = app.talk_host_default(r.id) where id = r.id;
    perform app.talk_sync(r.id);
  end loop;
end $$;
commit;
