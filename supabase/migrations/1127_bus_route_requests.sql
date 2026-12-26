-- 1127 Eternity Operations: asking for the school or college bus (27 December 2026).
-- A college student, or a parent in a school, asks in CampusTwin for a route and stop. The transport office accepts or
-- declines in Operations. Accepting makes the same rider row the office makes by hand (ops.student_transport), so the
-- bus fee follows exactly as before; a student already on the bus is never added again. All through the functions below.
create table if not exists ops.transport_request (
  id               bigint generated always as identity primary key,
  school_id        bigint not null references public.school(id) on delete cascade,
  student_id       bigint not null references public.student(id) on delete cascade,
  academic_year_id bigint not null references public.academic_year(id) on delete cascade,
  route_id         bigint not null references ops.route(id) on delete cascade,
  pickup_stop_id   bigint not null references ops.route_stop(id) on delete cascade,
  drop_stop_id     bigint not null references ops.route_stop(id) on delete cascade,
  status           text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  reason           text check (char_length(reason) <= 300),
  requested_by     uuid,
  decided_by       bigint references public.staff(id) on delete set null,
  decided_at       timestamptz,
  created_at       timestamptz not null default now()
);
create unique index if not exists transport_request_one_open on ops.transport_request (student_id, academic_year_id) where status = 'pending';
create index if not exists transport_request_list on ops.transport_request (school_id, academic_year_id, status, route_id);
alter table ops.transport_request enable row level security;
drop policy if exists tenant_isolation on ops.transport_request;
create policy tenant_isolation on ops.transport_request as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
revoke all on ops.transport_request from public, anon, authenticated;
grant all on ops.transport_request to service_role;
drop trigger if exists trg_log_change on ops.transport_request;
create trigger trg_log_change after insert or update or delete on ops.transport_request for each row execute function public.log_change('transport_request');

-- who may ask for this student: the student in a college or university, the parent in a school; bus switched on
create or replace function app.transport_may_ask(p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.not_device(), false) and coalesce(app.owns_student(p_student), false)
     and exists (select 1 from public.school s where s.id = public.current_school_id() and coalesce(s.modules ->> 'transport', 'true') <> 'false')
     and coalesce(case when public.is_higher_ed(public.current_school_id()) then app.me_student() = p_student else app.my_guardian_id() is not null end, false);
$$;
revoke all on function app.transport_may_ask(bigint) from public, anon;

create or replace function public.my_transport_request(p_student bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_year bigint := app.current_year_id();
begin
  if not app.transport_may_ask(p_student) then return jsonb_build_object('allowed', false); end if;
  return jsonb_build_object('allowed', true,
    'riding', exists (select 1 from ops.student_transport t where t.student_id = p_student and t.academic_year_id = v_year and t.is_active),
    'request', (select jsonb_build_object('id', q.id, 'status', q.status, 'reason', q.reason, 'route', r.code || ' ' || r.name,
                        'pickup', a.name, 'drop', b.name, 'on', (q.created_at at time zone 'Asia/Kolkata')::date)
                  from ops.transport_request q join ops.route r on r.id = q.route_id
                  join ops.route_stop a on a.id = q.pickup_stop_id join ops.route_stop b on b.id = q.drop_stop_id
                 where q.student_id = p_student and q.academic_year_id = v_year and q.status <> 'cancelled' order by q.id desc limit 1),
    'routes', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.code || ' ' || r.name, 'fee', r.annual_fee,
                   'stops', (select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'am', to_char(s.sched_am, 'HH24:MI'), 'pm', to_char(s.sched_pm, 'HH24:MI')) order by s.seq)
                               from ops.route_stop s where s.route_id = r.id)) order by r.code)
                 from ops.route r where r.school_id = v_school and r.is_active and exists (select 1 from ops.route_stop s where s.route_id = r.id)), '[]'::jsonb));
end $$;

