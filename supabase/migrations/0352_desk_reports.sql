-- Eternity Desk, package C (0352): reports. Plain SQL functions returning aggregated rows (paginated by design: one row per bucket),
-- each checking the caller's role itself. Needs 0351 (clock columns), 0349 (ticket_type, team_unit, ref), 0346 (roles, can_see_ticket).
--
-- WHO. Reports are read by desk admins, team leads and people given the viewer role explicitly (an ordinary agent does not see them).
-- CONFIDENTIAL CASES. Totals count every ticket, so the figures are complete; any list of tickets (breach list) goes through
--   desk.can_see_ticket, and the number of tickets left out is returned separately, so nobody sees what they may not open.
-- TIMES. Working minutes stamped by the clock trigger (respond_minutes_used, resolve_minutes_used), so no report loops over calendars.
-- DATES. Day boundaries are India time. A "cohort" report counts tickets created in the period and what became of them.
begin;

create or replace function desk._can_report(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select desk.has_role(p_org, 'team_lead')
      or (desk.has_role(p_org, 'viewer') and exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'viewer'))
$$;

-- Volume received and resolved, grouped by day, type, category, team, campus or kind.
create or replace function desk.report_volume(p_org uuid, p_from date, p_to date, p_by text)
returns table (bucket text, received integer, resolved integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not desk._can_report(p_org) then raise exception 'You cannot see reports'; end if;
  if p_by not in ('day', 'type', 'category', 'team', 'campus', 'kind') then raise exception 'Choose how to group'; end if;
  return query
  select k.bucket, count(*)::int, (count(*) filter (where k.done))::int
  from (
    select case p_by
             when 'day' then to_char((t.created_at at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD')
             when 'type' then coalesce(tt.name, 'No type')
             when 'category' then coalesce(c.name, 'No subject')
             when 'team' then coalesce(tu.name, 'No team')
             when 'campus' then coalesce(t.campus_ref, 'No campus')
             else t.kind end as bucket,
           t.resolved_at is not null as done
    from desk.ticket t
    left join desk.ticket_type tt on tt.id = t.type_id and tt.org_id = t.org_id
    left join desk.category c on c.id = t.category_id and c.org_id = t.org_id
    left join desk.team_unit tu on tu.id = t.team_id and tu.org_id = t.org_id
    where t.org_id = p_org and t.merged_into is null
      and (t.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
  ) k
  group by k.bucket order by case when p_by = 'day' then k.bucket end, count(*) desc, k.bucket
  limit 400;
end $$;

-- How old the open tickets are.
create or replace function desk.report_ageing(p_org uuid)
returns table (bucket text, sort integer, tickets integer, overdue integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not desk._can_report(p_org) then raise exception 'You cannot see reports'; end if;
  return query
  select b.label, b.ord, count(t.id)::int, (count(t.id) filter (where t.resolve_due < now() and t.paused_at is null))::int
  from (values ('Under 1 day', 1, 0, 1), ('1 to 3 days', 2, 1, 3), ('3 to 7 days', 3, 3, 7), ('7 to 14 days', 4, 7, 14), ('14 to 30 days', 5, 14, 30), ('Over 30 days', 6, 30, 100000)) b (label, ord, lo, hi)
  left join desk.ticket t on t.org_id = p_org and t.status not in ('resolved', 'closed') and t.merged_into is null
       and t.created_at <= now() - make_interval(days => b.lo) and t.created_at > now() - make_interval(days => b.hi)
  group by b.label, b.ord order by b.ord;
end $$;

-- First response and resolution times (working minutes): median and 90th percentile.
create or replace function desk.report_times(p_org uuid, p_from date, p_to date, p_by text default 'all')
returns table (bucket text, responded integer, respond_median integer, respond_p90 integer, resolved integer, resolve_median integer, resolve_p90 integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not desk._can_report(p_org) then raise exception 'You cannot see reports'; end if;
  if p_by not in ('all', 'type', 'team', 'kind', 'priority') then raise exception 'Choose how to group'; end if;
  return query
  select k.bucket,
         (count(k.rm))::int, round(percentile_cont(0.5) within group (order by k.rm))::int, round(percentile_cont(0.9) within group (order by k.rm))::int,
         (count(k.sm))::int, round(percentile_cont(0.5) within group (order by k.sm))::int, round(percentile_cont(0.9) within group (order by k.sm))::int
  from (
    select case p_by when 'type' then coalesce(tt.name, 'No type') when 'team' then coalesce(tu.name, 'No team') when 'kind' then t.kind
                     when 'priority' then t.priority else 'All tickets' end as bucket,
           t.respond_minutes_used as rm, t.resolve_minutes_used as sm
    from desk.ticket t
    left join desk.ticket_type tt on tt.id = t.type_id and tt.org_id = t.org_id
    left join desk.team_unit tu on tu.id = t.team_id and tu.org_id = t.org_id
    where t.org_id = p_org and t.merged_into is null
      and (t.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
  ) k
  group by k.bucket order by count(*) desc, k.bucket limit 200;
end $$;

-- Service-level attainment for tickets created in the period.
create or replace function desk.report_sla(p_org uuid, p_from date, p_to date)
returns table (clock text, met integer, breached integer, running integer, attainment numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not desk._can_report(p_org) then raise exception 'You cannot see reports'; end if;
  return query
  with t as (
    select * from desk.ticket x
    where x.org_id = p_org and x.merged_into is null and (x.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to)
  select 'First response'::text,
         (count(*) filter (where first_response_at is not null and first_response_at <= respond_due))::int,
         (count(*) filter (where (first_response_at is not null and first_response_at > respond_due) or (first_response_at is null and (respond_breached_at is not null or (respond_due < now() and paused_at is null)))))::int,
         (count(*) filter (where first_response_at is null and respond_breached_at is null and (respond_due >= now() or paused_at is not null)))::int,
         round(100.0 * count(*) filter (where first_response_at is not null and first_response_at <= respond_due)
               / nullif(count(*) filter (where first_response_at is not null or respond_breached_at is not null or (respond_due < now() and paused_at is null)), 0), 1)
  from t where respond_due is not null
  union all
  select 'Resolution'::text,
         (count(*) filter (where resolved_at is not null and resolved_at <= resolve_due))::int,
         (count(*) filter (where (resolved_at is not null and resolved_at > resolve_due) or (resolved_at is null and (resolve_breached_at is not null or (resolve_due < now() and paused_at is null)))))::int,
         (count(*) filter (where resolved_at is null and resolve_breached_at is null and (resolve_due >= now() or paused_at is not null)))::int,
         round(100.0 * count(*) filter (where resolved_at is not null and resolved_at <= resolve_due)
               / nullif(count(*) filter (where resolved_at is not null or resolve_breached_at is not null or (resolve_due < now() and paused_at is null)), 0), 1)
  from t where resolve_due is not null;
end $$;

-- Breach list: only tickets the caller may open; the others are counted in report_breaches_hidden.
create or replace function desk.report_breaches(p_org uuid, p_from date, p_to date, p_limit integer default 100)
returns table (ticket_id bigint, ref text, subject text, clock text, due timestamptz, late_minutes integer, status text, assignee_id uuid, team text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not desk._can_report(p_org) then raise exception 'You cannot see reports'; end if;
  return query
  select t.id, t.ref, t.subject, b.clock, b.due, greatest(0, floor(extract(epoch from (coalesce(b.done_at, now()) - b.due)) / 60))::int, t.status, t.assignee_id, tu.name
  from desk.ticket t
  cross join lateral (values ('First response', t.respond_due, t.first_response_at, t.respond_breached_at), ('Resolution', t.resolve_due, t.resolved_at, t.resolve_breached_at)) b (clock, due, done_at, bat)
  left join desk.team_unit tu on tu.id = t.team_id and tu.org_id = t.org_id
  where t.org_id = p_org and t.merged_into is null and b.due is not null
    and (t.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
    and ((b.done_at is not null and b.done_at > b.due) or (b.done_at is null and t.status not in ('resolved', 'closed') and (b.bat is not null or (b.due < now() and t.paused_at is null))))
    and desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id)
  order by 6 desc, t.id
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
end $$;

create or replace function desk.report_breaches_hidden(p_org uuid, p_from date, p_to date) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare n integer;
begin
  if not desk._can_report(p_org) then raise exception 'You cannot see reports'; end if;
  select count(*)::int into n
  from desk.ticket t
  cross join lateral (values (t.respond_due, t.first_response_at, t.respond_breached_at), (t.resolve_due, t.resolved_at, t.resolve_breached_at)) b (due, done_at, bat)
  where t.org_id = p_org and t.merged_into is null and b.due is not null
    and (t.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
    and ((b.done_at is not null and b.done_at > b.due) or (b.done_at is null and t.status not in ('resolved', 'closed') and (b.bat is not null or (b.due < now() and t.paused_at is null))))
    and not desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id);
  return n;
end $$;

-- Headline figures for the strip at the top of the reports page.
create or replace function desk.report_summary(p_org uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not desk._can_report(p_org) then raise exception 'You cannot see reports'; end if;
  select jsonb_build_object(
    'received', count(*),
    'resolved', count(*) filter (where t.resolved_at is not null),
    'open_now', count(*) filter (where t.status not in ('resolved', 'closed')),
    'reopened', count(*) filter (where t.reopen_count > 0),
    'resolved_total_for_reopen', count(*) filter (where t.resolved_at is not null or t.reopen_count > 0),
    'respond_median', round(percentile_cont(0.5) within group (order by t.respond_minutes_used)),
    'respond_p90', round(percentile_cont(0.9) within group (order by t.respond_minutes_used)),
    'resolve_median', round(percentile_cont(0.5) within group (order by t.resolve_minutes_used)),
    'resolve_p90', round(percentile_cont(0.9) within group (order by t.resolve_minutes_used)),
    'csat_avg', (select round(avg(c.score), 2) from desk.csat c join desk.ticket x on x.id = c.ticket_id
                  where c.org_id = p_org and (x.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to),
    'csat_n', (select count(*) from desk.csat c join desk.ticket x on x.id = c.ticket_id
                  where c.org_id = p_org and (x.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to))
  into r
  from desk.ticket t
  where t.org_id = p_org and t.merged_into is null and (t.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to;
  return r;
end $$;

-- Who is carrying what.
create or replace function desk.report_workload(p_org uuid)
returns table (user_id uuid, email text, open_tickets integer, overdue integer, resolved_30d integer, resolve_median integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not desk._can_report(p_org) then raise exception 'You cannot see reports'; end if;
  return query
  select t.assignee_id, coalesce(u.email::text, 'Unknown'),
         (count(*) filter (where t.status not in ('resolved', 'closed')))::int,
         (count(*) filter (where t.status not in ('resolved', 'closed') and t.paused_at is null and t.resolve_due < now()))::int,
         (count(*) filter (where t.resolved_at > now() - interval '30 days'))::int,
         round(percentile_cont(0.5) within group (order by t.resolve_minutes_used) filter (where t.resolved_at > now() - interval '30 days'))::int
  from desk.ticket t left join auth.users u on u.id = t.assignee_id
  where t.org_id = p_org and t.assignee_id is not null and t.merged_into is null
    and (t.status not in ('resolved', 'closed') or t.resolved_at > now() - interval '30 days')
  group by t.assignee_id, u.email order by 3 desc, 2 limit 200;
end $$;

-- Satisfaction by week.
create or replace function desk.report_csat(p_org uuid, p_from date, p_to date)
returns table (week date, ratings integer, average numeric, low integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not desk._can_report(p_org) then raise exception 'You cannot see reports'; end if;
  return query
  select date_trunc('week', c.created_at at time zone 'Asia/Kolkata')::date, count(*)::int, round(avg(c.score), 2), (count(*) filter (where c.score <= 2))::int
  from desk.csat c
  where c.org_id = p_org and (c.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
  group by 1 order by 1 limit 200;
end $$;

-- Statutory dashboard: cases (grievance kind, confidential types, workflow cases) counted in full, never listed here.
-- Stage figures come from package D's desk.ticket_stage when it exists.
create or replace function desk.report_statutory(p_org uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb; v_stages jsonb := '[]'::jsonb; v_appeals integer := 0;
begin
  if not desk._can_report(p_org) then raise exception 'You cannot see reports'; end if;
  select jsonb_build_object(
    'received', count(*),
    'open', count(*) filter (where t.status not in ('resolved', 'closed')),
    'overdue', count(*) filter (where t.status not in ('resolved', 'closed') and t.paused_at is null and t.resolve_due < now()),
    'closed', count(*) filter (where t.resolved_at is not null),
    'avg_days', round((avg(extract(epoch from (t.resolved_at - t.created_at)) / 86400) filter (where t.resolved_at is not null))::numeric, 1),
    'confidential', count(*) filter (where t.confidential))
  into r
  from desk.ticket t
  where t.org_id = p_org and t.merged_into is null and (t.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
    and (t.kind = 'grievance' or t.confidential or (to_jsonb(t) ->> 'workflow_id') is not null);
  if to_regclass('desk.ticket_stage') is not null then
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object('stage', x.step_name, 'open', x.n, 'overdue', x.late) order by x.n desc), '[]'::jsonb)
      from (select s.step_name, count(*) n, count(*) filter (where s.due_at < now()) late
              from desk.ticket_stage s join desk.ticket t on t.id = s.ticket_id
             where s.org_id = $1 and s.completed_at is null and t.merged_into is null group by s.step_name) x$q$ into v_stages using p_org;
    execute $q$
      select count(distinct s.ticket_id) from desk.ticket_stage s join desk.ticket t on t.id = s.ticket_id
       where s.org_id = $1 and s.is_appeal and (t.created_at at time zone 'Asia/Kolkata')::date between $2 and $3$q$ into v_appeals using p_org, p_from, p_to;
  end if;
  return r || jsonb_build_object('stages', v_stages, 'appeals', v_appeals);
end $$;

-- Annual statutory report: one row per month of the financial year.
create or replace function desk.report_annual(p_org uuid, p_fy_start date)
returns table (month date, grp text, received integer, resolved integer, pending_end integer, avg_days numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_start date := date_trunc('month', p_fy_start)::date;
begin
  if not desk._can_report(p_org) then raise exception 'You cannot see reports'; end if;
  return query
  with m as (select generate_series(v_start, (v_start + interval '11 months')::date, interval '1 month')::date as d),
  g as (select * from (values ('All requests'), ('Grievances and cases')) x (grp)),
  t as (
    select x.id, x.kind, x.created_at, x.resolved_at, (x.kind = 'grievance' or x.confidential or (to_jsonb(x) ->> 'workflow_id') is not null) as statutory
    from desk.ticket x where x.org_id = p_org and x.merged_into is null and x.created_at < (v_start + interval '12 months') at time zone 'Asia/Kolkata')
  select m.d, g.grp,
    (count(t.id) filter (where (t.created_at at time zone 'Asia/Kolkata')::date >= m.d and (t.created_at at time zone 'Asia/Kolkata')::date < (m.d + interval '1 month')::date))::int,
    (count(t.id) filter (where t.resolved_at is not null and (t.resolved_at at time zone 'Asia/Kolkata')::date >= m.d and (t.resolved_at at time zone 'Asia/Kolkata')::date < (m.d + interval '1 month')::date))::int,
    (count(t.id) filter (where (t.created_at at time zone 'Asia/Kolkata')::date < (m.d + interval '1 month')::date
                          and (t.resolved_at is null or (t.resolved_at at time zone 'Asia/Kolkata')::date >= (m.d + interval '1 month')::date)))::int,
    round((avg(extract(epoch from (t.resolved_at - t.created_at)) / 86400)
           filter (where t.resolved_at is not null and (t.resolved_at at time zone 'Asia/Kolkata')::date >= m.d and (t.resolved_at at time zone 'Asia/Kolkata')::date < (m.d + interval '1 month')::date))::numeric, 1)
  from m cross join g left join t on (g.grp = 'All requests' or t.statutory)
  group by m.d, g.grp order by m.d, g.grp;
end $$;

-- ============================================================ grants
revoke execute on function desk._can_report(uuid), desk.report_volume(uuid, date, date, text), desk.report_ageing(uuid), desk.report_times(uuid, date, date, text),
  desk.report_sla(uuid, date, date), desk.report_breaches(uuid, date, date, integer), desk.report_breaches_hidden(uuid, date, date), desk.report_summary(uuid, date, date),
  desk.report_workload(uuid), desk.report_csat(uuid, date, date), desk.report_statutory(uuid, date, date), desk.report_annual(uuid, date) from public, anon;
grant execute on function desk._can_report(uuid), desk.report_volume(uuid, date, date, text), desk.report_ageing(uuid), desk.report_times(uuid, date, date, text),
  desk.report_sla(uuid, date, date), desk.report_breaches(uuid, date, date, integer), desk.report_breaches_hidden(uuid, date, date), desk.report_summary(uuid, date, date),
  desk.report_workload(uuid), desk.report_csat(uuid, date, date), desk.report_statutory(uuid, date, date), desk.report_annual(uuid, date) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
