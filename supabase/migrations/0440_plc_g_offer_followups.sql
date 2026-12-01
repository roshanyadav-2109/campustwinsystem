-- Eternity Placement, gap-filler G (1 of 5): offers follow-ups. Needs 0400-0418. Idempotent.
--   1. The application follows its offer. When an offer made on a drive application is declined, expires, is revoked or the student
--      does not join, the application leaves 'offered' (trigger plc._g_offer_app_follow on plc.offer, so every path is covered: the
--      student, the office on behalf, a recruiter, the nightly expiry). Mapping, within C's status set:
--        declined -> withdrawn ("Offer #n declined"), expired -> withdrawn ("Offer #n expired without an answer"),
--        reneged  -> withdrawn ("Offer #n accepted but not joined"), revoked -> rejected ("Offer #n revoked: <reason>").
--      Only an application still 'offered' with no other live offer moves. Existing rows are brought in line once (writable orgs).
--   2. plc.expire_offers (nightly, LIVE text + notices): the student gets "An offer expired" for each offer; the office gets one notice
--      per organisation per run (one offer: a link to it; several: "Offers expired without an answer" linking to the expired list).
--   3. Coordinator company scope applies to offers and internships, as it does to companies (0404 plc._c_company_ok): a coordinator
--      whose grant lists companies reads and changes only those companies' offers and internships. Reads: restrictive row policies
--      plus the definer reads (offer_list, offer_letter_key, internship_letter_key, offer_verify_token); writes: trigger
--      plc._g_offer_scope_gate (the student, recruiters, the TPO head and nightly jobs pass). Reports stay scoped by students.
--   4. plc.queue_file_delete (LIVE text + offer/ and internship/ keys): a replaced offer or internship letter whose delete failed is
--      queued and retried; refused while any row still points at the key; the office of the student or the company's recruiter only.
begin;

-- ============================================================ 1. application follows the offer
create or replace function plc._g_offer_app_follow() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.application_id is null or new.status is not distinct from old.status
     or new.status not in ('declined', 'expired', 'revoked', 'reneged') then return null; end if;
  update plc.application a
     set status = case when new.status = 'revoked' then 'rejected' else 'withdrawn' end,
         status_reason = left('Offer #' || new.id || ' ' || case new.status
             when 'declined' then 'declined' when 'expired' then 'expired without an answer'
             when 'reneged' then 'accepted but not joined' else 'revoked' end
           || coalesce(': ' || nullif(btrim(coalesce(new.status_reason, '')), ''), ''), 300),
         status_by = auth.uid(), status_at = now()
   where a.org_id = new.org_id and a.id = new.application_id and a.status = 'offered'
     and not exists (select 1 from plc.offer x where x.org_id = new.org_id and x.application_id = new.application_id and x.id <> new.id
                       and x.status in ('issued', 'accepted', 'joined'));
  return null;
end $$;
revoke all on function plc._g_offer_app_follow() from public, anon, authenticated;
drop trigger if exists g_offer_app_follow on plc.offer;
create trigger g_offer_app_follow after update of status on plc.offer for each row execute function plc._g_offer_app_follow();

-- bring existing rows in line (latest offer of each application decides; read-only organisations are left alone)
update plc.application a
   set status = case lo.status when 'revoked' then 'rejected' else 'withdrawn' end,
       status_reason = left('Offer #' || lo.id || ' ' || case lo.status
           when 'declined' then 'declined' when 'expired' then 'expired without an answer'
           when 'reneged' then 'accepted but not joined' else 'revoked' end
         || coalesce(': ' || nullif(btrim(coalesce(lo.status_reason, '')), ''), ''), 300),
       status_at = now()
  from (select distinct on (o.org_id, o.application_id) o.org_id, o.application_id, o.id, o.status, o.status_reason
          from plc.offer o where o.application_id is not null order by o.org_id, o.application_id, o.id desc) lo
 where a.org_id = lo.org_id and a.id = lo.application_id and a.status = 'offered'
   and lo.status in ('declined', 'expired', 'revoked', 'reneged')
   and not exists (select 1 from plc.offer x where x.org_id = a.org_id and x.application_id = a.id and x.status in ('issued', 'accepted', 'joined'))
   and plc.writable(a.org_id);

-- ============================================================ 2. nightly expiry with notices
-- LIVE text of plc._notify_text (0412) with one kind added: offers_expired (office summary) and its link.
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

-- LIVE text of plc.expire_offers (0408) plus the notices. One statement expires; notices are sent after (a notice never breaks it).
create or replace function plc.expire_offers() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer; v_ids bigint[]; v_orgs uuid[]; v_stus bigint[]; i integer; g record;
        v_day text := to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD');
