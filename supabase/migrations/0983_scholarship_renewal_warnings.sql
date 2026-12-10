-- 0983: Scholarship renewal, early warnings and government portal deadlines. Builds on 0846 (scholarships in Eternity Finance).
-- Plan: eternity-plans/student-lifecycle/05-later-semesters.md section 2 (gap 3) and 03-during-the-semester.md section 7 (gap 15).
--
-- WHERE IT LIVES. Owner rule (7 Dec): office work in Eternity Finance, students and parents in CampusTwin.
--   Finance (scholarship cell): renewal rules on a scheme (attendance at least X%, at most N backlogs, CGPA at least Y, documents),
--     "Start renewals": last year's approved awards become renewal applications in next year's scheme (copied, or one the cell
--     chooses), each with a checklist worked out from CampusTwin (attendance, backlogs, CGPA) plus "documents checked"; the cell
--     reviews and decides as any application (fin.scholarship_decide). Government portal windows (NSP / state): open date,
--     last date to apply, institute verification date, who is eligible (social category, minority, disability); the desk shows
--     eligible students who have not applied and the applications still to verify before the verification date.
--   CampusTwin (students, parents of school students, mentors and class teachers): "Attendance 68%: your Merit renewal needs
--     75%", "Backlog in BCA201 puts your Merit renewal at risk"; the portal deadlines with a box to give the portal application id
--     (it lands in Finance as a government record); mentors and class teachers (and the head, HoDs for their departments) see the
--     at-risk list. A weekly notice to each at-risk student (parents of school students), and a nudge to eligible students who
--     have not applied 14, 7, 3 and 1 days before a portal closes, and on the last day.
-- EDITION. Every edition has attendance rules; backlog and CGPA rules count only in colleges and universities (schools have no
--   backlogs or CGPA, so those rules are skipped there). Notices follow notify_family (schools: parents; colleges: the student,
--   parents when the institution keeps them informed).
-- WHAT IS NEW (fin, org_id, read by fee-reading roles, written only through functions, as 0846):
--   scholarship_scheme       + min_attendance, max_backlogs, min_cgpa, renewal ('none' | 'year' | 'semester'), renewed_from.
--   scholarship_application  + renewal_of (last period's application), checklist (worked out, with when).
--   scholarship_portal       a government portal window.
--   scholarship_govt         + window_id (the portal window), by_family (the student reported it from CampusTwin).
-- ATTENDANCE used: the current semester so far (colleges) or the current academic year so far (schools); present and late
--   count as attended, holidays are left out. BACKLOGS: courses whose latest counted result is a fail and never passed since.
--   CGPA: the latest published semester result.
-- scripts/test-0983.sql: renewal flow, checklist, warnings, at-risk scope, portal desk, student report, nudges, refusals.
-- Undo: drop fin.scholarship_portal, the added columns and the functions named here (nothing else uses them).
begin;

alter table fin.scholarship_scheme add column if not exists min_attendance numeric(5,2) check (min_attendance is null or (min_attendance > 0 and min_attendance <= 100));
alter table fin.scholarship_scheme add column if not exists max_backlogs smallint check (max_backlogs is null or max_backlogs between 0 and 50);
alter table fin.scholarship_scheme add column if not exists min_cgpa numeric(4,2) check (min_cgpa is null or (min_cgpa > 0 and min_cgpa <= 10));
alter table fin.scholarship_scheme add column if not exists renewal text not null default 'none' check (renewal in ('none', 'year', 'semester'));
alter table fin.scholarship_scheme add column if not exists renewed_from bigint;
create index if not exists scholarship_scheme_renewed_from on fin.scholarship_scheme (renewed_from) where renewed_from is not null;

alter table fin.scholarship_application add column if not exists renewal_of bigint;
alter table fin.scholarship_application add column if not exists checklist jsonb;
alter table fin.scholarship_application add column if not exists checked_at timestamptz;
create index if not exists scholarship_application_renewal_of on fin.scholarship_application (renewal_of) where renewal_of is not null;

create table if not exists fin.scholarship_portal (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  portal      text not null check (portal in ('NSP', 'State portal', 'Other')),
  scheme_name text not null check (char_length(btrim(scheme_name)) between 2 and 160),
  fy          text check (fy is null or fy ~ '^[0-9]{4}-[0-9]{2}$'),
  opens_on    date,
  apply_by    date not null,
  verify_by   date,
  categories  text[] not null default '{}' check (categories <@ array['general', 'sc', 'st', 'obc', 'ews', 'minority', 'disability']),
  min_attendance numeric(5,2) check (min_attendance is null or (min_attendance > 0 and min_attendance <= 100)),
  max_backlogs smallint check (max_backlogs is null or max_backlogs between 0 and 50),
  min_cgpa    numeric(4,2) check (min_cgpa is null or (min_cgpa > 0 and min_cgpa <= 10)),
  link        text check (link is null or (link ~ '^https://' and char_length(link) <= 300)),
  note        text check (note is null or char_length(note) <= 500),
  active      boolean not null default true,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (org_id, id),
  check (opens_on is null or apply_by >= opens_on),
  check (verify_by is null or verify_by >= apply_by)
);
create unique index if not exists scholarship_portal_name on fin.scholarship_portal (org_id, portal, lower(btrim(scheme_name)), coalesce(fy, ''));
create index if not exists scholarship_portal_open on fin.scholarship_portal (org_id, apply_by) where active;

alter table fin.scholarship_govt add column if not exists window_id bigint references fin.scholarship_portal(id) on delete set null;
alter table fin.scholarship_govt add column if not exists by_family boolean not null default false;
create index if not exists scholarship_govt_window on fin.scholarship_govt (window_id) where window_id is not null;

do $$
begin
  alter table fin.scholarship_portal enable row level security;
  drop policy if exists scholarship_portal_read on fin.scholarship_portal;
  create policy scholarship_portal_read on fin.scholarship_portal for select to authenticated using (org_id = any ((select fin._orgs('_fee_all'))::uuid[]));
  revoke all on fin.scholarship_portal from public, anon, authenticated;
  grant select on fin.scholarship_portal to authenticated;
  grant all on fin.scholarship_portal to service_role;
  perform fin.audit_attach('fin.scholarship_portal'::regclass);
  perform fin.attach_write_guard('fin.scholarship_portal'::regclass);
end $$;
grant usage, select on all sequences in schema fin to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- Where a student stands (internal): attendance so far, backlogs, CGPA. Read straight from CampusTwin, no caller check.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function fin._scholarship_standing(p_student bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_school bigint; v_he boolean; v_from date; v_to date; v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_tot int; v_att int; v_bl int; v_codes text[]; v_cgpa numeric;
begin
  select st.school_id into v_school from public.student st where st.id = p_student;
  if v_school is null then return null; end if;
  v_he := coalesce(public.is_higher_ed(v_school), false);
  if v_he then
    select sm.starts_on, least(sm.ends_on, v_today) into v_from, v_to from public.semester sm where sm.school_id = v_school and sm.is_current order by sm.starts_on desc limit 1;
  end if;
  if v_from is null then
    select y.start_date, least(y.end_date, v_today) into v_from, v_to from public.academic_year y where y.school_id = v_school and y.is_current limit 1;
  end if;
  if v_from is not null then
    select count(*) filter (where ar.status <> 'holiday'), count(*) filter (where ar.status in ('present', 'late')) into v_tot, v_att
      from acad.attendance_record ar where ar.student_id = p_student and ar.on_date between v_from and v_to;
  end if;
  if v_he then
    select count(*), array_agg(x.code order by x.code) into v_bl, v_codes from (
      select c.code from (select distinct on (cr.course_id) cr.course_id, cr.passed from exam.course_result cr
                           where cr.student_id = p_student and (cr.counts or cr.grade = 'W') order by cr.course_id, cr.attempt desc, cr.published_at desc nulls last) l
        join acad.course c on c.id = l.course_id
       where not l.passed and not exists (select 1 from exam.course_result z where z.student_id = p_student and z.course_id = l.course_id and z.counts and z.passed)) x;
    select r.cgpa into v_cgpa from exam.semester_result r where r.student_id = p_student and r.published_at is not null and r.cgpa is not null
     order by r.semester_no desc nulls last, r.published_at desc limit 1;
  end if;
  return jsonb_build_object('higher_ed', v_he,
    'attendance', case when coalesce(v_tot, 0) > 0 then round(100.0 * v_att / v_tot, 1) end, 'attendance_from', v_from, 'attendance_to', v_to,
    'backlogs', case when v_he then coalesce(v_bl, 0) end, 'backlog_codes', coalesce(to_jsonb(v_codes), '[]'::jsonb), 'cgpa', v_cgpa);
end $$;

create or replace function fin._scholarship_pct(p numeric) returns text
language sql immutable set search_path = '' as $$ select trim(to_char(p, 'FM990.0')) || '%' $$;

-- The renewal checklist: one item per rule, ok true / false, or null when not known (no CampusTwin record, no result yet).
create or replace function fin._scholarship_checklist(p_rules jsonb, p_standing jsonb, p_docs text[], p_docs_ok boolean) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare v jsonb := '[]'::jsonb; a numeric := (p_standing ->> 'attendance')::numeric; b int := (p_standing ->> 'backlogs')::int; g numeric := (p_standing ->> 'cgpa')::numeric;
  ra numeric := (p_rules ->> 'min_attendance')::numeric; rb int := (p_rules ->> 'max_backlogs')::int; rg numeric := (p_rules ->> 'min_cgpa')::numeric;
  he boolean := coalesce((p_standing ->> 'higher_ed')::boolean, true);
begin
  if ra is not null then
    v := v || jsonb_build_object('key', 'attendance', 'label', 'Attendance at least ' || fin._scholarship_pct(ra),
           'value', case when a is null then 'Not known' else fin._scholarship_pct(a) end, 'ok', case when a is null then null else a >= ra end);
  end if;
  if rb is not null and he then
    v := v || jsonb_build_object('key', 'backlogs', 'label', case when rb = 0 then 'No backlog' else 'At most ' || rb || ' backlog' || case when rb = 1 then '' else 's' end end,
           'value', case when b is null then 'Not known' when b = 0 then 'None' else b || ' (' || (select string_agg(x, ', ') from jsonb_array_elements_text(p_standing -> 'backlog_codes') x) || ')' end,
           'ok', case when b is null then null else b <= rb end);
  end if;
  if rg is not null and he then
    v := v || jsonb_build_object('key', 'cgpa', 'label', 'CGPA at least ' || to_char(rg, 'FM990.00'),
           'value', case when g is null then 'Not known' else to_char(g, 'FM990.00') end, 'ok', case when g is null then null else g >= rg end);
  end if;
  if cardinality(coalesce(p_docs, '{}')) > 0 then
    v := v || jsonb_build_object('key', 'docs', 'label', 'Documents checked: ' || array_to_string(p_docs, ', '), 'value', case when p_docs_ok then 'Checked' else 'Not yet' end, 'ok', p_docs_ok);
  end if;
  return v;
end $$;

-- the CampusTwin student behind an application (a campus student, or a Finance payer linked to one)
create or replace function fin._scholarship_app_student(a fin.scholarship_application) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(a.campus_student_id, (select p.campus_student_id from fin.payer p where p.id = a.payer_id));
$$;

-- work out and store one application's checklist
create or replace function fin._scholarship_check_one(p_app bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a fin.scholarship_application; s fin.scholarship_scheme; v_st bigint; v jsonb;
begin
  select * into a from fin.scholarship_application where id = p_app;
  select * into s from fin.scholarship_scheme where id = a.scheme_id;
  v_st := fin._scholarship_app_student(a);
  v := fin._scholarship_checklist(jsonb_build_object('min_attendance', s.min_attendance, 'max_backlogs', s.max_backlogs, 'min_cgpa', s.min_cgpa),
         case when v_st is null then '{}'::jsonb else coalesce(fin._scholarship_standing(v_st), '{}'::jsonb) end, s.docs_required, a.docs_verified);
  update fin.scholarship_application set checklist = v, checked_at = now() where id = a.id;
  return v;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Finance: rules, renewals, checks
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function fin.scholarship_scheme_rules(p_org uuid, p_id bigint, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_a numeric := nullif(p ->> 'min_attendance', '')::numeric; v_b int := nullif(p ->> 'max_backlogs', '')::int; v_g numeric := nullif(p ->> 'min_cgpa', '')::numeric;
  v_r text := coalesce(nullif(p ->> 'renewal', ''), 'none');
begin
  if not fin.has_role(p_org, 'finance_head') then raise exception 'Only the Finance Head can set renewal rules'; end if;
  if v_r not in ('none', 'year', 'semester') then raise exception 'Choose how often it is renewed'; end if;
  if v_a is not null and (v_a <= 0 or v_a > 100) then raise exception 'Attendance is a percent up to 100'; end if;
  if v_b is not null and (v_b < 0 or v_b > 50) then raise exception 'Backlogs is a whole number from 0'; end if;
  if v_g is not null and (v_g <= 0 or v_g > 10) then raise exception 'CGPA is between 0 and 10'; end if;
  update fin.scholarship_scheme set min_attendance = v_a, max_backlogs = v_b, min_cgpa = v_g, renewal = v_r where id = p_id and org_id = p_org;
  if not found then raise exception 'That scheme could not be found'; end if;
end $$;

-- Carry the approved awards of one scheme into the next period as renewal applications. p_to null: copy the scheme for year p_fy
-- (a draft, same rules; the Finance Head); else into the scheme chosen (not closed). Students who left are skipped, and those
-- who already have an application there.
create or replace function fin.scholarship_renew(p_org uuid, p_from bigint, p_fy text default null, p_to bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f fin.scholarship_scheme; t fin.scholarship_scheme; v_to bigint := p_to; v_fy text := nullif(btrim(coalesce(p_fy, '')), ''); a record; v_id bigint; v_add int := 0; v_skip int := 0;
begin
  if not fin._fee_setup(p_org) and not fin.has_role(p_org, 'finance_head') then raise exception 'You cannot start renewals'; end if;
  select * into f from fin.scholarship_scheme where id = p_from and org_id = p_org;
  if f.id is null then raise exception 'That scheme could not be found'; end if;
  if v_to is null then
    if not fin.has_role(p_org, 'finance_head') then raise exception 'Only the Finance Head can set up next year''s scheme'; end if;
    if v_fy is null or v_fy !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'Write the new year like 2027-28'; end if;
    if v_fy = coalesce(f.fy, '') then raise exception 'Choose a different year from the scheme''s own'; end if;
    insert into fin.scholarship_scheme (org_id, name, kind, sponsor_id, fy, amount_kind, amount, seats, fund_total, eligibility, docs_required,
                                         min_attendance, max_backlogs, min_cgpa, renewal, renewed_from)
    values (p_org, f.name, f.kind, f.sponsor_id, v_fy, f.amount_kind, f.amount, f.seats, f.fund_total, f.eligibility, f.docs_required,
            f.min_attendance, f.max_backlogs, f.min_cgpa, case when f.renewal = 'none' then 'year' else f.renewal end, f.id)
    returning id into v_to;
  end if;
  select * into t from fin.scholarship_scheme where id = v_to and org_id = p_org;
  if t.id is null then raise exception 'Choose the scheme to renew into'; end if;
  if t.id = f.id then raise exception 'Renew into another scheme (next year''s)'; end if;
  if t.status = 'closed' then raise exception 'That scheme is closed'; end if;
  for a in select x.* from fin.scholarship_application x where x.scheme_id = f.id and x.status = 'approved' order by x.applicant_name loop
    if (a.campus_student_id is not null and exists (select 1 from fin.scholarship_application y where y.scheme_id = t.id and y.campus_student_id = a.campus_student_id))
       or (a.payer_id is not null and exists (select 1 from fin.scholarship_application y where y.scheme_id = t.id and y.payer_id = a.payer_id))
       or (a.campus_student_id is not null and not exists (select 1 from public.student s where s.id = a.campus_student_id and s.status = 'active'))
       or (a.payer_id is not null and not exists (select 1 from fin.payer p where p.id = a.payer_id and p.status = 'active')) then
      v_skip := v_skip + 1; continue;
    end if;
    insert into fin.scholarship_application (org_id, scheme_id, payer_id, campus_school_id, campus_student_id, applicant_name, admission_no, class_key,
                                             by_family, statement, renewal_of)
    values (p_org, t.id, a.payer_id, a.campus_school_id, a.campus_student_id, a.applicant_name, a.admission_no, a.class_key, false,
            'Renewal of ' || f.name || coalesce(' ' || f.fy, '') || ' (awarded ' || fin._scholarship_money(a.awarded) || ')', a.id)
    returning id into v_id;
    perform fin._scholarship_check_one(v_id);
    v_add := v_add + 1;
  end loop;
  return jsonb_build_object('scheme_id', t.id, 'added', v_add, 'skipped', v_skip);
end $$;

-- work the checklist out again: one application, or every undecided application of a scheme
create or replace function fin.scholarship_check(p_org uuid, p_app bigint default null, p_scheme bigint default null) returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  if not (fin._fee_setup(p_org) or fin._fee_approve(p_org)) then raise exception 'You cannot check scholarship applications'; end if;
  for r in select a.id from fin.scholarship_application a where a.org_id = p_org
             and ((p_app is not null and a.id = p_app) or (p_app is null and a.scheme_id = p_scheme and a.status in ('submitted', 'shortlisted'))) loop
    perform fin._scholarship_check_one(r.id); n := n + 1;
  end loop;
  if n = 0 and p_app is not null then raise exception 'That application could not be found'; end if;
  return n;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Government portal windows (NSP, state)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function fin.scholarship_portal_save(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint := nullif(p ->> 'id', '')::bigint; v_name text := btrim(coalesce(p ->> 'scheme_name', '')); v_fy text := nullif(btrim(coalesce(p ->> 'fy', '')), '');
  v_open date := nullif(p ->> 'opens_on', '')::date; v_by date := nullif(p ->> 'apply_by', '')::date; v_ver date := nullif(p ->> 'verify_by', '')::date;
  v_cat text[] := coalesce((select array_agg(distinct x) from jsonb_array_elements_text(coalesce(p -> 'categories', '[]'::jsonb)) x), '{}');
  v_link text := nullif(btrim(coalesce(p ->> 'link', '')), '');
begin
  if not fin._fee_setup(p_org) and not fin.has_role(p_org, 'finance_head') then raise exception 'You cannot change government scholarship windows'; end if;
  if coalesce(p ->> 'portal', '') not in ('NSP', 'State portal', 'Other') then raise exception 'Choose the portal'; end if;
  if char_length(v_name) < 2 then raise exception 'Enter the scheme''s name as on the portal'; end if;
  if v_by is null then raise exception 'Enter the last date to apply'; end if;
  if v_open is not null and v_by < v_open then raise exception 'The last date is before the opening date'; end if;
  if v_ver is not null and v_ver < v_by then raise exception 'Verification is due on or after the last date to apply'; end if;
  if v_fy is not null and v_fy !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'Write the year like 2026-27'; end if;
  if not v_cat <@ array['general', 'sc', 'st', 'obc', 'ews', 'minority', 'disability'] then raise exception 'Unknown category'; end if;
  if v_link is not null and v_link !~ '^https://' then raise exception 'The portal link starts with https://'; end if;
  if v_id is null then
    insert into fin.scholarship_portal (org_id, portal, scheme_name, fy, opens_on, apply_by, verify_by, categories, min_attendance, max_backlogs, min_cgpa, link, note)
    values (p_org, p ->> 'portal', v_name, v_fy, v_open, v_by, v_ver, v_cat, nullif(p ->> 'min_attendance', '')::numeric, nullif(p ->> 'max_backlogs', '')::int,
            nullif(p ->> 'min_cgpa', '')::numeric, v_link, nullif(btrim(coalesce(p ->> 'note', '')), ''))
    returning id into v_id;
  else
    update fin.scholarship_portal set portal = p ->> 'portal', scheme_name = v_name, fy = v_fy, opens_on = v_open, apply_by = v_by, verify_by = v_ver, categories = v_cat,
           min_attendance = nullif(p ->> 'min_attendance', '')::numeric, max_backlogs = nullif(p ->> 'max_backlogs', '')::int, min_cgpa = nullif(p ->> 'min_cgpa', '')::numeric,
           link = v_link, note = nullif(btrim(coalesce(p ->> 'note', '')), ''), active = coalesce((p ->> 'active')::boolean, active)
     where id = v_id and org_id = p_org;
    if not found then raise exception 'That portal window could not be found'; end if;
  end if;
  return v_id;
exception
  when unique_violation then raise exception 'This scheme is already listed for that portal and year';
  when check_violation then raise exception 'Check the dates and the rules';
end $$;

-- the campus students of this organisation a portal window is for (active, enrolled this year, of the categories chosen)
create or replace function fin._scholarship_portal_students(p_window bigint) returns setof bigint
language sql stable security definer set search_path = '' as $$
  select st.id from fin.scholarship_portal w
    join public.student st on st.school_id in (select sc from core.account_schools(core.account_of_org(w.org_id)) sc where fin._scholarship_org_for_school(sc) = w.org_id)
    left join public.student_identity si on si.student_id = st.id
   where w.id = p_window and st.status = 'active'
     and exists (select 1 from public.student_enrollment e join public.academic_year y on y.id = e.academic_year_id and y.is_current where e.student_id = st.id and e.status = 'active')
     and (cardinality(w.categories) = 0
          or si.category = any(w.categories)
          or ('minority' = any(w.categories) and si.minority is not null and si.minority <> 'none')
          or ('disability' = any(w.categories) and coalesce(si.special_needs, false)));
$$;

-- a government record belongs to a portal window: linked to it, or the same portal, scheme name and year
create or replace function fin._scholarship_govt_in(g fin.scholarship_govt, w fin.scholarship_portal) returns boolean
language sql immutable set search_path = '' as $$
  select g.window_id = w.id or (g.window_id is null and g.org_id = w.org_id and g.portal = w.portal and coalesce(g.fy, '') = coalesce(w.fy, '')
                                 and lower(btrim(coalesce(g.scheme_name, ''))) = lower(btrim(w.scheme_name)));
$$;

-- the desk: each window with eligible, applied, still to verify and not applied; p_window adds the two lists for one window
create or replace function fin.scholarship_portal_desk(p_org uuid, p_window bigint default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date; v jsonb; w fin.scholarship_portal;
begin
  if not fin._fee_all(p_org) then raise exception 'You cannot read scholarships'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'portal', x.portal, 'scheme_name', x.scheme_name, 'fy', x.fy, 'opens_on', x.opens_on, 'apply_by', x.apply_by,
           'verify_by', x.verify_by, 'categories', x.categories, 'min_attendance', x.min_attendance, 'max_backlogs', x.max_backlogs, 'min_cgpa', x.min_cgpa,
           'link', x.link, 'note', x.note, 'active', x.active, 'days_left', x.apply_by - v_today,
           'eligible', (select count(*) from fin._scholarship_portal_students(x.id)),
           'applied', (select count(*) from fin.scholarship_govt g where fin._scholarship_govt_in(g, x)),
           'to_verify', (select count(*) from fin.scholarship_govt g where fin._scholarship_govt_in(g, x) and g.status = 'applied'),
           'not_applied', (select count(*) from fin._scholarship_portal_students(x.id) s
                            where not exists (select 1 from fin.scholarship_govt g where g.campus_student_id = s and fin._scholarship_govt_in(g, x))))
           order by x.active desc, x.apply_by desc), '[]'::jsonb)
    into v from fin.scholarship_portal x where x.org_id = p_org;
  if p_window is null then return jsonb_build_object('windows', v); end if;
  select * into w from fin.scholarship_portal where id = p_window and org_id = p_org;
  if w.id is null then raise exception 'That portal window could not be found'; end if;
  return jsonb_build_object('windows', v,
    'to_verify', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.applicant_name, 'admission_no', g.admission_no, 'portal_app_id', g.portal_app_id,
                    'by_family', g.by_family, 'since', g.created_at) order by g.created_at)
                    from fin.scholarship_govt g where fin._scholarship_govt_in(g, w) and g.status = 'applied'), '[]'::jsonb),
    'not_applied', coalesce((select jsonb_agg(jsonb_build_object('student_id', st.id, 'name', st.full_name, 'admission_no', st.admission_no, 'phone', st.phone) order by st.full_name)
                    from (select s from fin._scholarship_portal_students(w.id) s limit 2000) e join public.student st on st.id = e.s
                   where not exists (select 1 from fin.scholarship_govt g where g.campus_student_id = st.id and fin._scholarship_govt_in(g, w))), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Warnings (internal): for a set of CampusTwin students, every award or renewal at risk under its rules
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function fin._scholarship_warnings(p_students bigint[])
returns table (student_id bigint, scheme text, kind text, message text)
language plpgsql stable security definer set search_path = '' as $$
declare r record; s jsonb; v_cur bigint := null; v_a numeric; v_b int; v_g numeric; v_codes text;
begin
  for r in
    -- awards that renew (approved, not yet renewed) and renewals waiting for a decision
    select x.sid, x.scheme, x.min_attendance, x.max_backlogs, x.min_cgpa from (
      select fin._scholarship_app_student(a) sid, sc.name scheme, sc.min_attendance, sc.max_backlogs, sc.min_cgpa
        from fin.scholarship_application a join fin.scholarship_scheme sc on sc.id = a.scheme_id
       where (a.campus_student_id = any(p_students) or a.payer_id in (select p.id from fin.payer p where p.campus_student_id = any(p_students)))
         and num_nonnulls(sc.min_attendance, sc.max_backlogs, sc.min_cgpa) > 0
         and ((a.status = 'approved' and sc.renewal <> 'none' and sc.status <> 'closed'
               and not exists (select 1 from fin.scholarship_application n where n.renewal_of = a.id and n.status <> 'withdrawn'))
           or (a.status in ('submitted', 'shortlisted') and a.renewal_of is not null))
      union
      -- government scholarships the student holds, under the portal window's rules
      select g.campus_student_id, w.scheme_name, w.min_attendance, w.max_backlogs, w.min_cgpa
        from fin.scholarship_govt g join fin.scholarship_portal w on fin._scholarship_govt_in(g, w)
       where g.campus_student_id = any(p_students) and g.status in ('verified', 'sanctioned', 'credited')
         and num_nonnulls(w.min_attendance, w.max_backlogs, w.min_cgpa) > 0) x
    where x.sid is not null
    order by x.sid
  loop
    if v_cur is distinct from r.sid then s := fin._scholarship_standing(r.sid); v_cur := r.sid; end if;
    if s is null then continue; end if;
    v_a := (s ->> 'attendance')::numeric; v_b := (s ->> 'backlogs')::int; v_g := (s ->> 'cgpa')::numeric;
    if r.min_attendance is not null and v_a is not null and v_a < r.min_attendance then
      student_id := r.sid; scheme := r.scheme; kind := 'attendance';
      message := 'Attendance ' || fin._scholarship_pct(v_a) || ': your ' || r.scheme || ' renewal needs ' || fin._scholarship_pct(r.min_attendance);
      return next;
    end if;
    if r.max_backlogs is not null and v_b is not null and v_b > r.max_backlogs then
      select string_agg(x, ', ') into v_codes from (select x from jsonb_array_elements_text(s -> 'backlog_codes') x limit 3) y;
      student_id := r.sid; scheme := r.scheme; kind := 'backlog';
      message := 'Backlog in ' || coalesce(v_codes, v_b::text || ' courses') || ' puts your ' || r.scheme || ' renewal at risk';
      return next;
    end if;
    if r.min_cgpa is not null and v_g is not null and v_g < r.min_cgpa then
      student_id := r.sid; scheme := r.scheme; kind := 'cgpa';
      message := 'CGPA ' || to_char(v_g, 'FM990.00') || ': your ' || r.scheme || ' renewal needs ' || to_char(r.min_cgpa, 'FM990.00');
      return next;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- CampusTwin: students and parents
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.scholarship_warnings(p_student bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(app.owns_student(p_student), false) then raise exception 'That student could not be found'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('scheme', w.scheme, 'kind', w.kind, 'message', w.message) order by w.scheme, w.kind)
                     from fin._scholarship_warnings(array[p_student]) w), '[]'::jsonb);
