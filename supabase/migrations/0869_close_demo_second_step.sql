-- 0869: close the old demo bypass of the second step (owner, 9 Dec 2026). Since 0291 a login marked app_metadata.demo = true was
-- treated as having passed the second step. Demo data and demo logins are gone from live (7 Dec; no login carries the mark), so the
-- branch only stood as a way round two-step sign-in. Now every password session needs the second step, without exception.
create or replace function app.second_step_pending()
 returns boolean
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare k text := app.id_key(); memo text := current_setting('app.m_ssp', true); v boolean;
begin
  if memo is not null and length(memo) > 33 and left(memo, 32) = k then return substr(memo, 34)::boolean; end if;
  select case
    when j is null then false
    when j ->> 'aal' = 'aal2' then false
    when jsonb_typeof(j -> 'amr') <> 'array' then false
    when not exists (select 1 from jsonb_array_elements(j -> 'amr') a where a ->> 'method' = 'password') then false
    else not exists (select 1 from core.second_step_done d where d.session_id = nullif(j ->> 'session_id', '')::uuid)
  end into v
  from (select auth.jwt() as j) x;
  perform set_config('app.m_ssp', k || ':' || v::text, true);
  return v;
end $function$;

-- and drop the mark from any login that still has it
update auth.users set raw_app_meta_data = raw_app_meta_data - 'demo' where raw_app_meta_data ? 'demo';
