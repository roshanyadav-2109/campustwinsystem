-- The endpoint passes the request headers; the header name chosen in Settings is looked up here
-- (the name belongs to the institution, so the route cannot know it). Then the normal ingest runs.
begin;
create or replace function public.meritto_ingest_h(p_token text, p_headers jsonb, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  select header_name into v_name from public.meritto_setting
   where enabled and token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
  return public.meritto_ingest(p_token, case when v_name is null then null else p_headers ->> lower(v_name) end, p_body);
end $$;
revoke all on function public.meritto_ingest_h(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.meritto_ingest_h(text, jsonb, jsonb) to service_role;
commit;