end $$;

-- government portal windows open for this student, with what the student has reported
create or replace function public.scholarship_portals(p_student bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint; v_org uuid; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not coalesce(app.owns_student(p_student), false) then raise exception 'That student could not be found'; end if;
  select school_id into v_school from public.student where id = p_student;
  v_org := fin._scholarship_org_for_school(v_school);
  if v_org is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', w.id, 'portal', w.portal, 'scheme_name', w.scheme_name, 'fy', w.fy, 'opens_on', w.opens_on, 'apply_by', w.apply_by,
             'days_left', w.apply_by - v_today, 'link', w.link, 'note', w.note,
             'reported', (select jsonb_build_object('id', g.id, 'portal_app_id', g.portal_app_id, 'status', g.status) from fin.scholarship_govt g
                           where g.campus_student_id = p_student and fin._scholarship_govt_in(g, w) order by g.id desc limit 1)) order by w.apply_by)
      from fin.scholarship_portal w
     where w.org_id = v_org and w.active and (w.opens_on is null or v_today >= w.opens_on) and v_today <= coalesce(w.verify_by, w.apply_by)
       and p_student in (select fin._scholarship_portal_students(w.id))), '[]'::jsonb);
end $$;

-- the student (or a school parent) gives the portal application id; it lands in Finance as a government record to verify
create or replace function public.scholarship_portal_report(p_window bigint, p_student bigint, p_app_id text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare w fin.scholarship_portal; v_school bigint; g fin.scholarship_govt; st public.student; v_id text := upper(btrim(coalesce(p_app_id, ''))); v_today date := (now() at time zone 'Asia/Kolkata')::date; v_new bigint;
begin
  if not coalesce(app.owns_student(p_student), false) then raise exception 'You can report only for yourself or your child'; end if;
  if v_id !~ '^[A-Z0-9/_-]{4,60}$' then raise exception 'Enter the application id as the portal shows it'; end if;
  select * into st from public.student where id = p_student;
  select * into w from fin.scholarship_portal where id = p_window and org_id = fin._scholarship_org_for_school(st.school_id) and active;
  if w.id is null or p_student not in (select fin._scholarship_portal_students(w.id)) then raise exception 'This scholarship is not listed for you'; end if;
  if v_today > coalesce(w.verify_by, w.apply_by) then raise exception 'This window has closed: tell the scholarship office'; end if;
  select * into g from fin.scholarship_govt x where x.campus_student_id = p_student and fin._scholarship_govt_in(x, w) order by x.id desc limit 1 for update;
  if g.id is not null then
    if g.status <> 'applied' then raise exception 'The office has already verified this application'; end if;
    update fin.scholarship_govt set portal_app_id = v_id, window_id = w.id, updated_at = now(),
           trail = trail || jsonb_build_array(jsonb_build_object('status', 'applied', 'on', now(), 'by', 'student', 'note', 'Application id changed'))
     where id = g.id;
    return g.id;
  end if;
  insert into fin.scholarship_govt (org_id, campus_school_id, campus_student_id, applicant_name, admission_no, fy, portal, scheme_name, portal_app_id, status, window_id, by_family, trail)
  values (w.org_id, st.school_id, st.id, st.full_name, st.admission_no, w.fy, w.portal, w.scheme_name, v_id, 'applied', w.id, true,
          jsonb_build_array(jsonb_build_object('status', 'applied', 'on', now(), 'by', 'student', 'note', 'Given in CampusTwin')))
  returning id into v_new;
  return v_new;
exception when unique_violation then raise exception 'This application id is already recorded: check it, or tell the scholarship office';
end $$;

-- mentors, class teachers, HoDs (their departments) and the head: students at risk of losing a scholarship
create or replace function public.scholarship_at_risk() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := app.my_staff_id(); v_school bigint := public.current_school_id(); v_ids bigint[];
begin
  if v_me is null or v_school is null then raise exception 'Only staff can see this'; end if;
  select array_agg(distinct x) into v_ids from (
    select m.student_id x from acad.student_mentor m where m.staff_id = v_me and m.school_id = v_school
    union all
    select e.student_id from public.teacher_allotment ta join public.student_enrollment e on e.section_id = ta.section_id and e.academic_year_id = ta.academic_year_id and e.status = 'active'
     where ta.staff_id = v_me and ta.is_class_teacher and ta.academic_year_id = app.current_year_id()
    union all
    select s from app.my_dept_students() s
    union all
    select st.id from public.student st where coalesce(app.is_head(), false) and st.school_id = v_school and st.status = 'active') q;
  if v_ids is null then return '[]'::jsonb; end if;
  -- only students holding or renewing a scholarship with rules (the warnings then read their standing)
  select array_agg(x) into v_ids from unnest(v_ids) x
   where exists (select 1 from fin.scholarship_application a where a.campus_student_id = x and a.status in ('approved', 'submitted', 'shortlisted'))
      or exists (select 1 from fin.scholarship_govt g where g.campus_student_id = x and g.status in ('verified', 'sanctioned', 'credited'))
      or exists (select 1 from fin.payer p join fin.scholarship_application a on a.payer_id = p.id where p.campus_student_id = x and a.status in ('approved', 'submitted', 'shortlisted'));
  if v_ids is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('student_id', st.id, 'name', st.full_name, 'admission_no', st.admission_no,
             'class', (select c.name || '-' || sec.name from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
                        where e.student_id = st.id and e.status = 'active' and e.academic_year_id = app.current_year_id() limit 1),
             'warnings', w.items) order by st.full_name)
      from (select x.student_id, jsonb_agg(jsonb_build_object('scheme', x.scheme, 'kind', x.kind, 'message', x.message) order by x.scheme, x.kind) items
              from fin._scholarship_warnings(v_ids) x group by x.student_id) w
      join public.student st on st.id = w.student_id and st.school_id = v_school), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Scheduled: the weekly notice to students at risk, and the portal deadline nudges (daily; 14, 7, 3, 1 days before and the last day)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.scholarship_warn_weekly() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0; v_wk text := to_char((now() at time zone 'Asia/Kolkata')::date, 'IYYY-IW'); v_ids bigint[];
