-- 0298b: the access log list also returns the named device ("Registrar desk") that 0298 stores on each entry.
begin;
drop function if exists public.access_events(bigint, uuid, text, text, text, text, timestamptz, timestamptz, timestamptz, bigint, int);
create or replace function public.access_events(
  p_school bigint default null, p_actor uuid default null, p_role text default null, p_kind text default null,
  p_entity text default null, p_q text default null, p_from timestamptz default null, p_to timestamptz default null,
  p_before_at timestamptz default null, p_before_id bigint default null, p_limit int default 50)
returns table (id bigint, at timestamptz, school_id bigint, campus text, actor_id uuid, actor_name text, actor_role text, kind text, action text,
               entity text, entity_id text, label text, diff jsonb, detail jsonb, email text, ip text, ua text, country text, ok boolean, masked boolean, device text)
language sql stable security definer set search_path = '' as $$
  select e.id, e.at, e.school_id, coalesce(nullif(s.short_name, ''), s.name), e.actor_id, e.actor_name, e.actor_role, e.kind, e.action,
         e.entity, e.entity_id, e.label, e.diff, e.detail, e.email, host(e.ip), e.ua, e.country, e.ok, e.secret is not null, e.device
    from public.access_event e join public.school s on s.id = e.school_id
   where e.school_id = any(app.access_scope(p_school))
     and (p_actor is null or e.actor_id = p_actor)
     and (p_role is null or e.actor_role = p_role)
     and (p_kind is null or e.kind = p_kind or (p_kind = 'sign_ins' and e.kind in ('sign_in', 'sign_in_failed', 'sign_out')))
     and (p_entity is null or e.entity = p_entity)
     and (p_q is null or e.label ilike '%' || p_q || '%' or e.actor_name ilike '%' || p_q || '%' or e.email ilike '%' || p_q || '%' or e.device ilike '%' || p_q || '%')
     and (p_from is null or e.at >= p_from) and (p_to is null or e.at < p_to)
     and (p_before_at is null or (e.at, e.id) < (p_before_at, p_before_id))
     and e.at > now() - interval '7 years'
   order by e.at desc, e.id desc
   limit least(greatest(coalesce(p_limit, 50), 1), 5000);
$$;
revoke all on function public.access_events(bigint, uuid, text, text, text, text, timestamptz, timestamptz, timestamptz, bigint, int) from public, anon;
grant execute on function public.access_events(bigint, uuid, text, text, text, text, timestamptz, timestamptz, timestamptz, bigint, int) to authenticated;
notify pgrst, 'reload schema';
commit;