create or replace function public.transport_request_send(p_student bigint, p_route bigint, p_pickup bigint, p_drop bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_year bigint := app.current_year_id(); v_id bigint; r ops.route; h record;
begin
  if not app.transport_may_ask(p_student) then raise exception 'You cannot ask for the bus here'; end if;
  if not exists (select 1 from public.student_enrollment e where e.student_id = p_student and e.academic_year_id = v_year and e.status = 'active') then
    raise exception 'This student is not enrolled this year';
  end if;
  select * into r from ops.route where id = p_route and school_id = v_school and is_active;
  if r.id is null then raise exception 'Choose a route'; end if;
  if (select count(*) from ops.route_stop s where s.route_id = r.id and s.id in (p_pickup, p_drop))
     <> (case when p_pickup = p_drop then 1 else 2 end) then raise exception 'Choose stops on this route'; end if;
  if exists (select 1 from ops.student_transport t where t.student_id = p_student and t.academic_year_id = v_year and t.is_active) then
    raise exception 'Already on the bus. Ask the transport office to change the route or stop';
  end if;
  if exists (select 1 from ops.transport_request q where q.student_id = p_student and q.academic_year_id = v_year and q.status = 'pending') then
    raise exception 'A request is already waiting';
  end if;
  if (select count(*) from ops.transport_request q where q.student_id = p_student and q.created_at > now() - interval '1 day') >= 5 then
    raise exception 'Too many requests today. Ask the transport office';
  end if;
  insert into ops.transport_request (school_id, student_id, academic_year_id, route_id, pickup_stop_id, drop_stop_id, requested_by)
  values (v_school, p_student, v_year, r.id, p_pickup, p_drop, auth.uid()) returning id into v_id;
  for h in select distinct u.staff_id from ops.ops_unit_staff u join public.staff sf on sf.id = u.staff_id and sf.left_on is null
            where u.unit_id = r.ops_unit_id and u.unit_role in ('head', 'staff') and u.starts_on <= current_date and (u.ends_on is null or u.ends_on >= current_date)
            limit 10 loop
    perform public.notify_safe(v_school, 'announcement', 'busreq:' || v_id || ':' || h.staff_id, null, h.staff_id, null,
      jsonb_build_object('route', r.code || ' ' || r.name), 'Bus asked for', 'A student asked for route {route}. See Riders.', '/ops/transport/riders');
  end loop;
  return v_id;
end $$;

create or replace function public.transport_request_cancel(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare q ops.transport_request;
begin
  select * into q from ops.transport_request where id = p_id and school_id = public.current_school_id() for update;
  if q.id is null or not app.transport_may_ask(q.student_id) then raise exception 'Unknown request'; end if;
  if q.status <> 'pending' then raise exception 'This request is already answered'; end if;
  update ops.transport_request set status = 'cancelled' where id = q.id;
end $$;

-- the same people who may write the rider row by hand
create or replace function app.transport_may_decide(p_route bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.ops_transport_admin(), false) or coalesce(app.is_transport_head(), false) or coalesce(app.is_transport_admin(), false)
      or p_route in (select app.ops_my_routes('staff'));
$$;
revoke all on function app.transport_may_decide(bigint) from public, anon;

create or replace function public.ops_transport_requests()
returns table (id bigint, student_name text, admission_no text, route text, pickup text, dropping text, status text, reason text, asked_on date, can_decide boolean)
language sql stable security definer set search_path = '' as $$
  select q.id, s.full_name, s.admission_no, r.code || ' ' || r.name, a.name, b.name, q.status, q.reason,
         (q.created_at at time zone 'Asia/Kolkata')::date, app.transport_may_decide(q.route_id)
    from ops.transport_request q join public.student s on s.id = q.student_id join ops.route r on r.id = q.route_id
    join ops.route_stop a on a.id = q.pickup_stop_id join ops.route_stop b on b.id = q.drop_stop_id
   where q.school_id = public.current_school_id() and q.academic_year_id = app.current_year_id()
     and (q.status = 'pending' or (q.status in ('accepted', 'declined') and q.decided_at > now() - interval '14 days'))
     and (coalesce(app.ops_transport_reader(), false) or app.transport_may_decide(q.route_id) or q.route_id in (select app.ops_my_routes('viewer')))
   order by (q.status = 'pending') desc, q.created_at limit 300;
$$;

create or replace function public.ops_transport_request_step(p_id bigint, p_step text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare q ops.transport_request; v_route text;
begin
  select * into q from ops.transport_request where id = p_id and school_id = public.current_school_id() for update;
  if q.id is null or not coalesce(app.transport_may_decide(q.route_id), false) then raise exception 'Only the transport office of this route can do this'; end if;
  if q.status <> 'pending' then raise exception 'This request is already answered'; end if;
  if p_step = 'accept' then
    if q.academic_year_id <> app.current_year_id() then raise exception 'This request is from another year'; end if;
    if not exists (select 1 from public.student_enrollment e where e.student_id = q.student_id and e.academic_year_id = q.academic_year_id and e.status = 'active') then
      raise exception 'This student is not enrolled this year';
    end if;
    if exists (select 1 from ops.student_transport t where t.student_id = q.student_id and t.academic_year_id = q.academic_year_id and t.is_active) then
      raise exception 'This student is already on the bus. Decline the request';
    end if;
    insert into ops.student_transport (school_id, student_id, academic_year_id, route_id, pickup_stop_id, drop_stop_id, is_active)
    values (q.school_id, q.student_id, q.academic_year_id, q.route_id, q.pickup_stop_id, q.drop_stop_id, true)
    on conflict (student_id, academic_year_id) do update set route_id = excluded.route_id, pickup_stop_id = excluded.pickup_stop_id,
      drop_stop_id = excluded.drop_stop_id, is_active = true;
  elsif p_step = 'decline' then
    if nullif(btrim(p_note), '') is null then raise exception 'Say why it is declined'; end if;
  else raise exception 'That step is not possible';
  end if;
  update ops.transport_request set status = case p_step when 'accept' then 'accepted' else 'declined' end,
         reason = left(nullif(btrim(p_note), ''), 300), decided_by = app.my_staff_id(), decided_at = now() where id = q.id;
  select code || ' ' || name into v_route from ops.route where id = q.route_id;
  perform public.notify_family(q.school_id, 'announcement', 'busreq:' || q.id || ':' || p_step, q.student_id,
    jsonb_build_object('route', v_route),
    case p_step when 'accept' then 'Bus request accepted' else 'Bus request declined' end,
    case p_step when 'accept' then 'You are on bus route {route}.' else 'The request for route {route} was declined: ' || left(btrim(p_note), 200) end,
    '/dashboard/transport');
end $$;

revoke all on function public.my_transport_request(bigint), public.transport_request_send(bigint, bigint, bigint, bigint), public.transport_request_cancel(bigint),
  public.ops_transport_requests(), public.ops_transport_request_step(bigint, text, text) from public, anon;
grant execute on function public.my_transport_request(bigint), public.transport_request_send(bigint, bigint, bigint, bigint), public.transport_request_cancel(bigint),
  public.ops_transport_requests(), public.ops_transport_request_step(bigint, text, text) to authenticated;

notify pgrst, 'reload schema';