begin
  select array_agg(distinct x) into v_ids from (
    select fin._scholarship_app_student(a) x from fin.scholarship_application a join fin.scholarship_scheme sc on sc.id = a.scheme_id
     where num_nonnulls(sc.min_attendance, sc.max_backlogs, sc.min_cgpa) > 0 and (a.status = 'approved' or (a.status in ('submitted', 'shortlisted') and a.renewal_of is not null))
    union all
    select g.campus_student_id from fin.scholarship_govt g where g.campus_student_id is not null and g.status in ('verified', 'sanctioned', 'credited')) q where x is not null;
  if v_ids is null then return 0; end if;
  for r in select w.student_id, st.school_id, string_agg(w.message, '. ' order by w.scheme, w.kind) msg
             from fin._scholarship_warnings(v_ids) w join public.student st on st.id = w.student_id and st.status = 'active' group by w.student_id, st.school_id loop
    n := n + coalesce(public.notify_family(r.school_id, 'announcement', 'schw:' || r.student_id || ':' || v_wk, r.student_id, '{}'::jsonb,
           'Scholarship at risk', left(r.msg, 600) || '. Speak to your mentor or the scholarship office.', '/dashboard/scholarships'), 0);
  end loop;
  return n;
end $$;

create or replace function public.scholarship_portal_nudge() returns int
language plpgsql security definer set search_path = '' as $$
declare w record; r record; n int := 0; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_d int;
begin
  for w in select * from fin.scholarship_portal x where x.active and x.apply_by - v_today in (14, 7, 3, 1, 0) and (x.opens_on is null or v_today >= x.opens_on) loop
    v_d := w.apply_by - v_today;
    for r in select st.id, st.school_id from fin._scholarship_portal_students(w.id) s join public.student st on st.id = s
              where not exists (select 1 from fin.scholarship_govt g join fin.scholarship_portal pw on pw.id = w.id where g.campus_student_id = st.id and fin._scholarship_govt_in(g, pw)) loop
      n := n + coalesce(public.notify_family(r.school_id, 'announcement', 'schp:' || w.id || ':' || r.id || ':' || v_d, r.id, '{}'::jsonb,
             w.portal || ' scholarship closes ' || case when v_d = 0 then 'today' when v_d = 1 then 'tomorrow' else 'in ' || v_d || ' days' end,
             'Apply for ' || w.scheme_name || ' on the ' || w.portal || ' by ' || to_char(w.apply_by, 'DD Mon YYYY')
               || ', then give the application id in CampusTwin (Scholarships) so the office can verify it in time.', '/dashboard/scholarships'), 0);
    end loop;
  end loop;
  return n;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('scholarship-warn-weekly', 'scholarship-portal-nudge');
    perform cron.schedule('scholarship-warn-weekly', '30 3 * * 1', 'select public.scholarship_warn_weekly();');   -- Monday 09:00 IST
    perform cron.schedule('scholarship-portal-nudge', '45 3 * * *', 'select public.scholarship_portal_nudge();');  -- daily 09:15 IST
  end if;
