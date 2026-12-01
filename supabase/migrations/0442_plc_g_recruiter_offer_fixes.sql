-- Eternity Placement, gap-filler G (3 of 5): recruiter and offer fixes from review 1. Needs 0400-0418, 0440. Idempotent.
--   H1  plc._d_is_recruiter needs a live recruiter login (plc.my_recruiter: active, company not blacklisted, subscription, second
--       step) of that very company. A recruiter sees and changes an offer or internship only when the student shared their profile
--       for the drive it came from (plc._rec_can_see) or the company itself made it (offer source 'recruiter', or an internship
--       from such an offer; a PPO from an internship the company can see). Enforced in recruiter_offers, recruiter_internships,
--       offer_letter_key, internship_letter_key and, for every write, in the trigger plc._g_offer_scope_gate.
--   M1  Accepting an upgrade releases the offer it replaces (trigger g_offer_upgrade_release): that offer becomes 'released' (new
--       status) with the reason, its application leaves 'offered' (0440), the office is told (offer_released). A released offer no
--       longer counts as a hire or an accepted offer in reports, but still counts in the policy engine (plc._d_check_set, LIVE
--       text + 'released'), so dream re-attempts are counted exactly as before.
--   M8  Changing the terms of an issued offer keeps the old terms (plc.offer_term_change) and tells the student, and the office
--       when the company changed them (offer_changed).
--   L3  plc.r_drives no longer returns all_applicants (key kept, always null): visible minus all told who refused sharing.
--   L4  plc.r_rounds and plc.r_resume_view give the student's name only when the institution shows names to recruiters.
--   L6  plc.r_shortlist honours recruiter_setting.allow_results.
begin;

-- ============================================================ H1
-- LIVE text of plc._d_is_recruiter (0408) narrowed to plc.my_recruiter
create or replace function plc._d_is_recruiter(p_org uuid, p_company bigint) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_company is null or to_regclass('plc.recruiter_user') is null then return false; end if;
  return coalesce(plc._rec_company(p_org) = p_company, false);
end $$;

