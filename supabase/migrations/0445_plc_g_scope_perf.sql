-- Eternity Placement, gap-filler G (5 of 5 numbering; applied in order of need): review 1 H2 and gap item 11, scope resolved once.
--   plc._stu_scope_ok (0402) was SECURITY DEFINER SQL calling has_role two to four times per row (subscription, second step,
--   membership, grants). Called per row in student lists, eligibility, reports and ~46 row policies, a 30,000-student
--   institution ran past the 8-second limit (measured: plc.eligible did not finish).
--   Now plc._g_scope(org) resolves the caller once per transaction (head flag, coordinator and faculty grant scopes, subscription,
--   second step) and keeps it in a transaction-local setting keyed by login, session and a generation number that any change to
--   plc.role_grant bumps (trigger g_scope_gen). plc._stu_scope_ok keeps its signature and meaning and only reads that answer.
--   Same rule as before: TPO head (or owner / admin with Placement access, 0441): everyone; coordinator with no programme and no
--   campus in the grant: everyone; otherwise matching programme or campus; faculty coordinator: matching department or programme.
begin;

create or replace function plc._g_scope(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k text := 'plc.gsc_' || replace(coalesce(p_org::text, ''), '-', ''); u uuid := auth.uid(); tag text; v text; r jsonb;
begin
  if u is null or p_org is null then return '{"ok": false}'::jsonb; end if;
  tag := u::text || '|' || coalesce(auth.jwt() ->> 'session_id', '') || '|' || coalesce(nullif(current_setting('plc.gsc_gen', true), ''), '0');
  v := current_setting(k, true);
  if v is not null and left(v, length(tag) + 1) = tag || '#' then return substr(v, length(tag) + 2)::jsonb; end if;
  if app.second_step_pending() or not plc.subscribed(p_org) then
    r := '{"ok": false}'::jsonb;
  else
    select jsonb_build_object('ok', true,
      'head', exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = u and m.status = 'active'
                        and (m.role = 'owner' or (m.role = 'admin' and exists (select 1 from core.product_access pa where pa.membership_id = m.id and pa.product_code = 'placement'))))
           or exists (select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = u and g.role = 'tpo_head'),
      'c', (select g.scope from plc.role_grant g where g.org_id = p_org and g.user_id = u and g.role = 'coordinator'),
      'f', (select g.scope from plc.role_grant g where g.org_id = p_org and g.user_id = u and g.role = 'faculty_coordinator'))
      into r;
  end if;
  perform set_config(k, tag || '#' || r::text, true);
  return r;
end $$;
revoke all on function plc._g_scope(uuid) from public, anon;
grant execute on function plc._g_scope(uuid) to authenticated, service_role;   -- reached from row policies

