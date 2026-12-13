-- =============================================================================
-- 1002 Console activity log: the IP address and device on the lines the database writes itself (1001: team changes,
-- ticket replies). The console server sends them on each call as request headers (x-console-ip, x-console-session,
-- x-console-agent), which PostgREST hands to the database in request.headers. They are only recorded, never trusted for access.
-- Self-test: scripts/test-1002.sql. Idempotent.
-- =============================================================================
begin;

create or replace function console._log(p_by text, p_area text, p_action text, p_target text, p_detail jsonb default null, p_ok boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
declare h jsonb; v_session uuid; v_dev text;
begin
  begin h := current_setting('request.headers', true)::jsonb; exception when others then h := null; end;
  begin v_session := nullif(h->>'x-console-session', '')::uuid; exception when others then v_session := null; end;
  if v_session is not null then
    select coalesce(d.name, nullif(concat_ws(' on ', d.browser, d.os), '')) into v_dev
      from core.device_session ds join core.device d on d.id = ds.device_id where ds.session_id = v_session;
  end if;
  insert into console.activity (actor_email, actor_name, roles, area, action, target, detail, ok, ip, device, user_agent)
  values (console._email(p_by), (select m.full_name from console.member m where m.email = console._email(p_by)), console._roles(p_by),
          p_area, left(p_action, 200), left(p_target, 300), p_detail, p_ok,
          left(nullif(h->>'x-console-ip', ''), 64), left(v_dev, 120), left(nullif(h->>'x-console-agent', ''), 300));
end $$;

revoke all on function console._log(text, text, text, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function console._log(text, text, text, text, jsonb, boolean) to service_role;

commit;