-- the recruiter may see this internship / offer row (internal; called after _d_is_recruiter)
create or replace function plc._g_rec_intern_row(p_org uuid, p_app bigint, p_offer bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select (p_app is not null and plc._rec_can_see(p_org, p_app, 'profile_share'))
      or (p_offer is not null and exists (select 1 from plc.offer o where o.org_id = p_org and o.id = p_offer
                                            and (o.source = 'recruiter' or (o.application_id is not null and plc._rec_can_see(p_org, o.application_id, 'profile_share')))))
$$;
create or replace function plc._g_rec_offer_row(p_org uuid, p_source text, p_app bigint, p_internship bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_source = 'recruiter'
      or (p_app is not null and plc._rec_can_see(p_org, p_app, 'profile_share'))
      or (p_internship is not null and exists (select 1 from plc.internship i where i.org_id = p_org and i.id = p_internship
                                                 and plc._g_rec_intern_row(p_org, i.application_id, i.offer_id)))
$$;
revoke all on function plc._g_rec_intern_row(uuid, bigint, bigint), plc._g_rec_offer_row(uuid, text, bigint, bigint) from public, anon, authenticated;

-- LIVE text of plc.recruiter_offers (0408) + row visibility
create or replace function plc.recruiter_offers(p_org uuid, p_company bigint)
returns table (id bigint, student_name text, programme text, kind text, title text, ctc_total numeric, ctc_breakup jsonb, location text,
  joining_date date, offered_on date, accept_by date, status text, has_letter boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not plc._d_is_recruiter(p_org, p_company) then raise exception 'Not allowed' using errcode = '42501'; end if;
  return query select o.id, s.full_name, s.programme, o.kind, o.title, o.ctc_total, o.ctc_breakup, o.location, o.joining_date, o.offered_on,
         o.accept_by, o.status, o.letter_key is not null
    from plc.offer o join plc.student s on s.id = o.student_id
   where o.org_id = p_org and o.company_id = p_company and plc._g_rec_offer_row(o.org_id, o.source, o.application_id, o.internship_id)
   order by o.offered_on desc, o.id desc limit 500;
end $$;

-- LIVE text of plc.recruiter_internships (0408) + row visibility
create or replace function plc.recruiter_internships(p_org uuid, p_company bigint)
returns table (id bigint, student_name text, programme text, title text, stipend numeric, start_on date, end_on date, status text,
  mentor text, feedback jsonb, ppo_offer_id bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not plc._d_is_recruiter(p_org, p_company) then raise exception 'Not allowed' using errcode = '42501'; end if;
  return query select i.id, s.full_name, s.programme, i.title, i.stipend, i.start_on, i.end_on, i.status, i.mentor, i.feedback, i.ppo_offer_id
    from plc.internship i join plc.student s on s.id = i.student_id
   where i.org_id = p_org and i.company_id = p_company and plc._g_rec_intern_row(i.org_id, i.application_id, i.offer_id)
   order by i.start_on desc nulls last, i.id desc limit 500;
end $$;

-- 0440 text of plc.offer_letter_key + recruiter row visibility
create or replace function plc.offer_letter_key(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare o plc.offer;
begin
  select * into o from plc.offer where id = p_id and org_id = p_org;
  if o.id is null or o.letter_key is null then return null; end if;
  if not ((plc._stu_visible(o.org_id, o.student_id) and plc._g_offer_co_ok(o.org_id, o.company_id, o.student_id))
          or (plc._d_is_recruiter(o.org_id, o.company_id) and plc._g_rec_offer_row(o.org_id, o.source, o.application_id, o.internship_id))) then return null; end if;
  if o.student_id is distinct from plc.my_student(o.org_id) then
    perform plc.log_access(o.org_id, 'download', 'offer_letter:' || o.id, coalesce(o.letter_name, 'Offer letter'));
  end if;
  return o.letter_key;
end $$;

-- 0440 text of plc.internship_letter_key + recruiter row visibility
create or replace function plc.internship_letter_key(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare i plc.internship;
begin
  select * into i from plc.internship where id = p_id and org_id = p_org;
  if i.id is null or i.completion_letter_key is null then return null; end if;
  if not ((plc._stu_visible(i.org_id, i.student_id) and plc._g_offer_co_ok(i.org_id, i.company_id, i.student_id))
          or (plc._d_is_recruiter(i.org_id, i.company_id) and plc._g_rec_intern_row(i.org_id, i.application_id, i.offer_id))) then return null; end if;
  if i.student_id is distinct from plc.my_student(i.org_id) then
    perform plc.log_access(i.org_id, 'download', 'internship_letter:' || i.id, 'Internship completion letter');
  end if;
  return i.completion_letter_key;
end $$;

-- 0440 trigger + recruiter row visibility on every change (inserts by a recruiter are checked by D's d_offer_recruiter_gate)
create or replace function plc._g_offer_scope_gate() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or coalesce(auth.role(), '') = 'service_role' then return new; end if;
  if plc._g_offer_co_ok(new.org_id, new.company_id, new.student_id) and plc.role(new.org_id) is not null then return new; end if;
  if new.student_id = plc.my_student(new.org_id) then return new; end if;
  if plc._d_is_recruiter(new.org_id, new.company_id) then
    if tg_op = 'INSERT' then return new; end if;
    if tg_table_name = 'offer' and plc._g_rec_offer_row(new.org_id, new.source, new.application_id, new.internship_id) then return new; end if;
    if tg_table_name = 'internship' and plc._g_rec_intern_row(new.org_id, new.application_id, new.offer_id) then return new; end if;
    raise exception 'This student has not shared their profile with your company' using errcode = '42501';
  end if;
  if plc.role(new.org_id) is null then return new; end if;   -- other definer paths (e.g. a student's own internship row) keep their own checks
  raise exception 'This company is outside your scope' using errcode = '42501';
end $$;

-- ============================================================ M1: an upgrade releases the replaced offer
alter table plc.offer drop constraint if exists offer_status_check;
alter table plc.offer add constraint offer_status_check
  check (status in ('issued', 'accepted', 'declined', 'expired', 'revoked', 'joined', 'reneged', 'released'));

-- LIVE text of plc._d_check_set (0407) with released offers still counted (attempts and held offers, as when both were accepted)
create or replace function plc._d_check_set(p_org uuid, p_rules jsonb, p_ctc numeric, p_kind text, p_student bigint DEFAULT NULL::bigint, p_exclude_offer bigint DEFAULT NULL::bigint)
 RETURNS TABLE(student_id bigint, allowed boolean, reason text, tier text, path text, held integer, best_ctc numeric, current_offer_id bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
             and (o.status in ('accepted', 'joined', 'released') or (o.status = 'issued' and $2->>'offer_counts_when' = 'issued')) as counts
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
end $function$;

-- LIVE text of plc.offer_set_status (0408): a released offer may still be revoked by the company or the office
create or replace function plc.offer_set_status(p_offer bigint, p_status text, p_reason text DEFAULT NULL::text, p_joined_on date DEFAULT NULL::date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o plc.offer; s_status text;
begin
  select * into o from plc.offer where id = p_offer for update;
  if o.id is null or not plc._d_offer_office(o.org_id, o.student_id) then
    -- a recruiter may revoke an offer of its own company with a reason
    if not (o.id is not null and p_status = 'revoked' and plc._d_is_recruiter(o.org_id, o.company_id)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  end if;
  perform plc._d_writable(o.org_id);
  if p_status = 'revoked' and o.status not in ('issued', 'accepted', 'released') then raise exception 'Only an open, accepted or released offer can be revoked' using errcode = '22023';
  elsif p_status = 'joined' and o.status <> 'accepted' then raise exception 'Only an accepted offer can be marked joined' using errcode = '22023';
  elsif p_status = 'reneged' and o.status <> 'accepted' then raise exception 'Only an accepted offer can be marked as not joined' using errcode = '22023';
  elsif p_status not in ('revoked', 'joined', 'reneged') then raise exception 'Unknown status' using errcode = '22023';
  end if;
  if p_status in ('revoked', 'reneged') and char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason' using errcode = '22023'; end if;
  update plc.offer set status = p_status, status_reason = nullif(btrim(coalesce(p_reason, '')), ''),
         joined_on = case when p_status = 'joined' then coalesce(p_joined_on, joining_date, (now() at time zone 'Asia/Kolkata')::date) else joined_on end,
         updated_at = now() where id = o.id;
  if p_status = 'joined' and o.application_id is not null then
    begin execute 'update plc.application set status = ''joined'', status_by = auth.uid(), status_at = now() where org_id = $1 and id = $2' using o.org_id, o.application_id;
    exception when others then raise warning 'application status not changed: %', sqlerrm; end;
  end if;
  if p_status in ('revoked', 'reneged') and o.kind <> 'internship' then
    select status into s_status from plc.student where org_id = o.org_id and id = o.student_id;
    if s_status = 'placed' and not exists (select 1 from plc.offer x where x.org_id = o.org_id and x.student_id = o.student_id and x.id <> o.id
                                              and x.kind <> 'internship' and x.status in ('accepted', 'joined')) then
      perform plc._d_set_student_status(o.org_id, o.student_id, 'active', 'Offer #' || o.id || ' ' || p_status || ': ' || btrim(p_reason));
    end if;
  end if;
  perform plc._d_notify_student(o.org_id, o.student_id, 'offer_' || p_status, 'offer:' || o.id);
end $function$;

-- 0440 text of plc._g_offer_app_follow + released (-> withdrawn, "released for a better offer")
create or replace function plc._g_offer_app_follow() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.application_id is null or new.status is not distinct from old.status
     or new.status not in ('declined', 'expired', 'revoked', 'reneged', 'released') then return null; end if;
  update plc.application a
     set status = case when new.status = 'revoked' then 'rejected' else 'withdrawn' end,
         status_reason = left('Offer #' || new.id || ' ' || case new.status
             when 'declined' then 'declined' when 'expired' then 'expired without an answer'
             when 'reneged' then 'accepted but not joined' when 'released' then 'released for a better offer' else 'revoked' end
           || coalesce(': ' || nullif(btrim(coalesce(new.status_reason, '')), ''), ''), 300),
         status_by = auth.uid(), status_at = now()
   where a.org_id = new.org_id and a.id = new.application_id and a.status = 'offered'
     and not exists (select 1 from plc.offer x where x.org_id = new.org_id and x.application_id = new.application_id and x.id <> new.id
                       and x.status in ('issued', 'accepted', 'joined'));
  return null;
end $$;

create or replace function plc._g_offer_upgrade_release() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_old bigint := nullif(new.accept_check ->> 'current_offer_id', '')::bigint;
begin
  if new.status <> 'accepted' or old.status = 'accepted' or coalesce(new.accept_check ->> 'path', '') <> 'upgrade' or v_old is null or v_old = new.id then return null; end if;
  update plc.offer set status = 'released', status_reason = left('Released on accepting a better offer (#' || new.id || ', upgrade under the placement policy)', 500),
         decided_at = now(), decided_by = auth.uid(), updated_at = now()
   where org_id = new.org_id and id = v_old and student_id = new.student_id and status = 'accepted';
  if found then perform plc._d_notify_office(new.org_id, 'offer_released', 'offer:' || v_old); end if;
  return null;
end $$;
revoke all on function plc._g_offer_upgrade_release() from public, anon, authenticated;
drop trigger if exists g_offer_upgrade_release on plc.offer;
create trigger g_offer_upgrade_release after update of status on plc.offer for each row execute function plc._g_offer_upgrade_release();

-- ============================================================ M8: term changes are kept and told
create table if not exists plc.offer_term_change (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation (id) on delete cascade,
  offer_id   bigint not null,
  old_terms  jsonb not null,
  new_terms  jsonb not null,
  by_side    text not null check (by_side in ('office', 'recruiter', 'system')),
  changed_by uuid,
  at         timestamptz not null default now(),
  foreign key (org_id, offer_id) references plc.offer (org_id, id) on delete cascade
);
create index if not exists plc_offer_term_change_offer on plc.offer_term_change (org_id, offer_id, at desc);
alter table plc.offer_term_change enable row level security;
revoke all on plc.offer_term_change from public, anon, authenticated;
grant select on plc.offer_term_change to authenticated;
grant all on plc.offer_term_change to service_role;
drop policy if exists g_offer_term_change_read on plc.offer_term_change;
create policy g_offer_term_change_read on plc.offer_term_change for select to authenticated
  using (exists (select 1 from plc.offer o where o.org_id = offer_term_change.org_id and o.id = offer_term_change.offer_id));   -- the offer's own row rules
select plc.audit_attach('plc.offer_term_change');

create or replace function plc._g_offer_terms() returns trigger
language plpgsql security definer set search_path = '' as $$
declare o jsonb; n jsonb; v_side text;
begin
  o := jsonb_build_object('title', old.title, 'ctc_total', old.ctc_total, 'ctc_breakup', old.ctc_breakup, 'location', old.location,
                          'joining_date', old.joining_date, 'accept_by', old.accept_by);
  n := jsonb_build_object('title', new.title, 'ctc_total', new.ctc_total, 'ctc_breakup', new.ctc_breakup, 'location', new.location,
                          'joining_date', new.joining_date, 'accept_by', new.accept_by);
  if o = n then return null; end if;
  v_side := case when auth.uid() is null then 'system' when plc.role(new.org_id) is not null then 'office'
                 when plc._d_is_recruiter(new.org_id, new.company_id) then 'recruiter' else 'system' end;
  insert into plc.offer_term_change (org_id, offer_id, old_terms, new_terms, by_side, changed_by) values (new.org_id, new.id, o, n, v_side, auth.uid());
  perform plc._d_notify_student(new.org_id, new.student_id, 'offer_changed', 'offer:' || new.id);
  if v_side = 'recruiter' then perform plc._d_notify_office(new.org_id, 'offer_changed', 'offer:' || new.id); end if;
  return null;
end $$;
revoke all on function plc._g_offer_terms() from public, anon, authenticated;
drop trigger if exists g_offer_terms on plc.offer;
create trigger g_offer_terms after update of title, ctc_total, ctc_breakup, location, joining_date, accept_by on plc.offer
  for each row when (old.status = 'issued') execute function plc._g_offer_terms();

-- the bell's wording for the two new kinds (0440 text of plc._notify_text + offer_released, offer_changed)
create or replace function plc._notify_text(p_kind text, p_ref text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('title', case p_kind
      when 'student_status' then 'Your placement status changed'
      when 'credential_verified' then 'A document you uploaded was verified'
      when 'credential_rejected' then 'A document you uploaded was not accepted'
      when 'change_approved' then 'Your correction request was approved'
      when 'change_rejected' then 'Your correction request was not approved'
      when 'application_status' then 'An application of yours changed'
      when 'round_result' then 'A round result was recorded'
      when 'slot_scheduled' then 'An interview time was set for you'
      when 'slot_moved' then 'Your interview time changed'
      when 'slot_cancelled' then 'An interview time was cancelled'
      when 'drive_open' then 'A new drive is open for registration'
      when 'drive_cancelled' then 'A drive was cancelled'
      when 'offer_issued' then 'You have a new offer'
      when 'offer_expired' then 'An offer expired'
      when 'offers_expired' then 'Offers expired without an answer'
      when 'offer_revoked' then 'An offer was revoked'
      when 'offer_released' then 'An accepted offer was released for a better one'
      when 'offer_changed' then 'The terms of an offer changed'
      when 'training_seat' then 'A seat opened for you in a training'
      when 'reminder_round' then 'Reminder: a round within 24 hours'
      when 'reminder_session' then 'Reminder: a training session within 24 hours'
      when 'reminder_test' then 'Reminder: a mock test closes within 24 hours'
      when 'reminder_offer' then 'Reminder: answer your offer by tomorrow'
      when 'recruiter_joined' then 'A recruiter accepted an invitation'
      when 'job_pending' then 'A recruiter posted a job for approval'
      when 'slot_proposed' then 'A recruiter proposed an interview time'
      when 'data_request' then 'A student made a data request'
      when 'data_request_done' then 'Your data request was decided'
      else initcap(replace(coalesce(p_kind, 'update'), '_', ' ')) end,
    'href', case split_part(coalesce(p_ref, ''), ':', 1)
      when 'application' then '/s/applications' when 'offer' then '/s/offers' when 'training' then '/s/training' when 'test' then '/s/tests'
      when 'slot' then null when 'round' then null when 'company' then '/office/recruiters' when 'job' then '/office/jobs'
      when 'data_request' then '/office/privacy' when 'credential' then '/s/profile' when 'change_request' then '/s/profile' when 'student' then '/s/profile'
      when 'offers_expired' then '/office/offers?status=expired'
      else null end)
$$;

-- ============================================================ L3: no total next to the visible count
-- LIVE text of plc.r_drives (0410); all_applicants kept as a key for older pages, always null
create or replace function plc.r_drives(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_co bigint := plc._rec_need(p_org);
begin
  return coalesce((select jsonb_agg(x order by x ->> 'starts_on' desc nulls last) from (
    select jsonb_build_object('id', d.id, 'title', coalesce(d.title, c.name), 'kind', d.kind, 'status', d.status, 'starts_on', d.starts_on, 'ends_on', d.ends_on,
             'venue', d.venue, 'registration_deadline', d.registration_deadline,
             'jobs', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'title', j.title, 'kind', j.kind, 'status', j.status) order by j.id), '[]') from plc.job j where j.drive_id = d.id),
             'visible_applicants', (select count(*) from plc.application a join plc.job j on j.id = a.job_id where j.drive_id = d.id
                                      and a.status in ('registered', 'shortlisted', 'rejected', 'offered', 'joined', 'no_show') and plc._consent_granted(a.student_id, d.id, 'profile_share')),
             'all_applicants', null) x
      from plc.drive d join plc.company c on c.id = d.company_id join plc.drive_share sh on sh.drive_id = d.id and sh.open
     where d.org_id = p_org and d.company_id = v_co and d.status <> 'cancelled') z), '[]');
end $$;

-- ============================================================ L4: names only when the institution shows them
-- LIVE text of plc.r_rounds (0410) with the name behind the field list
create or replace function plc.r_rounds(p_org uuid, p_drive bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_names boolean;
begin
  perform plc._rec_need(p_org);
  if not plc._rec_drive_ok(p_org, p_drive) then raise exception 'Drive not found'; end if;
  v_names := 'full_name' = any (plc.recruiter_visible_fields(p_org));
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'seq', r.seq, 'name', r.name, 'kind', r.kind, 'mode', r.mode, 'starts_at', r.starts_at, 'ends_at', r.ends_at,
           'venue', r.venue, 'meet_url', r.meet_url, 'status', r.status, 'elimination', r.elimination,
           'results', (select count(*) from plc.round_result rr where rr.round_id = r.id and plc._rec_can_see(p_org, rr.application_id, 'profile_share')),
           'slots', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'application_id', s.application_id,
                     'name', case when v_names then (select st.full_name from plc.application a join plc.student st on st.id = a.student_id where a.id = s.application_id)
                                  else 'Applicant #' || s.application_id end,
                     'starts_at', s.starts_at, 'ends_at', s.ends_at, 'meet_url', s.meet_url, 'status', s.status, 'approved', s.approved, 'proposed_by', s.proposed_by) order by s.starts_at)
               from plc.slot s where s.round_id = r.id and s.status <> 'cancelled' and plc._rec_can_see(p_org, s.application_id, 'profile_share')), '[]')) order by r.seq)
    from plc.round r where r.drive_id = p_drive), '[]');
end $$;

-- LIVE text of plc.r_resume_view (0413) with the name behind the field list
create or replace function plc.r_resume_view(p_org uuid, p_app bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a plc.application; s plc.student; r plc.resume; p plc.student_profile; v_contact boolean; f text[];
begin
  perform plc._rec_need(p_org);
  f := plc.recruiter_visible_fields(p_org);
  if not ('resume' = any (f)) or not plc._rec_can_see(p_org, p_app, 'resume_share') then raise exception 'Resume not available'; end if;
  select * into a from plc.application where org_id = p_org and id = p_app;
  select * into r from plc.resume where id = a.resume_id and student_id = a.student_id and a.resume_kind = 'built';
  if r.id is null then raise exception 'Resume not available'; end if;
  select * into s from plc.student where id = a.student_id;
  select * into p from plc.student_profile where student_id = s.id;
  v_contact := plc._rec_can_see(p_org, p_app, 'contact_share');
  perform plc.log_access(p_org, 'view', 'resume:' || a.id, case when 'full_name' = any (f) then s.full_name else 'Applicant #' || a.id end || ': resume');
  return jsonb_build_object('id', r.id, 'title', r.title, 'template', r.template_key, 'data', r.data, 'approval', r.approval, 'review_note', null,
    'is_default', r.is_default, 'updated_at', r.updated_at, 'show_photo', false,
    'student', jsonb_build_object('id', null, 'name', case when 'full_name' = any (f) then s.full_name else 'Applicant #' || a.id end,
       'email', case when v_contact then s.email end, 'phone', case when v_contact then s.phone end,
       'programme', case when 'programme' = any (f) then s.programme end, 'branch', case when 'branch' = any (f) then s.branch end,
       'batch_year', case when 'batch_year' = any (f) then s.batch_year end, 'campus', case when 'campus' = any (f) then s.campus end,
       'roll_number', case when 'roll_number' = any (f) then s.roll_number end, 'headline', case when 'headline' = any (f) then p.headline end,
       'linkedin', case when 'links' = any (f) then p.linkedin end, 'github', case when 'links' = any (f) then p.github end, 'portfolio', case when 'links' = any (f) then p.portfolio end),
    'education', jsonb_build_object('cgpa', case when 'cgpa' = any (f) then s.cgpa end, 'tenth_pct', case when 'tenth_pct' = any (f) then s.tenth_pct end,
       'twelfth_pct', case when 'twelfth_pct' = any (f) then s.twelfth_pct end, 'diploma_pct', case when 'diploma_pct' = any (f) then s.diploma_pct end,
       'ug_pct', case when 'ug_pct' = any (f) then s.ug_pct end, 'active_backlogs', case when 'active_backlogs' = any (f) then s.active_backlogs else 0 end,
       'verified_via', s.verified_via,
       'terms', case when 'cgpa' = any (f) then coalesce((select jsonb_agg(jsonb_build_object('term', t.term, 'label', t.label, 'sgpa', t.sgpa) order by t.term) from plc.academic_term t where t.student_id = s.id), '[]') else '[]' end));
end $$;

-- ============================================================ L6: shortlisting is a result
-- LIVE text of plc.r_shortlist (0410) + the allow_results switch
create or replace function plc.r_shortlist(p_org uuid, p_apps bigint[], p_status text, p_reason text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  perform plc._rec_need(p_org);
  if not coalesce((select s.allow_results from plc.recruiter_setting s where s.org_id = p_org), true) then raise exception 'The institution records results itself'; end if;
  if p_status not in ('shortlisted', 'rejected') then raise exception 'Shortlist or reject only'; end if;
  if cardinality(coalesce(p_apps, '{}')) = 0 or cardinality(p_apps) > 2000 then raise exception 'Choose 1 to 2000 applicants'; end if;
  if p_status = 'rejected' and char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give the reason'; end if;
  if exists (select 1 from unnest(p_apps) x where not plc._rec_can_see(p_org, x, 'profile_share')) then raise exception 'Some applicants are not visible to you'; end if;
  if exists (select 1 from plc.application a where a.id = any (p_apps) and a.status in ('offered', 'joined')) then raise exception 'Some of these students already have an offer'; end if;
  update plc.application set status = p_status, status_reason = left(coalesce(nullif(btrim(p_reason), ''), 'By the recruiter'), 300), status_by = auth.uid(), status_at = now()
   where org_id = p_org and id = any (p_apps) and status in ('registered', 'shortlisted', 'rejected') and status <> p_status;
  get diagnostics v_n = row_count;
  perform plc._c_notify_app(x, 'application_status') from unnest(p_apps) x;
  return v_n;
end $$;

notify pgrst, 'reload schema';
commit;