-- LIVE meaning of plc._stu_scope_ok (0402), reading the cached answer
create or replace function plc._stu_scope_ok(p_org uuid, p_campus text, p_department text, p_programme text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare s jsonb := plc._g_scope(p_org); c jsonb := s -> 'c'; f jsonb := s -> 'f';
begin
  if not coalesce((s ->> 'ok')::boolean, false) then return false; end if;
  if coalesce((s ->> 'head')::boolean, false) then return true; end if;
  if jsonb_typeof(c) = 'object' then
    if coalesce(jsonb_array_length(case when jsonb_typeof(c -> 'programmes') = 'array' then c -> 'programmes' end), 0) = 0
       and coalesce(jsonb_array_length(case when jsonb_typeof(c -> 'campuses') = 'array' then c -> 'campuses' end), 0) = 0 then return true; end if;
    if (p_programme is not null and c -> 'programmes' @> to_jsonb(p_programme)) or (p_campus is not null and c -> 'campuses' @> to_jsonb(p_campus)) then return true; end if;
  end if;
  if jsonb_typeof(f) = 'object' then
    if (p_department is not null and f -> 'departments' @> to_jsonb(p_department)) or (p_programme is not null and f -> 'programmes' @> to_jsonb(p_programme)) then return true; end if;
  end if;
  return false;
end $$;

-- any change to a grant in this transaction makes the next check resolve the scope again
create or replace function plc._g_scope_gen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('plc.gsc_gen', (coalesce(nullif(current_setting('plc.gsc_gen', true), ''), '0')::bigint + 1)::text, true);
  return null;
end $$;
revoke all on function plc._g_scope_gen() from public, anon, authenticated;
drop trigger if exists g_scope_gen on plc.role_grant;
create trigger g_scope_gen after insert or update or delete on plc.role_grant for each statement execute function plc._g_scope_gen();

-- plc._c_app_visible (0406) per row ran has_role / company checks for every application (7.6 s for a coordinator's drive page of
-- 2,000 applications at 5,000 students). Same meaning, read from the cached scope, with review 1 M3: a coordinator whose grant lists
-- companies sees applications to those companies (and, when the grant also lists programmes or campuses, of those students), not
-- every application of the institution.
--   TPO head: all. Coordinator without companies in the grant: all (as before: they run every drive). Company-scoped coordinator:
--   the grant's companies, plus their programme / campus students. Faculty coordinator, viewer, student: plc._stu_visible.
create or replace function plc._c_app_visible(p_org uuid, p_student bigint, p_job bigint) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare s jsonb := plc._g_scope(p_org); c jsonb := s -> 'c'; v_comp bigint;
begin
  if coalesce((s ->> 'ok')::boolean, false) then
    if coalesce((s ->> 'head')::boolean, false) then return true; end if;
    if jsonb_typeof(c) = 'object' then
      if jsonb_typeof(c -> 'companies') = 'array' and jsonb_array_length(c -> 'companies') > 0 then
        select j.company_id into v_comp from plc.job j where j.org_id = p_org and j.id = p_job;
        if c -> 'companies' @> to_jsonb(v_comp) then return true; end if;
        if coalesce(jsonb_array_length(case when jsonb_typeof(c -> 'programmes') = 'array' then c -> 'programmes' end), 0)
           + coalesce(jsonb_array_length(case when jsonb_typeof(c -> 'campuses') = 'array' then c -> 'campuses' end), 0) = 0 then return false; end if;
      else
        return true;
      end if;
    end if;
  end if;
  return p_org is not null and p_student is not null and auth.uid() is not null and plc._stu_visible(p_org, p_student);
end $$;

-- plc._d_check_set (0407, 0442 text with 'released'): the policy is now evaluated once per distinct situation (status, offers held,
-- best CTC, exceptions, ...), not once per student; most students share one situation (no offer yet). Same inputs, same answers:
-- plc._d_eval is IMMUTABLE. Exceptions are read in one grouped pass instead of one sub-query per student.
create or replace function plc._d_check_set(p_org uuid, p_rules jsonb, p_ctc numeric, p_kind text, p_student bigint default null, p_exclude_offer bigint default null)
returns table (student_id bigint, allowed boolean, reason text, tier text, path text, held integer, best_ctc numeric, current_offer_id bigint)
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb := plc._d_full(p_rules);
begin
  if p_kind not in ('offer', 'ppo', 'internship') then raise exception 'Unknown kind %', p_kind; end if;
  return query
    with o as (
      select o.student_id, o.id, o.kind, o.status, o.ctc_total, o.company_id,
             (o.kind = 'offer' or (o.kind = 'ppo' and coalesce((r->>'ppo_counts_as_offer')::boolean, true))
              or (o.kind = 'internship' and coalesce((r->>'internship_counts_as_offer')::boolean, false)))
             and (o.status in ('accepted', 'joined', 'released') or (o.status = 'issued' and r->>'offer_counts_when' = 'issued')) as counts
        from plc.offer o
       where o.org_id = p_org and (p_student is null or o.student_id = p_student) and (p_exclude_offer is null or o.id <> p_exclude_offer)
    ), agg as (
      select o.student_id,
             count(*) filter (where o.counts)::int held,
             max(o.ctc_total) filter (where o.counts) best,
             bool_or(o.counts and plc.policy_tier(r, o.ctc_total) = 'super_dream') any_super,
             count(*) filter (where o.kind = 'ppo' and o.status in ('issued', 'accepted', 'joined'))::int ppo_n,
             count(*) filter (where o.kind = 'internship' and o.status in ('accepted', 'joined'))::int intern_n,
             count(*) filter (where o.status = 'reneged')::int reneged,
             (array_agg(o.id order by o.ctc_total desc nulls last, o.id) filter (where o.counts))[1] best_id
        from o group by o.student_id
    ), ex as (
      select x.student_id, bool_or(x.kind = 'bypass') bypass, coalesce(sum(x.extra_offers) filter (where x.kind = 'extra_offer'), 0)::int extra
        from plc.policy_exception x
       where x.org_id = p_org and (p_student is null or x.student_id = p_student) and x.revoked_at is null
         and (x.expires_on is null or x.expires_on >= (now() at time zone 'Asia/Kolkata')::date)
       group by x.student_id
    ), base as (
      select s.id, s.status, coalesce(a.held, 0) held, a.best, coalesce(a.any_super, false) any_super, coalesce(a.ppo_n, 0) ppo_n,
             coalesce(a.intern_n, 0) intern_n, coalesce(a.reneged, 0) reneged, coalesce(ex.extra, 0) extra, coalesce(ex.bypass, false) bypass,
             c.name cname, a.best_id
        from plc.student s
        left join agg a on a.student_id = s.id
        left join ex on ex.student_id = s.id
        left join plc.offer bo on bo.id = a.best_id
        left join plc.company c on c.org_id = s.org_id and c.id = bo.company_id
       where s.org_id = p_org and (p_student is null or s.id = p_student)
    ), d as (
      select distinct b.status, b.held, b.best, b.any_super, b.ppo_n, b.intern_n, b.reneged, b.extra, b.bypass, b.cname from base b
    ), e as (
      select d.*, ev.allowed, ev.reason, ev.tier, ev.path
        from d cross join lateral plc._d_eval(r, d.status, p_kind, p_ctc, d.held, d.best, d.any_super, d.ppo_n, d.intern_n, d.reneged, d.extra, d.bypass, d.cname) ev
    )
    select b.id, e.allowed, e.reason, e.tier, e.path, b.held, b.best, b.best_id
      from base b join e on e.status is not distinct from b.status and e.held = b.held and e.best is not distinct from b.best
                        and e.any_super = b.any_super and e.ppo_n = b.ppo_n and e.intern_n = b.intern_n and e.reneged = b.reneged
                        and e.extra = b.extra and e.bypass = b.bypass and e.cname is not distinct from b.cname;
end $$;

notify pgrst, 'reload schema';
commit;
