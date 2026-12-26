-- 1096: Eternity HR probation review. The head (reporting manager) recommends: confirm, extend or do not confirm. HR decides;
-- confirming and extending go into the service book as before. The person on probation sees neither the recommendation nor who
-- made it, only the service book entry. Additive; hr.notify_scan is replaced only to send the head to the new page.

create table if not exists hr.probation_review (
  id             bigint generated always as identity primary key,
  org_id         uuid not null,
  employee_id    bigint not null,
  probation_end  date not null,
  recommendation text check (recommendation in ('confirm', 'extend', 'not_confirm')),
  extend_months  smallint check (extend_months between 1 and 12),
  comment        text check (comment is null or char_length(comment) <= 2000),
  reviewer_id    bigint,
  recommended_at timestamptz,
  decision       text check (decision in ('confirmed', 'extended', 'not_confirmed')),
  decision_note  text check (decision_note is null or char_length(decision_note) <= 1000),
  decided_by     uuid,
  decided_at     timestamptz,
  unique (org_id, id),
  unique (employee_id, probation_end),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade deferrable initially deferred,
  foreign key (org_id, reviewer_id) references hr.employee (org_id, id) on delete set null (reviewer_id) deferrable initially deferred
);
create index if not exists probation_review_org on hr.probation_review (org_id, decided_at desc);

alter table hr.probation_review enable row level security;
drop policy if exists device_block on hr.probation_review;
create policy device_block on hr.probation_review as restrictive for all to authenticated using ((select app.not_device())) with check ((select app.not_device()));
drop policy if exists probation_review_read on hr.probation_review;
create policy probation_review_read on hr.probation_review for select to authenticated
  using (not hr._is_me(org_id, employee_id) and (hr.can_edit_records(org_id) or reviewer_id = hr.my_employee(org_id)));
revoke all on hr.probation_review from public, anon, authenticated;
grant select on hr.probation_review to authenticated;
grant all on hr.probation_review to service_role;
select hr.attach_write_guard('hr.probation_review');
select hr.attach_audit('hr.probation_review');

