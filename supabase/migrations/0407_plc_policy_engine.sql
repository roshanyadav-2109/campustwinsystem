-- Eternity Placement, package D (1 of 3): the placement policy engine.
--   plc.policy           versioned rules per academic year (draft -> active -> archived); a change never rewrites past offers
--                        (each offer stores the policy id and the check it passed, see 0408).
--   plc.policy_exception tpo_head overrides for one student (extra offers or bypass), with a reason, optional expiry.
--   plc.opt_out_request  student asks to opt out of placements with a reason; a coordinator decides; status opted_out.
--   plc.policy_tier(rules, ctc)            regular | dream | super_dream from the CTC thresholds.
--   plc._d_eval(...)                       ONE pure evaluator of the typed rules (used by every check below).
--   plc._d_check_set(org, rules, ctc, kind, student, exclude_offer)  set-based: every student of the org (or one), held offers
--                        aggregated once, evaluator per row. Used by the simulation screen and by policy_check.
--   plc.policy_check(student, ctc, kind, job, exclude_offer) -> (allowed, reason, current_offer_id, tier, policy_id, path)
--                        called by apply (C), offer acceptance (0408) and the student screens; plain-language reasons.
--   plc.policy_block_set(org, ctc, kind)   set-based list for "hide drives" / registration blocks (package C may call it).
-- Rules (jsonb, all optional; defaults in brackets):
--   max_offers [1], offer_counts_when issued|accepted [accepted], dream_min_ctc, super_dream_min_ctc (annual INR, null = no tier),
--   dream_attempts [1] (extra offers allowed beyond max_offers, only for an upgrade), upgrade_requires_higher_tier [true],
--   hike_multiple (e.g. 1.5), hike_min_gap (INR), super_dream_final [true], ppo_counts_as_offer [true], ppo_max [1],
--   internship_counts_as_offer [false], max_internships (null = no limit), block_after_reneging [false],
--   opt_out_allowed [true], opt_out_deadline (date), opt_out_excluded_from_denominator [true], reneging_note, note.
-- No gender (or any personal attribute) rule exists: the engine only sees offers, CTC and the student's placement status.
-- Offers are read from plc.offer (0408); the functions that read it are plpgsql so they bind at run time.
begin;