begin
  with x as (
    update plc.offer set status = 'expired', status_reason = 'Not accepted by the last date', updated_at = now()
     where status = 'issued' and accept_by is not null and accept_by < (now() at time zone 'Asia/Kolkata')::date and plc.writable(org_id)
    returning id, org_id, student_id)
  select coalesce(array_agg(id order by id), '{}'), coalesce(array_agg(org_id order by id), '{}'), coalesce(array_agg(student_id order by id), '{}')
    into v_ids, v_orgs, v_stus from x;
  n := cardinality(v_ids);
  for i in 1 .. n loop
    perform plc._d_notify_student(v_orgs[i], v_stus[i], 'offer_expired', 'offer:' || v_ids[i]);
  end loop;
  for g in select o.org, count(*) c, min(o.id) one from unnest(v_orgs, v_ids) o(org, id) group by o.org loop
    if g.c = 1 then perform plc._d_notify_office(g.org, 'offer_expired', 'offer:' || g.one);
    else perform plc._d_notify_office(g.org, 'offers_expired', 'offers_expired:' || v_day);
    end if;
  end loop;
  return n;
end $$;
revoke all on function plc.expire_offers() from public, anon, authenticated;

-- ============================================================ 3. coordinator company scope on offers and internships
-- true unless the caller is a company-scoped coordinator (and not the TPO head) and the company is outside the grant; the student's
-- own rows always pass. Cheapest test first: most callers are not company-scoped.
create or replace function plc._g_offer_co_ok(p_org uuid, p_company bigint, p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when not plc._c_scoped_coord(p_org) then true
    when plc.has_role(p_org, 'tpo_head') then true
    when plc._c_in_scope(p_org, p_company) then true
    else coalesce(p_student = plc.my_student(p_org), false) end
$$;
revoke all on function plc._g_offer_co_ok(uuid, bigint, bigint) from public, anon;
grant execute on function plc._g_offer_co_ok(uuid, bigint, bigint) to authenticated, service_role;   -- used by row policies

drop policy if exists g_offer_company_fence on plc.offer;
create policy g_offer_company_fence on plc.offer as restrictive for all to authenticated
  using (plc._g_offer_co_ok(org_id, company_id, student_id));
drop policy if exists g_internship_company_fence on plc.internship;
create policy g_internship_company_fence on plc.internship as restrictive for all to authenticated
  using (plc._g_offer_co_ok(org_id, company_id, student_id));

-- writes go through definer functions (row policies do not apply there): this trigger is the single check for them
create or replace function plc._g_offer_scope_gate() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or coalesce(auth.role(), '') = 'service_role' then return new; end if;
  if plc._g_offer_co_ok(new.org_id, new.company_id, new.student_id) or plc._d_is_recruiter(new.org_id, new.company_id) then return new; end if;
  raise exception 'This company is outside your scope' using errcode = '42501';
end $$;
revoke all on function plc._g_offer_scope_gate() from public, anon, authenticated;
drop trigger if exists g_offer_scope_gate on plc.offer;
create trigger g_offer_scope_gate before insert or update on plc.offer for each row execute function plc._g_offer_scope_gate();
drop trigger if exists g_internship_scope_gate on plc.internship;
create trigger g_internship_scope_gate before insert or update on plc.internship for each row execute function plc._g_offer_scope_gate();

-- LIVE text of plc.offer_list (0408) + the company scope
create or replace function plc.offer_list(p_org uuid, p_status text default null, p_kind text default null, p_company bigint default null,
  p_q text default null, p_batch integer default null, p_limit integer default 50, p_offset integer default 0)
returns table (id bigint, student_id bigint, full_name text, roll_number text, programme text, batch_year smallint, company_id bigint, company text,
  kind text, title text, ctc_total numeric, offered_on date, accept_by date, status text, verified boolean, has_letter boolean, policy_ok boolean, total bigint)
language sql stable security definer set search_path = '' as $$
  select o.id, s.id, s.full_name, s.roll_number, s.programme, s.batch_year, c.id, c.name, o.kind, o.title, o.ctc_total, o.offered_on, o.accept_by, o.status,
         o.verified_at is not null, o.letter_key is not null, coalesce((o.policy_check->>'allowed')::boolean, true), count(*) over ()
    from plc.offer o join plc.student s on s.id = o.student_id join plc.company c on c.id = o.company_id
   where o.org_id = p_org and plc._stu_scope_ok(p_org, s.campus, s.department, s.programme)
     and plc._g_offer_co_ok(p_org, o.company_id, o.student_id)
     and (p_status is null or o.status = p_status) and (p_kind is null or o.kind = p_kind) and (p_company is null or o.company_id = p_company)
     and (p_batch is null or s.batch_year = p_batch)
     and (p_q is null or s.full_name ilike '%' || p_q || '%' or s.roll_number ilike '%' || p_q || '%' or c.name ilike '%' || p_q || '%')
   order by o.offered_on desc, o.id desc
   limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0))