exception when others then raise warning 'cron not set: %', sqlerrm;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
revoke all on function fin._scholarship_standing(bigint), fin._scholarship_pct(numeric), fin._scholarship_checklist(jsonb, jsonb, text[], boolean),
  fin._scholarship_app_student(fin.scholarship_application), fin._scholarship_check_one(bigint), fin._scholarship_portal_students(bigint),
  fin._scholarship_govt_in(fin.scholarship_govt, fin.scholarship_portal), fin._scholarship_warnings(bigint[]),
  public.scholarship_warn_weekly(), public.scholarship_portal_nudge() from public, anon, authenticated;
grant execute on function public.scholarship_warn_weekly(), public.scholarship_portal_nudge() to service_role;
revoke all on function fin.scholarship_scheme_rules(uuid, bigint, jsonb), fin.scholarship_renew(uuid, bigint, text, bigint), fin.scholarship_check(uuid, bigint, bigint),
  fin.scholarship_portal_save(uuid, jsonb), fin.scholarship_portal_desk(uuid, bigint),
  public.scholarship_warnings(bigint), public.scholarship_portals(bigint), public.scholarship_portal_report(bigint, bigint, text), public.scholarship_at_risk() from public, anon;
grant execute on function fin.scholarship_scheme_rules(uuid, bigint, jsonb), fin.scholarship_renew(uuid, bigint, text, bigint), fin.scholarship_check(uuid, bigint, bigint),
  fin.scholarship_portal_save(uuid, jsonb), fin.scholarship_portal_desk(uuid, bigint),
  public.scholarship_warnings(bigint), public.scholarship_portals(bigint), public.scholarship_portal_report(bigint, bigint, text), public.scholarship_at_risk() to authenticated, service_role;

commit;
notify pgrst, 'reload schema';