-- ============================================================ helpers (package D's own)
create or replace function plc._d_office_write(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select plc.has_role(p_org, 'tpo_head') or plc.has_role(p_org, 'coordinator')
$$;
create or replace function plc._d_office_read(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select plc.role(p_org) is not null
$$;
create or replace function plc._d_head(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select plc.has_role(p_org, 'tpo_head')
$$;
-- the plan has ended: records can be read, not changed (package A's plc.writable)
create or replace function plc._d_writable(p_org uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed' using errcode = '42501'; end if;
end $$;
-- the signed-in person's own student record: package B's plc.my_student (null-safe, second step enforced)
create or replace function plc._d_my_student(p_org uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select plc.my_student(p_org)
$$;
-- office person who may act for this student: tpo_head / coordinator in the student's scope (package B's plc._stu_office_ok)
create or replace function plc._d_offer_office(p_org uuid, p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from plc.student s where s.org_id = p_org and s.id = p_student
                  and plc._stu_office_ok(p_org, s.campus, s.department, s.programme))
$$;

-- ============================================================ 1. rules validation
create or replace function plc._d_rules_ok(r jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare k text;
begin
  if r is null or jsonb_typeof(r) <> 'object' or pg_column_size(r) > 8000 then return false; end if;
  for k in select jsonb_object_keys(r) loop
    if k not in ('max_offers', 'offer_counts_when', 'dream_min_ctc', 'super_dream_min_ctc', 'dream_attempts', 'upgrade_requires_higher_tier',
                 'hike_multiple', 'hike_min_gap', 'super_dream_final', 'ppo_counts_as_offer', 'ppo_max', 'internship_counts_as_offer',
                 'max_internships', 'block_after_reneging', 'opt_out_allowed', 'opt_out_deadline', 'opt_out_excluded_from_denominator',
                 'reneging_note', 'note') then return false; end if;
  end loop;
  -- integers
  for k in select unnest(array['max_offers', 'dream_attempts', 'ppo_max', 'max_internships']) loop
    if r ? k and jsonb_typeof(r->k) <> 'null' and (jsonb_typeof(r->k) <> 'number' or (r->>k)::numeric <> trunc((r->>k)::numeric)
       or (r->>k)::numeric < 0 or (r->>k)::numeric > 20) then return false; end if;
  end loop;
  -- money and multiples
  for k in select unnest(array['dream_min_ctc', 'super_dream_min_ctc', 'hike_min_gap']) loop
    if r ? k and jsonb_typeof(r->k) <> 'null' and (jsonb_typeof(r->k) <> 'number' or (r->>k)::numeric < 0 or (r->>k)::numeric > 1e10) then return false; end if;
  end loop;
  if r ? 'hike_multiple' and jsonb_typeof(r->'hike_multiple') <> 'null' and (jsonb_typeof(r->'hike_multiple') <> 'number'
     or (r->>'hike_multiple')::numeric < 1 or (r->>'hike_multiple')::numeric > 10) then return false; end if;
  -- booleans
  for k in select unnest(array['upgrade_requires_higher_tier', 'super_dream_final', 'ppo_counts_as_offer', 'internship_counts_as_offer',
                               'block_after_reneging', 'opt_out_allowed', 'opt_out_excluded_from_denominator']) loop
    if r ? k and jsonb_typeof(r->k) not in ('boolean', 'null') then return false; end if;
  end loop;
  if r ? 'offer_counts_when' and coalesce(r->>'offer_counts_when', 'accepted') not in ('issued', 'accepted') then return false; end if;
  if r ? 'opt_out_deadline' and jsonb_typeof(r->'opt_out_deadline') <> 'null'
     and (jsonb_typeof(r->'opt_out_deadline') <> 'string' or r->>'opt_out_deadline' !~ '^\d{4}-\d{2}-\d{2}$') then return false; end if;
  for k in select unnest(array['reneging_note', 'note']) loop
    if r ? k and jsonb_typeof(r->k) not in ('string', 'null') then return false; end if;
  end loop;
  if nullif(r->>'dream_min_ctc', '')::numeric is not null and nullif(r->>'super_dream_min_ctc', '')::numeric is not null
     and (r->>'super_dream_min_ctc')::numeric < (r->>'dream_min_ctc')::numeric then return false; end if;
  return true;
exception when others then return false;
end $$;

-- defaults filled in, so the evaluator never guesses
create or replace function plc.policy_defaults() returns jsonb language sql immutable as $$
  select jsonb_build_object('max_offers', 1, 'offer_counts_when', 'accepted', 'dream_min_ctc', null, 'super_dream_min_ctc', null,
    'dream_attempts', 1, 'upgrade_requires_higher_tier', true, 'hike_multiple', null, 'hike_min_gap', null, 'super_dream_final', true,
    'ppo_counts_as_offer', true, 'ppo_max', 1, 'internship_counts_as_offer', false, 'max_internships', null, 'block_after_reneging', false,
    'opt_out_allowed', true, 'opt_out_deadline', null, 'opt_out_excluded_from_denominator', true, 'reneging_note', null, 'note', null)
$$;
create or replace function plc._d_full(r jsonb) returns jsonb language sql immutable as $$
  select plc.policy_defaults() || jsonb_strip_nulls(coalesce(r, '{}'::jsonb))
$$;

-- ============================================================ 2. tables
create table if not exists plc.policy (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  academic_year integer not null check (academic_year between 2000 and 2100),   -- 2026 = 2026-27
  name          text not null check (char_length(btrim(name)) between 1 and 150),
  rules         jsonb not null default '{}'::jsonb check (plc._d_rules_ok(rules)),
  status        text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  active_from   date,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  activated_by  uuid,
  activated_at  timestamptz,
  check (status = 'draft' or active_from is not null),
  unique (org_id, id)
);
create unique index if not exists plc_policy_one_active on plc.policy (org_id, academic_year) where status = 'active';
create index if not exists plc_policy_org on plc.policy (org_id, academic_year desc, status);

create table if not exists plc.policy_exception (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  student_id   bigint not null,
  kind         text not null check (kind in ('extra_offer', 'bypass')),
  extra_offers integer not null default 1 check (extra_offers between 0 and 5),
  reason       text not null check (char_length(btrim(reason)) between 3 and 500),
  expires_on   date,
  revoked_at   timestamptz,
  granted_by   uuid,
  created_at   timestamptz not null default now(),
  foreign key (org_id, student_id) references plc.student (org_id, id) on delete cascade
);
create index if not exists plc_policy_exception_student on plc.policy_exception (org_id, student_id);

create table if not exists plc.opt_out_request (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  student_id    bigint not null,
  reason        text not null check (char_length(btrim(reason)) between 3 and 1000),
  kind          text not null default 'opt_out' check (kind in ('opt_out', 'opt_in')),   -- opt_in = ask to come back
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  decided_by    uuid,
  decided_at    timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  created_at    timestamptz not null default now(),
  foreign key (org_id, student_id) references plc.student (org_id, id) on delete cascade
);
create unique index if not exists plc_opt_out_one_pending on plc.opt_out_request (org_id, student_id) where status = 'pending';
create index if not exists plc_opt_out_org on plc.opt_out_request (org_id, status, created_at desc);

-- ============================================================ 3. row security (reads only; every write goes through a function below)
alter table plc.policy enable row level security;
alter table plc.policy_exception enable row level security;
alter table plc.opt_out_request enable row level security;
revoke all on plc.policy, plc.policy_exception, plc.opt_out_request from public, anon;
grant select on plc.policy, plc.policy_exception, plc.opt_out_request to authenticated;

drop policy if exists plc_policy_read on plc.policy;
create policy plc_policy_read on plc.policy for select to authenticated
  using (plc._d_office_read(org_id) or (status = 'active' and plc._d_my_student(org_id) is not null));
drop policy if exists plc_policy_exception_read on plc.policy_exception;
create policy plc_policy_exception_read on plc.policy_exception for select to authenticated
  using (plc._d_office_read(org_id) and plc._stu_visible(org_id, student_id));
drop policy if exists plc_opt_out_read on plc.opt_out_request;
create policy plc_opt_out_read on plc.opt_out_request for select to authenticated
  using (plc._stu_visible(org_id, student_id));
-- restrictive org fence like the other products: a row is only ever visible inside an org the caller holds a role in, or as its student
drop policy if exists plc_policy_fence on plc.policy;
create policy plc_policy_fence on plc.policy as restrictive for all to authenticated
  using (plc._d_office_read(org_id) or plc._d_my_student(org_id) is not null);
drop policy if exists plc_policy_exception_fence on plc.policy_exception;
create policy plc_policy_exception_fence on plc.policy_exception as restrictive for all to authenticated using (plc._d_office_read(org_id) and plc._stu_visible(org_id, student_id));
drop policy if exists plc_opt_out_fence on plc.opt_out_request;
create policy plc_opt_out_fence on plc.opt_out_request as restrictive for all to authenticated
  using (plc._stu_visible(org_id, student_id));

-- ============================================================ 4. the evaluator
create or replace function plc.policy_tier(p_rules jsonb, p_ctc numeric) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_ctc is null then 'regular'
    when nullif(p_rules->>'super_dream_min_ctc', '')::numeric is not null and p_ctc >= (p_rules->>'super_dream_min_ctc')::numeric then 'super_dream'
    when nullif(p_rules->>'dream_min_ctc', '')::numeric is not null and p_ctc >= (p_rules->>'dream_min_ctc')::numeric then 'dream'
    else 'regular' end
$$;

create or replace function plc._d_inr(p numeric) returns text language sql immutable as $$
  select case when p is null then '-' when p >= 100000 then rtrim(to_char(round(p / 100000.0, 2), 'FM999990.99'), '.') || ' LPA'
              else 'Rs ' || trim(to_char(p, 'FM999,999,990')) end
$$;

-- One evaluator. Inputs are the student's status and the aggregate of offers already held; output is allowed + a plain reason.
-- path: first (no offer yet) | upgrade (dream re-attempt) | exception | internship | blocked
create or replace function plc._d_eval(
  p_rules jsonb, p_status text, p_kind text, p_ctc numeric,
  p_held integer, p_best_ctc numeric, p_any_super boolean, p_ppo_n integer, p_intern_n integer, p_reneged integer,
  p_extra integer, p_bypass boolean, p_best_company text default null)
returns table (allowed boolean, reason text, tier text, path text)
language plpgsql immutable set search_path = '' as $$
declare
  r jsonb := plc._d_full(p_rules);
  t text := plc.policy_tier(r, p_ctc);
  bt text := plc.policy_tier(r, p_best_ctc);
  rank_new int; rank_best int;
  base int := coalesce((r->>'max_offers')::int, 1) + coalesce(p_extra, 0);
  attempts int := coalesce((r->>'dream_attempts')::int, 0);
  held_txt text;
begin
  rank_new := case t when 'super_dream' then 3 when 'dream' then 2 else 1 end;
  rank_best := case bt when 'super_dream' then 3 when 'dream' then 2 else 1 end;
  held_txt := coalesce(' (' || p_best_company || ', ' || plc._d_inr(p_best_ctc) || ')', case when p_best_ctc is not null then ' (' || plc._d_inr(p_best_ctc) || ')' else '' end);
  if p_status = 'debarred' then return query select false, 'You are debarred from placements. Please speak to the placement office.', t, 'blocked'; return; end if;
  if p_status = 'opted_out' then return query select false, 'You have opted out of placements.', t, 'blocked'; return; end if;
  if p_bypass then return query select true, 'Allowed by an exception the placement office recorded.', t, 'exception'; return; end if;
  if coalesce((r->>'block_after_reneging')::boolean, false) and coalesce(p_reneged, 0) > 0 then
    return query select false, 'You accepted an offer earlier and did not join, so the placement policy stops further applications.', t, 'blocked'; return;
  end if;
  if p_kind = 'internship' and not coalesce((r->>'internship_counts_as_offer')::boolean, false) then
    if nullif(r->>'max_internships', '')::int is not null and coalesce(p_intern_n, 0) >= (r->>'max_internships')::int then
      return query select false, format('The policy allows %s internship(s) and you already have %s.', r->>'max_internships', p_intern_n), t, 'blocked'; return;
    end if;
    return query select true, 'Internships do not count towards the offer limit.', t, 'internship'; return;
  end if;
  if p_kind = 'ppo' and nullif(r->>'ppo_max', '')::int is not null and coalesce(p_ppo_n, 0) >= (r->>'ppo_max')::int then
    return query select false, format('The policy allows %s pre-placement offer(s) per session and you already have %s.', r->>'ppo_max', p_ppo_n), t, 'blocked'; return;
  end if;
  if p_kind = 'ppo' and not coalesce((r->>'ppo_counts_as_offer')::boolean, true) then
    return query select true, 'Pre-placement offers do not count towards the offer limit.', t, 'first'; return;
  end if;
  if coalesce(p_held, 0) = 0 then return query select true, 'No offer held yet.', t, 'first'; return; end if;
  if coalesce((r->>'super_dream_final')::boolean, true) and p_any_super then
    return query select false, 'You hold a super dream offer' || held_txt || ', which the policy treats as final.', t, 'blocked'; return;
  end if;
  if p_held < base then
    return query select true, format('You hold %s offer(s); the policy allows %s.', p_held, base), t, case when p_extra > 0 then 'exception' else 'first' end; return;
  end if;
  -- at the limit: only an upgrade within the dream attempts
  if p_held - base >= attempts then
    return query select false, case when attempts = 0 then format('You already hold an offer%s. The policy allows %s offer(s) per student.', held_txt, base)
      else format('You already hold an offer%s and have used your %s upgrade attempt(s).', held_txt, attempts) end, t, 'blocked'; return;
  end if;
  if p_ctc is null then
    return query select false, 'You already hold an offer' || held_txt || '. This opportunity has no CTC, so it cannot be an upgrade.', t, 'blocked'; return;
  end if;
  if coalesce((r->>'upgrade_requires_higher_tier')::boolean, true) and rank_new <= rank_best then
    return query select false, case when rank_best = 3 then format('You already hold a super dream offer%s; there is no higher tier to move to.', held_txt)
      else format('You already hold a %s offer%s. Only a higher tier (%s) is open to you.', replace(bt, '_', ' '), held_txt,
      case rank_best when 1 then 'dream or super dream' else 'super dream' end) end, t, 'blocked'; return;
  end if;
  if nullif(r->>'hike_multiple', '')::numeric is not null and p_best_ctc is not null and p_ctc < p_best_ctc * (r->>'hike_multiple')::numeric then
    return query select false, format('An upgrade needs at least %s times your current CTC%s, that is %s.', r->>'hike_multiple', held_txt,
      plc._d_inr(p_best_ctc * (r->>'hike_multiple')::numeric)), t, 'blocked'; return;
  end if;
  if nullif(r->>'hike_min_gap', '')::numeric is not null and p_best_ctc is not null and p_ctc - p_best_ctc < (r->>'hike_min_gap')::numeric then
    return query select false, format('An upgrade must pay at least %s more than your current offer%s.', plc._d_inr((r->>'hike_min_gap')::numeric), held_txt), t, 'blocked'; return;
  end if;
  return query select true, format('Allowed as an upgrade (%s of %s attempt(s)) over your current offer%s.', p_held - base + 1, attempts, held_txt), t, 'upgrade';
end $$;

-- ============================================================ 5. active policy
create or replace function plc.active_policy(p_org uuid, p_on date default null) returns plc.policy
language sql stable security definer set search_path = '' as $$
  select p.* from plc.policy p
   where p.org_id = p_org and p.status = 'active' and p.active_from <= coalesce(p_on, (now() at time zone 'Asia/Kolkata')::date)
   order by p.active_from desc, p.id desc limit 1
$$;

-- ============================================================ 6. set-based check (internal: org and rules are trusted by the caller)
-- One pass over the org's students and offers. p_student narrows to one student; p_exclude_offer leaves one offer out
-- (the offer being accepted is itself 'issued' and must not count against itself).
create or replace function plc._d_check_set(p_org uuid, p_rules jsonb, p_ctc numeric, p_kind text,
  p_student bigint default null, p_exclude_offer bigint default null)
returns table (student_id bigint, allowed boolean, reason text, tier text, path text, held integer, best_ctc numeric, current_offer_id bigint)
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb := plc._d_full(p_rules); has_offer boolean := to_regclass('plc.offer') is not null;
begin
  if p_kind not in ('offer', 'ppo', 'internship') then raise exception 'Unknown kind %', p_kind; end if;
  if not has_offer then
    return query
      select s.id, e.allowed, e.reason, e.tier, e.path, 0, null::numeric, null::bigint
        from plc.student s
        left join lateral (select bool_or(x.kind = 'bypass') bypass, coalesce(sum(x.extra_offers) filter (where x.kind = 'extra_offer'), 0)::int extra
                             from plc.policy_exception x where x.org_id = s.org_id and x.student_id = s.id and x.revoked_at is null
                              and (x.expires_on is null or x.expires_on >= (now() at time zone 'Asia/Kolkata')::date)) ex on true
        cross join lateral plc._d_eval(r, s.status, p_kind, p_ctc, 0, null, false, 0, 0, 0, ex.extra, coalesce(ex.bypass, false)) e
       where s.org_id = p_org and (p_student is null or s.id = p_student);
    return;
  end if;
  return query execute $q$
    with o as (
      select o.student_id, o.id, o.kind, o.status, o.ctc_total, o.company_id,
             (o.kind = 'offer' or (o.kind = 'ppo' and coalesce(($2->>'ppo_counts_as_offer')::boolean, true))
              or (o.kind = 'internship' and coalesce(($2->>'internship_counts_as_offer')::boolean, false)))
             and (o.status in ('accepted', 'joined') or (o.status = 'issued' and $2->>'offer_counts_when' = 'issued')) as counts
        from plc.offer o
       where o.org_id = $1 and ($5::bigint is null or o.student_id = $5) and ($6::bigint is null or o.id <> $6)
    ), agg as (
      select o.student_id,
             count(*) filter (where o.counts)::int held,
             max(o.ctc_total) filter (where o.counts) best,
             bool_or(o.counts and plc.policy_tier($2, o.ctc_total) = 'super_dream') any_super,
             count(*) filter (where o.kind = 'ppo' and o.status in ('issued', 'accepted', 'joined'))::int ppo_n,
             count(*) filter (where o.kind = 'internship' and o.status in ('accepted', 'joined'))::int intern_n,
             count(*) filter (where o.status = 'reneged')::int reneged,
             (array_agg(o.id order by o.ctc_total desc nulls last, o.id) filter (where o.counts))[1] best_id
        from o group by o.student_id
    )
    select s.id, e.allowed, e.reason, e.tier, e.path, coalesce(a.held, 0), a.best, a.best_id
      from plc.student s
      left join agg a on a.student_id = s.id
      left join plc.offer bo on bo.id = a.best_id
      left join plc.company c on c.org_id = s.org_id and c.id = bo.company_id
      left join lateral (select bool_or(x.kind = 'bypass') bypass, coalesce(sum(x.extra_offers) filter (where x.kind = 'extra_offer'), 0)::int extra
                           from plc.policy_exception x where x.org_id = s.org_id and x.student_id = s.id and x.revoked_at is null
                            and (x.expires_on is null or x.expires_on >= (now() at time zone 'Asia/Kolkata')::date)) ex on true
      cross join lateral plc._d_eval($2, s.status, $4, $3, coalesce(a.held, 0), a.best, coalesce(a.any_super, false), coalesce(a.ppo_n, 0),
                                     coalesce(a.intern_n, 0), coalesce(a.reneged, 0), ex.extra, coalesce(ex.bypass, false), c.name) e
     where s.org_id = $1 and ($5::bigint is null or s.id = $5)
  $q$ using p_org, r, p_ctc, p_kind, p_student, p_exclude_offer;
end $$;

-- ============================================================ 7. public checks
-- ctc / kind come from the job when given (job.kind internship -> internship, ppo_conversion -> ppo, else offer; ctc = ctc_max or ctc_min).
create or replace function plc.policy_check(p_student bigint, p_ctc numeric default null, p_kind text default null,
  p_job bigint default null, p_exclude_offer bigint default null)
returns table (allowed boolean, reason text, current_offer_id bigint, tier text, policy_id bigint, path text)
language plpgsql stable security definer set search_path = '' as $$
declare s record; pol plc.policy; v_ctc numeric := p_ctc; v_kind text := p_kind; j jsonb;
begin
  select st.id, st.org_id, st.user_id into s from plc.student st where st.id = p_student;
  if s.id is null then raise exception 'Student not found' using errcode = 'P0002'; end if;
  if not plc._stu_visible(s.org_id, s.id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_job is not null then
    if to_regclass('plc.job') is null then raise exception 'Jobs are not set up yet'; end if;
    execute 'select to_jsonb(j) from plc.job j where j.id = $1 and j.org_id = $2' into j using p_job, s.org_id;
    if j is null then raise exception 'Job not found' using errcode = 'P0002'; end if;
    v_ctc := coalesce(v_ctc, nullif(j->>'ctc_max', '')::numeric, nullif(j->>'ctc_min', '')::numeric);
    v_kind := coalesce(v_kind, case j->>'kind' when 'internship' then 'internship' when 'ppo_conversion' then 'ppo' else 'offer' end);
  end if;
  v_kind := coalesce(v_kind, 'offer');
  pol := plc.active_policy(s.org_id);
  return query select c.allowed, c.reason, c.current_offer_id, c.tier, pol.id, c.path
    from plc._d_check_set(s.org_id, coalesce(pol.rules, '{}'::jsonb), v_ctc, v_kind, s.id, p_exclude_offer) c;
end $$;

-- every student of the org against one CTC / kind under the active policy (office only)
create or replace function plc.policy_block_set(p_org uuid, p_ctc numeric, p_kind text default 'offer')
returns table (student_id bigint, allowed boolean, reason text, tier text)
language plpgsql stable security definer set search_path = '' as $$
declare pol plc.policy;
begin
  if not plc._d_office_read(p_org) then raise exception 'Not allowed' using errcode = '42501'; end if;
  pol := plc.active_policy(p_org);
  return query select c.student_id, c.allowed, c.reason, c.tier from plc._d_check_set(p_org, coalesce(pol.rules, '{}'::jsonb), p_ctc, p_kind) c
    join plc.student s on s.id = c.student_id where plc._stu_scope_ok(p_org, s.campus, s.department, s.programme);
end $$;

-- the simulation screen: a draft (or any) rule set against every active student for one CTC; summary + first rows.
create or replace function plc.policy_simulate(p_org uuid, p_rules jsonb, p_ctc numeric, p_kind text default 'offer', p_limit integer default 200)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not plc._d_office_write(p_org) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not plc._d_rules_ok(coalesce(p_rules, '{}'::jsonb)) then raise exception 'The rules are not valid' using errcode = '22023'; end if;
  with c as (
    select c.*, s.full_name as name, s.roll_number, s.programme, s.status
      from plc._d_check_set(p_org, p_rules, p_ctc, coalesce(p_kind, 'offer')) c
      join plc.student s on s.id = c.student_id
     where s.status in ('active', 'placed', 'opted_out', 'debarred') and plc._stu_scope_ok(p_org, s.campus, s.department, s.programme)
  )
  select jsonb_build_object(
    'tier', plc.policy_tier(plc._d_full(p_rules), p_ctc),
    'students', count(*), 'allowed', count(*) filter (where allowed), 'blocked', count(*) filter (where not allowed),
    'with_offer', count(*) filter (where held > 0), 'upgrades', count(*) filter (where path = 'upgrade'),
    'by_reason', coalesce((select jsonb_agg(jsonb_build_object('reason', x.k, 'n', x.n) order by x.n desc)
                             from (select split_part(reason, ' (', 1) k, count(*) n from c where not allowed group by 1) x), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(to_jsonb(y)) from (select student_id, name, roll_number, programme, status, held, best_ctc, allowed, reason, path
                                                          from c where held > 0 or not allowed order by allowed, best_ctc desc nulls last, name limit greatest(1, least(coalesce(p_limit, 200), 500))) y), '[]'::jsonb))
    into res from c;
  return res;
end $$;

-- ============================================================ 8. writes (policy versions)
create or replace function plc.save_policy(p_org uuid, p_id bigint, p_name text, p_year integer, p_rules jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint; cur plc.policy;
begin
  if not plc._d_head(p_org) then raise exception 'Only the TPO head can change the placement policy' using errcode = '42501'; end if;
  perform plc._d_writable(p_org);
  if not plc._d_rules_ok(coalesce(p_rules, '{}'::jsonb)) then raise exception 'The rules are not valid' using errcode = '22023'; end if;
  if p_id is null then
    insert into plc.policy (org_id, academic_year, name, rules, created_by) values (p_org, p_year, btrim(p_name), coalesce(p_rules, '{}'::jsonb), auth.uid())
    returning id into v_id;
    return v_id;
  end if;
  select * into cur from plc.policy where id = p_id and org_id = p_org;
  if cur.id is null then raise exception 'Policy not found' using errcode = 'P0002'; end if;
  if cur.status <> 'draft' then raise exception 'Only a draft can be edited. Copy the policy to make a new version.' using errcode = '22023'; end if;
  update plc.policy set name = btrim(p_name), academic_year = p_year, rules = coalesce(p_rules, '{}'::jsonb), updated_at = now() where id = p_id and org_id = p_org;
  return p_id;
end $$;

-- copy any version into a new draft (the way to change an active policy)
create or replace function plc.copy_policy(p_id bigint, p_year integer default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare p plc.policy; v_id bigint;
begin
  select * into p from plc.policy where id = p_id;
  if p.id is null or not plc._d_head(p.org_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(p.org_id);
  insert into plc.policy (org_id, academic_year, name, rules, created_by)
  values (p.org_id, coalesce(p_year, p.academic_year), left(p.name || ' (copy)', 150), p.rules, auth.uid()) returning id into v_id;
  return v_id;
end $$;

-- activate a draft from a date: the previous active version of that academic year is archived (its offers keep their snapshot)
create or replace function plc.activate_policy(p_id bigint, p_from date default null) returns void
language plpgsql security definer set search_path = '' as $$
declare p plc.policy;
begin
  select * into p from plc.policy where id = p_id for update;
  if p.id is null or not plc._d_head(p.org_id) then raise exception 'Only the TPO head can activate a policy' using errcode = '42501'; end if;
  perform plc._d_writable(p.org_id);
  if p.status <> 'draft' then raise exception 'Only a draft can be activated' using errcode = '22023'; end if;
  -- the version it replaces is archived now, so the new one must be in force now too (a future date would leave a gap)
  if p_from is not null and p_from > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Activate on or before today; save the draft and activate it on the day it starts' using errcode = '22023';
  end if;
  update plc.policy set status = 'archived', updated_at = now() where org_id = p.org_id and academic_year = p.academic_year and status = 'active';
  update plc.policy set status = 'active', active_from = coalesce(p_from, (now() at time zone 'Asia/Kolkata')::date),
         activated_by = auth.uid(), activated_at = now(), updated_at = now() where id = p.id;
end $$;

create or replace function plc.archive_policy(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare p plc.policy;
begin
  select * into p from plc.policy where id = p_id;
  if p.id is null or not plc._d_head(p.org_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(p.org_id);
  if p.status = 'draft' then delete from plc.policy where id = p.id; else update plc.policy set status = 'archived', updated_at = now() where id = p.id; end if;
end $$;

-- ============================================================ 9. exceptions (tpo_head only, reason required, logged by the audit trail)
create or replace function plc.grant_policy_exception(p_student bigint, p_kind text, p_extra integer, p_reason text, p_expires date default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare s record; v_id bigint;
begin
  select id, org_id into s from plc.student where id = p_student;
  if s.id is null or not plc._d_head(s.org_id) then raise exception 'Only the TPO head can record a policy exception' using errcode = '42501'; end if;
  perform plc._d_writable(s.org_id);
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'A reason is required' using errcode = '22023'; end if;
  insert into plc.policy_exception (org_id, student_id, kind, extra_offers, reason, expires_on, granted_by)
  values (s.org_id, s.id, p_kind, case when p_kind = 'extra_offer' then greatest(1, coalesce(p_extra, 1)) else 0 end, btrim(p_reason), p_expires, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create or replace function plc.revoke_policy_exception(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare x plc.policy_exception;
begin
  select * into x from plc.policy_exception where id = p_id;
  if x.id is null or not plc._d_head(x.org_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(x.org_id);
  update plc.policy_exception set revoked_at = now() where id = x.id and revoked_at is null;
end $$;

-- ============================================================ 10. opt-out
create or replace function plc.request_opt_out(p_org uuid, p_reason text, p_kind text default 'opt_out') returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_student bigint; v_status text; pol plc.policy; r jsonb; v_id bigint;
begin
  v_student := plc._d_my_student(p_org);
  if v_student is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(p_org);
  select status into v_status from plc.student where id = v_student;
  pol := plc.active_policy(p_org); r := plc._d_full(pol.rules);
  if coalesce(p_kind, 'opt_out') = 'opt_out' then
    if not coalesce((r->>'opt_out_allowed')::boolean, true) then raise exception 'The placement policy does not allow opting out' using errcode = '22023'; end if;
    if nullif(r->>'opt_out_deadline', '') is not null and (now() at time zone 'Asia/Kolkata')::date > (r->>'opt_out_deadline')::date then
      raise exception 'The last date to opt out was %', r->>'opt_out_deadline' using errcode = '22023';
    end if;
    if v_status <> 'active' then raise exception 'Only an active student can opt out' using errcode = '22023'; end if;
  elsif p_kind = 'opt_in' then
    if v_status <> 'opted_out' then raise exception 'You have not opted out' using errcode = '22023'; end if;
  else raise exception 'Unknown request' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Please give a reason' using errcode = '22023'; end if;
  insert into plc.opt_out_request (org_id, student_id, reason, kind) values (p_org, v_student, btrim(p_reason), coalesce(p_kind, 'opt_out')) returning id into v_id;
  perform plc._d_notify_office(p_org, 'opt_out_request', 'opt_out:' || v_id);
  return v_id;
exception when unique_violation then raise exception 'You already have a request waiting' using errcode = '23505';
end $$;

create or replace function plc.withdraw_opt_out(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare x plc.opt_out_request;
begin
  select * into x from plc.opt_out_request where id = p_id;
  if x.id is null or x.student_id is distinct from plc._d_my_student(x.org_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  update plc.opt_out_request set status = 'withdrawn', decided_at = now() where id = x.id and status = 'pending';
end $$;

-- a coordinator (or TPO head) decides; approval sets the student's status with the reason
create or replace function plc.decide_opt_out(p_id bigint, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare x plc.opt_out_request; v_new text;
begin
  select * into x from plc.opt_out_request where id = p_id for update;
  if x.id is null or not plc._d_offer_office(x.org_id, x.student_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(x.org_id);
  if x.status <> 'pending' then raise exception 'This request has already been decided' using errcode = '22023'; end if;
  update plc.opt_out_request set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(btrim(coalesce(p_note, '')), '') where id = x.id;
  if p_approve then
    v_new := case x.kind when 'opt_out' then 'opted_out' else 'active' end;
    perform plc._d_set_student_status(x.org_id, x.student_id, v_new,
      case x.kind when 'opt_out' then 'Opted out: ' else 'Opted back in: ' end || x.reason);
  end if;
  perform plc._d_notify_student(x.org_id, x.student_id, 'opt_out_decided', 'opt_out:' || x.id);
end $$;

-- ============================================================ 11. small bridges to other packages (own names; no-ops if a package is missing)
-- student status with B's status log (B's plc.set_student_status checks office scope, so a student's own acceptance could not use it;
-- every caller of this helper has made its own role check first)
create or replace function plc._d_set_student_status(p_org uuid, p_student bigint, p_status text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_from text;
begin
  select status into v_from from plc.student where org_id = p_org and id = p_student for update;
  if v_from is null or v_from = p_status then return; end if;
  update plc.student set status = p_status, status_reason = left(p_reason, 300), status_by = auth.uid(), status_at = now()
   where org_id = p_org and id = p_student;
  insert into plc.student_status_log (org_id, student_id, from_status, to_status, reason) values (p_org, p_student, v_from, p_status, left(p_reason, 300));
end $$;

create or replace function plc._d_notify_student(p_org uuid, p_student bigint, p_kind text, p_ref text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  select user_id into v_user from plc.student where org_id = p_org and id = p_student;
  if v_user is null or to_regprocedure('plc.notify(uuid,uuid,text,text)') is null then return; end if;
  execute 'select plc.notify($1, $2, $3, $4)' using p_org, v_user, p_kind, p_ref;
exception when others then raise warning 'notify skipped: %', sqlerrm;
end $$;

create or replace function plc._d_notify_office(p_org uuid, p_kind text, p_ref text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if to_regprocedure('plc.notify_office(uuid,text,text)') is null then return; end if;
  execute 'select plc.notify_office($1, $2, $3)' using p_org, p_kind, p_ref;
exception when others then raise warning 'notify skipped: %', sqlerrm;
end $$;

-- ============================================================ 12. grants
revoke all on function plc._d_writable(uuid), plc._d_office_write(uuid), plc._d_office_read(uuid), plc._d_head(uuid), plc._d_my_student(uuid),
  plc._d_check_set(uuid, jsonb, numeric, text, bigint, bigint), plc._d_set_student_status(uuid, bigint, text, text),
  plc._d_notify_student(uuid, bigint, text, text), plc._d_notify_office(uuid, text, text),
  plc.active_policy(uuid, date) from public, anon;
revoke all on function plc._d_eval(jsonb, text, text, numeric, integer, numeric, boolean, integer, integer, integer, integer, boolean, text),
  plc._d_rules_ok(jsonb), plc._d_full(jsonb), plc._d_inr(numeric) from public, anon, authenticated;
grant execute on function plc._d_rules_ok(jsonb) to service_role;
-- row policies call these two, so authenticated keeps execute on them (they only answer about the caller)
grant execute on function plc._d_office_read(uuid), plc._d_my_student(uuid) to authenticated;
revoke all on function plc._d_offer_office(uuid, bigint) from public, anon, authenticated;
revoke all on function plc.policy_tier(jsonb, numeric), plc.policy_defaults() from public, anon;
grant execute on function plc.policy_tier(jsonb, numeric), plc.policy_defaults() to authenticated;
revoke all on function plc._d_writable(uuid), plc._d_check_set(uuid, jsonb, numeric, text, bigint, bigint), plc._d_set_student_status(uuid, bigint, text, text),
  plc._d_notify_student(uuid, bigint, text, text), plc._d_notify_office(uuid, text, text), plc.active_policy(uuid, date) from authenticated;
revoke all on function plc.policy_check(bigint, numeric, text, bigint, bigint), plc.policy_block_set(uuid, numeric, text),
  plc.policy_simulate(uuid, jsonb, numeric, text, integer), plc.save_policy(uuid, bigint, text, integer, jsonb), plc.copy_policy(bigint, integer),
  plc.activate_policy(bigint, date), plc.archive_policy(bigint), plc.grant_policy_exception(bigint, text, integer, text, date),
  plc.revoke_policy_exception(bigint), plc.request_opt_out(uuid, text, text), plc.withdraw_opt_out(bigint), plc.decide_opt_out(bigint, boolean, text)
  from public, anon;
grant execute on function plc.policy_check(bigint, numeric, text, bigint, bigint), plc.policy_block_set(uuid, numeric, text),
  plc.policy_simulate(uuid, jsonb, numeric, text, integer), plc.save_policy(uuid, bigint, text, integer, jsonb), plc.copy_policy(bigint, integer),
  plc.activate_policy(bigint, date), plc.archive_policy(bigint), plc.grant_policy_exception(bigint, text, integer, text, date),
  plc.revoke_policy_exception(bigint), plc.request_opt_out(uuid, text, text), plc.withdraw_opt_out(bigint), plc.decide_opt_out(bigint, boolean, text)
  to authenticated;

notify pgrst, 'reload schema';
commit;