$$;

-- LIVE text of plc.offer_letter_key (0408) + the company scope
create or replace function plc.offer_letter_key(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare o plc.offer;
begin
  select * into o from plc.offer where id = p_id and org_id = p_org;
  if o.id is null or o.letter_key is null then return null; end if;
  if not ((plc._stu_visible(o.org_id, o.student_id) and plc._g_offer_co_ok(o.org_id, o.company_id, o.student_id)) or plc._d_is_recruiter(o.org_id, o.company_id)) then return null; end if;
  if o.student_id is distinct from plc.my_student(o.org_id) then
    perform plc.log_access(o.org_id, 'download', 'offer_letter:' || o.id, coalesce(o.letter_name, 'Offer letter'));
  end if;
  return o.letter_key;
end $$;

-- LIVE text of plc.internship_letter_key (0408) + the company scope
create or replace function plc.internship_letter_key(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare i plc.internship;
begin
  select * into i from plc.internship where id = p_id and org_id = p_org;
  if i.id is null or i.completion_letter_key is null then return null; end if;
  if not ((plc._stu_visible(i.org_id, i.student_id) and plc._g_offer_co_ok(i.org_id, i.company_id, i.student_id)) or plc._d_is_recruiter(i.org_id, i.company_id)) then return null; end if;
  if i.student_id is distinct from plc.my_student(i.org_id) then
    perform plc.log_access(i.org_id, 'download', 'internship_letter:' || i.id, 'Internship completion letter');
  end if;
  return i.completion_letter_key;
end $$;

-- LIVE text of plc.offer_verify_token (0408) + the company scope
create or replace function plc.offer_verify_token(p_offer bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare o plc.offer;
begin
  select * into o from plc.offer where id = p_offer;
  if o.id is null or not plc._stu_visible(o.org_id, o.student_id) or not plc._g_offer_co_ok(o.org_id, o.company_id, o.student_id) then return null; end if;
  return o.verify_token;
end $$;

-- ============================================================ 4. delete-retry queue takes offer and internship letters
-- LIVE text of plc.queue_file_delete (0403) with offer/ and internship/ keys: refused while any row still points at the key; for
-- letters only the office of that student or the company's recruiter (who replaces letters too) may queue.
create or replace function plc.queue_file_delete(p_org uuid, p_key text, p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_kind text := split_part(coalesce(p_key, ''), '/', 3); v_id bigint;
begin
  if auth.uid() is null or p_key is null then return; end if;
  if p_key !~ ('^placement/' || p_org::text || '/(cred|photo|resume|offer|internship)/[0-9]+/[A-Za-z0-9._-]{1,120}$') then return; end if;
  v_id := split_part(p_key, '/', 4)::bigint;
  if v_kind in ('cred', 'photo', 'resume') then
    if not (plc.my_student(p_org) is not null or plc.has_role(p_org, 'viewer') or plc.has_role(p_org, 'faculty_coordinator')
            or plc.has_role(p_org, 'coordinator') or plc._stu_head(p_org)) then return; end if;
  elsif v_kind = 'offer' then
    if not exists (select 1 from plc.offer o where o.org_id = p_org and o.id = v_id
                     and (plc._d_offer_office(o.org_id, o.student_id) or plc._d_is_recruiter(o.org_id, o.company_id))) then return; end if;
  else
    if not exists (select 1 from plc.internship i where i.org_id = p_org and i.id = v_id
                     and (plc._d_offer_office(i.org_id, i.student_id) or plc._d_is_recruiter(i.org_id, i.company_id))) then return; end if;
  end if;
  if exists (select 1 from plc.credential c where c.r2_key = p_key) or exists (select 1 from plc.student_profile p where p.photo_key = p_key)
     or exists (select 1 from plc.resume_file f where f.r2_key = p_key)
     or exists (select 1 from plc.offer o where o.org_id = p_org and o.letter_key = p_key)
     or exists (select 1 from plc.internship i where i.org_id = p_org and i.completion_letter_key = p_key) then return; end if;
  insert into plc.file_purge (org_id, storage_key, error) values (p_org, p_key, left(p_error, 300)) on conflict do nothing;
end $$;
revoke all on function plc.queue_file_delete(uuid, text, text) from public, anon;
grant execute on function plc.queue_file_delete(uuid, text, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