-- People whose probation ends within 60 days or has passed without confirmation: all of them for HR, a head's own people for a head.
-- Never the caller's own row. No pay or personal details.
create or replace function hr.probation_list(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_hr boolean := coalesce(hr.can_edit_records(p_org), false); v_me bigint := hr.my_employee(p_org);
begin
  if not v_hr and v_me is null then raise exception 'You cannot open this page'; end if;
  return jsonb_build_object(
    'hr', v_hr,
    'due', coalesce((select jsonb_agg(jsonb_build_object(
        'employee_id', e.id, 'name', e.full_name, 'code', e.code, 'joined', e.date_of_joining, 'probation_end', e.probation_end,
        'days_left', e.probation_end - hr.today(), 'head', m.full_name, 'mine', e.manager_id is not distinct from v_me and v_me is not null,
        'recommendation', p.recommendation, 'extend_months', p.extend_months, 'comment', p.comment, 'recommended_by', r.full_name,
        'decision', p.decision) order by e.probation_end, e.full_name)
      from hr.employee e
      left join hr.employee m on m.id = e.manager_id and m.org_id = e.org_id
      left join hr.probation_review p on p.employee_id = e.id and p.probation_end = e.probation_end
      left join hr.employee r on r.id = p.reviewer_id and r.org_id = e.org_id
      where e.org_id = p_org and e.status <> 'left' and e.confirmation_date is null and e.probation_end <= hr.today() + 60
        and e.id is distinct from v_me and (v_hr or e.manager_id = v_me)), '[]'::jsonb),
    'decided', case when v_hr then coalesce((select jsonb_agg(x.j) from (
        select jsonb_build_object('name', e.full_name, 'code', e.code, 'probation_end', p.probation_end, 'decision', p.decision,
                 'recommendation', p.recommendation, 'decided_at', p.decided_at) as j
        from hr.probation_review p join hr.employee e on e.id = p.employee_id
        where p.org_id = p_org and p.decision is not null and p.employee_id is distinct from v_me
        order by p.decided_at desc limit 50) x), '[]'::jsonb) else '[]'::jsonb end);
end $$;

create or replace function hr.recommend_probation(p_employee bigint, p_recommendation text, p_months integer, p_comment text) returns void
language plpgsql security definer set search_path = '' as $$
declare e hr.employee; v_me bigint;
begin
  select * into e from hr.employee where id = p_employee for update;
  if not found then raise exception 'Person not found'; end if;
  v_me := hr.my_employee(e.org_id);
  if v_me is null or e.manager_id is distinct from v_me or e.id = v_me then raise exception 'Only the head of this person can recommend'; end if;
  if e.status = 'left' or e.confirmation_date is not null or e.probation_end is null or e.probation_end > hr.today() + 60 then
    raise exception 'This person is not due for a probation review';
  end if;
  if p_recommendation is null or p_recommendation not in ('confirm', 'extend', 'not_confirm') then raise exception 'Choose a recommendation'; end if;
  if p_recommendation = 'extend' and (p_months is null or p_months < 1 or p_months > 12) then raise exception 'Say how many months to extend, 1 to 12'; end if;
  if p_recommendation <> 'confirm' and nullif(btrim(p_comment), '') is null then raise exception 'Give the reason'; end if;
  if exists (select 1 from hr.probation_review p where p.employee_id = e.id and p.probation_end = e.probation_end and p.decision is not null) then
    raise exception 'HR has already decided';
  end if;
  insert into hr.probation_review (org_id, employee_id, probation_end, recommendation, extend_months, comment, reviewer_id, recommended_at)
  values (e.org_id, e.id, e.probation_end, p_recommendation, case when p_recommendation = 'extend' then p_months end, left(nullif(btrim(p_comment), ''), 2000), v_me, now())
  on conflict (employee_id, probation_end) do update set recommendation = excluded.recommendation, extend_months = excluded.extend_months,
    comment = excluded.comment, reviewer_id = excluded.reviewer_id, recommended_at = excluded.recommended_at;
  perform hr._notify_many(e.org_id, (
    select coalesce(jsonb_agg(jsonb_build_object('user', u, 'kind', 'probation_ending', 'title', 'Probation recommendation: ' || e.full_name,
      'body', 'The head has sent a recommendation. Please decide.', 'link', '/probation',
      'key', 'probrec:' || e.id || ':' || e.probation_end)), '[]'::jsonb)
    from hr._hr_users(e.org_id) u where u is distinct from e.user_id));
end $$;

-- p_decision: confirmed | extended | not_confirmed. Not confirming only records the decision; leaving goes through Exits.
create or replace function hr.decide_probation(p_employee bigint, p_decision text, p_effective date, p_until date, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare e hr.employee; v_end date;
begin
  select * into e from hr.employee where id = p_employee for update;
  if not found or not coalesce(hr.can_edit_records(e.org_id), false) then raise exception 'Only HR can decide'; end if;
  if hr._is_me(e.org_id, e.id) then raise exception 'You cannot decide your own probation. Ask another HR person.'; end if;
  if e.status = 'left' or e.confirmation_date is not null or e.probation_end is null then raise exception 'This person is not on probation'; end if;
  if p_decision is null or p_decision not in ('confirmed', 'extended', 'not_confirmed') then raise exception 'Choose a decision'; end if;
  v_end := e.probation_end;
  if p_decision = 'confirmed' then
    if p_effective is null then raise exception 'Choose the date of confirmation'; end if;
    perform hr.add_service_event(e.id, 'confirmed', p_effective, null, p_note);
  elsif p_decision = 'extended' then
    if p_until is null or p_until <= v_end then raise exception 'The new end date must be after the present one'; end if;
    perform hr.add_service_event(e.id, 'probation_extended', hr.today(), null, p_note, null, null, p_until);
  elsif nullif(btrim(p_note), '') is null then
    raise exception 'Give the reason';
  end if;
  insert into hr.probation_review (org_id, employee_id, probation_end, decision, decision_note, decided_by, decided_at)
  values (e.org_id, e.id, v_end, p_decision, left(nullif(btrim(p_note), ''), 1000), auth.uid(), now())
  on conflict (employee_id, probation_end) do update set decision = excluded.decision, decision_note = excluded.decision_note,
    decided_by = excluded.decided_by, decided_at = excluded.decided_at;
end $$;

revoke all on function hr.probation_list(uuid), hr.recommend_probation(bigint, text, integer, text), hr.decide_probation(bigint, text, date, date, text) from public, anon;
grant execute on function hr.probation_list(uuid), hr.recommend_probation(bigint, text, integer, text), hr.decide_probation(bigint, text, date, date, text) to authenticated, service_role;

-- as before, except that a head is sent to /probation (a head cannot act on the employee record page)
create or replace function hr.notify_scan() returns integer
language plpgsql security definer set search_path = '' as $$
declare o record; today date := hr.today(); n integer := 0; c0 integer; c1 integer;
begin
  for o in select distinct s.org_id from core.subscription s where s.product_code = 'hr' and s.status in ('trial', 'active', 'past_due') loop
    if not hr.writable(o.org_id) then continue; end if;
    begin
      select count(*) into c0 from hr.notification where org_id = o.org_id;
      perform hr._notify_many(o.org_id, (
        select coalesce(jsonb_agg(jsonb_build_object('user', r.u, 'kind', 'document_expiring',
          'title', 'Document expiring: ' || d.full_name || ', ' || d.label,
          'body', 'Expires on ' || to_char(d.expires_on, 'DD Mon YYYY'),
          'link', case when r.u = d.user_id then '/profile' else '/employees/' || d.employee_id end,
          'key', 'doc:' || d.id || ':' || d.expires_on || ':' || case when d.expires_on - today <= 7 then '7' else '30' end)), '[]'::jsonb)
        from (select x.id, x.employee_id, x.expires_on, coalesce(x.title, initcap(replace(x.kind, '_', ' '))) as label, e.full_name, e.user_id
              from hr.document x join hr.employee e on e.id = x.employee_id
              where x.org_id = o.org_id and x.expires_on between today and today + 30 and e.status <> 'left') d
        cross join lateral (select d.user_id as u where d.user_id is not null union select h from hr._hr_users(o.org_id) h) r));
      perform hr._notify_many(o.org_id, (
        select coalesce(jsonb_agg(jsonb_build_object('user', r.u, 'kind', 'probation_ending',
          'title', 'Probation ending: ' || e.full_name, 'body', 'Probation ends on ' || to_char(e.probation_end, 'DD Mon YYYY'),
          'link', case when r.u in (select h from hr._hr_users(o.org_id) h) then '/employees/' || e.id else '/probation' end,
          'key', 'prob:' || e.id || ':' || e.probation_end)), '[]'::jsonb)
        from hr.employee e
        cross join lateral (select h as u from hr._hr_users(o.org_id) h
                            union select m.user_id from hr.employee m where m.id = e.manager_id and m.user_id is not null) r
        where e.org_id = o.org_id and e.status <> 'left' and e.confirmation_date is null
          and e.probation_end between today and today + 14 and r.u is distinct from e.user_id));
      select count(*) into c1 from hr.notification where org_id = o.org_id;
      n := n + (c1 - c0);
    exception when others then null;
    end;
  end loop;
  delete from hr.notification where created_at < now() - interval '180 days';
  delete from hr.outbox where created_at < now() - interval '90 days' and status in ('sent', 'failed');
  return n;
end $$;
revoke all on function hr.notify_scan() from public, anon, authenticated;
notify pgrst, 'reload schema';
