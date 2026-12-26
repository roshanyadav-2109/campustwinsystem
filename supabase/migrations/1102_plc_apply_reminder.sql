-- 1102 Eternity Placement: remind eligible students who have not applied (27 December 2026). Needs 1100 (the notification wording).
-- In-product notification only (plc.notify keeps its own email switch, which is off unless the institution turns it on).
-- No new table: the notifications themselves say when a job was last reminded.

-- Who is still waiting: eligible for this job, never applied (a withdrawal is a decision, not a miss), inside the caller's student scope.
create or replace function plc._c_job_waiting(p_org uuid, p_job bigint) returns table (student_id bigint, user_id uuid, applied boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, s.user_id, exists (select 1 from plc.application a where a.org_id = p_org and a.job_id = p_job and a.student_id = s.id)
  from plc._c_eval(p_org, (select el.rules from plc.eligibility el where el.org_id = p_org and el.job_id = p_job), p_job, null) e
  join plc.student s on s.org_id = p_org and s.id = e.student_id
  where e.ok and plc._stu_scope_ok(p_org, s.campus, s.department, s.programme)
$$;
revoke all on function plc._c_job_waiting(uuid, bigint) from public, anon, authenticated;

create or replace function plc._c_job_open(p_job bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select j.status = 'open' and c.status <> 'blacklisted'
      and (d.id is null or (d.status = 'registration_open' and (d.registration_deadline is null or d.registration_deadline > now())))
    from plc.job j join plc.company c on c.id = j.company_id left join plc.drive d on d.id = j.drive_id where j.id = p_job), false)
$$;
revoke all on function plc._c_job_open(bigint) from public, anon, authenticated;

create or replace function plc.job_waiting(p_org uuid, p_job bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not coalesce(plc._c_job_write(p_org, p_job), false) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select jsonb_build_object('open', plc._c_job_open(p_job), 'eligible', count(*), 'applied', count(*) filter (where w.applied),
      'waiting', count(*) filter (where not w.applied and w.user_id is not null),
      'no_login', count(*) filter (where not w.applied and w.user_id is null),
      'last_at', (select max(n.created_at) from plc.notification n where n.org_id = p_org and n.kind = 'apply_reminder' and n.ref = 'apply:' || p_job))
    into v from plc._c_job_waiting(p_org, p_job) w;
  return v;
end $$;

-- The TPO head or a coordinator for that company. Once a day for each job.
create or replace function plc.job_remind(p_org uuid, p_job bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare w record; v_n integer := 0;
begin
  if not coalesce(plc._c_job_write(p_org, p_job), false) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(p_org);
  if not plc._c_job_open(p_job) then raise exception 'This job is not open for applications' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('plc.job_remind:' || p_job, 0));
  if exists (select 1 from plc.notification n where n.org_id = p_org and n.kind = 'apply_reminder' and n.ref = 'apply:' || p_job
              and n.created_at > now() - interval '24 hours') then
    raise exception 'A reminder for this job already went out in the last 24 hours' using errcode = '22023';
  end if;
  for w in select x.user_id from plc._c_job_waiting(p_org, p_job) x where not x.applied and x.user_id is not null loop
    perform plc.notify(p_org, w.user_id, 'apply_reminder', 'apply:' || p_job);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function plc.job_waiting(uuid, bigint), plc.job_remind(uuid, bigint) from public, anon;
grant execute on function plc.job_waiting(uuid, bigint), plc.job_remind(uuid, bigint) to authenticated;

notify pgrst, 'reload schema';
