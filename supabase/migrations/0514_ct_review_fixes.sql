-- 0514 (CT-E review fixes, before sign-off):
--   1. Past course results import is insert-only (a different result already on file is a row error, to be changed through
--      revaluation / correction), only for semesters that have ended, and only for whoever may publish results
--      (app.can_publish_results, as public.import_university_results): no longer the ERP coordinator / support.
--   2-3. The 0513 unbind trigger never raises (it runs inside core.neutralise_login for every product) and covers every code
--      link of the login (not only password-path ones): it removes the login's memberships and the code-made guardian's child
--      links, and drops the profile row only when nothing refers to it.
--   4. Parent code throttle: 30 wrong tries an hour per address; no global cap (a global cap let anyone block every parent).
--   5. Codes made by a public demo login can be printed but never redeemed.
-- Idempotent.

create or replace function public._ct_import_results(p_rows jsonb, p_commit boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_out jsonb;
begin
  if v_school is null or not coalesce(app.can_publish_results(), false) then
    raise exception 'Past results are imported by the Controller of Examinations (or the registrar or office where there is none)' using errcode = '42501'; end if;
  if not public.is_higher_ed(v_school) then raise exception 'Past course results are for colleges and universities'; end if;
  with r as (
    select x.line, btrim(coalesce(x.admission_no, '')) adm, upper(btrim(coalesce(x.course_code, ''))) cc, btrim(coalesce(x.academic_year, '')) yr,
           lower(btrim(coalesce(x.term, ''))) term, upper(btrim(coalesce(x.grade, ''))) grade, public.ct_parse_num(x.grade_point) pt,
           x.grade_point pt_raw, public.ct_parse_num(x.credits) cr, x.credits cr_raw, public.ct_parse_bool(x.passed) passed, x.passed passed_raw,
           public.ct_parse_num(x.attempt) att, x.attempt att_raw, public.ct_parse_num(x.cia) cia, public.ct_parse_num(x.ese) ese
      from jsonb_to_recordset(p_rows) x(line int, admission_no text, course_code text, academic_year text, term text, grade text, grade_point text,
                                        credits text, passed text, attempt text, cia text, ese text)),
  j as (
    select r.*, s.id sid, c.id cid, c.credits ccr, m.id semid,
           row_number() over (partition by r.adm, r.cc, r.yr, r.term, coalesce(r.att, 1) order by r.line) dup
      from r
      left join public.student s on s.school_id = v_school and (upper(s.admission_no) = upper(r.adm) or upper(s.university_reg_no) = upper(r.adm))
      left join public.course c on c.school_id = v_school and upper(c.code) = r.cc
      left join public.academic_year y on y.school_id = v_school and lower(y.name) = lower(r.yr)
      left join public.semester m on m.school_id = v_school and m.academic_year_id = y.id and m.kind = r.term),
  e as (
    select j.*, array_remove(array[
      case when j.adm = '' then 'Admission no is missing' when j.sid is null then 'No student with admission no ' || j.adm end,
      case when j.cc = '' then 'Course code is missing' when j.cid is null then 'No course with code ' || j.cc end,
      case when j.yr = '' or j.term = '' then 'Academic year and term (odd, even or summer) are needed'
           when j.semid is null then 'No ' || j.term || ' semester in ' || j.yr end,
      case when j.grade = '' then 'Grade is missing' when char_length(j.grade) > 4 then 'Grade should be like A+, B or F' end,
      case when j.pt is null or j.pt < 0 or j.pt > 10 then 'Grade point should be a number from 0 to 10' end,
      case when btrim(coalesce(j.cr_raw, '')) <> '' and (j.cr is null or j.cr < 0 or j.cr > 30) then 'Credits should be a number from 0 to 30' end,
      case when btrim(coalesce(j.passed_raw, '')) <> '' and j.passed is null then 'Passed should be Yes or No' end,
      case when btrim(coalesce(j.att_raw, '')) <> '' and (j.att is null or j.att not between 1 and 9 or j.att <> trunc(j.att)) then 'Attempt should be 1 to 9' end,
      case when j.dup > 1 then 'This result appears twice in the file' end,
      case when j.semid is not null and (select m.ends_on from public.semester m where m.id = j.semid) >= (now() at time zone 'Asia/Kolkata')::date
           then 'This semester has not ended; publish its results through the exam cell' end], null) errs
      from j),
  f0 as (
    select e.*, cr0.id existing, cr0.grade old_grade, cr0.point old_point
      from e left join public.course_result cr0 on cr0.semester_id = e.semid and cr0.student_id = e.sid and cr0.course_id = e.cid and cr0.attempt = coalesce(e.att, 1)::smallint),
  -- past results are only ever added: a different result already on file is changed through revaluation or correction
  f as (
    select f0.line, f0.sid, f0.cid, f0.semid, f0.att, f0.cr, f0.ccr, f0.cia, f0.ese, f0.grade, f0.pt, f0.passed, f0.existing, f0.old_grade, f0.old_point,
           f0.errs || case when f0.existing is not null and (f0.old_grade, f0.old_point) is distinct from (f0.grade, f0.pt)
                           then array['A different result is already on file (' || f0.old_grade || '); change it through revaluation or correction'] else '{}'::text[] end errs
      from f0),
  w as (
    insert into public.course_result (school_id, semester_id, student_id, course_id, attempt, credits, cia, ese, grade, point, passed, kind, counts)
    select v_school, f.semid, f.sid, f.cid, coalesce(f.att, 1)::smallint, coalesce(f.cr, f.ccr), f.cia, f.ese, f.grade, f.pt,
           coalesce(f.passed, f.pt > 0), case when coalesce(f.att, 1) > 1 then 'supplementary' else 'regular' end, true
      from f where p_commit and cardinality(f.errs) = 0
      and f.existing is null
    on conflict (semester_id, student_id, course_id, attempt) do nothing
    returning 1)
  select jsonb_agg(jsonb_build_object('line', f.line, 'errors', to_jsonb(f.errs),
           'action', case when cardinality(f.errs) > 0 then 'error' when f.existing is null then 'new'
                          when (f.old_grade, f.old_point) is not distinct from (f.grade, f.pt) then 'same' else 'update' end) order by f.line)
         || jsonb_build_array(jsonb_build_object('written', (select count(*) from w)))
    into v_out from f;
  return coalesce(v_out, '[]'::jsonb);
end $$;

create or replace function public._pc_blocked(p_ip_hash text) returns boolean language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.parent_code_try t where t.ip_hash = p_ip_hash and not t.ok and t.at > now() - interval '1 hour') >= 30
$$;

create or replace function public.parent_code_redeem(p_code text, p_ip text, p_user uuid, p_how text, p_name text default null,
                                                     p_relation text default null, p_phone text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ip text := encode(extensions.digest(convert_to('ctpcip:' || coalesce(p_ip, ''), 'UTF8'), 'sha256'), 'hex');
  c public.parent_code; u auth.users; v_unproven boolean; v_g bigint; v_slug text; v_name text; v_email text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_how not in ('provider', 'password', 'signed_in') then raise exception 'how'; end if;
  if public._pc_blocked(v_ip) then return jsonb_build_object('ok', false, 'reason', 'throttled'); end if;
  delete from public.parent_code_try where at < now() - interval '2 days';
  select * into c from public.parent_code where length(public._pc_norm(p_code)) = 12 and code_hash = public._pc_hash(p_code) for update;
  if c.id is null then
    insert into public.parent_code_try (ip_hash, ok) values (v_ip, false);
    return jsonb_build_object('ok', false, 'reason', 'unknown');
  end if;
  if c.used_at is not null then return jsonb_build_object('ok', false, 'reason', 'used'); end if;
  if c.revoked_at is not null then return jsonb_build_object('ok', false, 'reason', 'revoked'); end if;
  -- codes made by a public demo login print, but never make real logins or records
  if exists (select 1 from auth.users d where d.id = c.created_by and (d.email ilike '%kv.demo' or coalesce(d.raw_app_meta_data ->> 'demo', '') = 'true')) then
    return jsonb_build_object('ok', false, 'reason', 'demo'); end if;
  if c.expires_at <= now() or public.sc_status_off(c.school_id) or not exists (select 1 from public.student s where s.id = c.student_id and s.status = 'active') then
    return jsonb_build_object('ok', false, 'reason', 'expired'); end if;

  select * into u from auth.users where id = p_user;
  if u.id is null then return jsonb_build_object('ok', false, 'reason', 'no_login'); end if;
  if u.email ilike '%kv.demo' or coalesce(u.raw_app_meta_data ->> 'demo', '') = 'true' then return jsonb_build_object('ok', false, 'reason', 'demo'); end if;
  v_unproven := core.login_unproven(u.raw_app_meta_data);
  -- a provider sign-in proves the email; a password made here must carry pw_signup (so it is unproven, never linked by email)
  if p_how = 'provider' and v_unproven then return jsonb_build_object('ok', false, 'reason', 'unproven'); end if;
  if p_how = 'password' and not v_unproven then return jsonb_build_object('ok', false, 'reason', 'not_new'); end if;
  if p_how = 'password' and (exists (select 1 from public.person_membership m where m.user_id = u.id) or exists (select 1 from public.profile p where p.id = u.id)) then
    return jsonb_build_object('ok', false, 'reason', 'not_new'); end if;
  v_email := case when v_unproven then null else lower(u.email) end;
  v_name := left(coalesce(nullif(btrim(p_name), ''), nullif(u.raw_user_meta_data ->> 'full_name', ''), 'Parent'), 100);

  -- the login's guardian record here, else (proven email only) a guardian record here with that email, else a new one
  select m.guardian_id into v_g from public.person_membership m where m.user_id = u.id and m.school_id = c.school_id and m.role = 'guardian';
  if v_g is null and v_email is not null then
    select g.id into v_g from public.guardian g where g.school_id = c.school_id and lower(g.email) = v_email
       and not exists (select 1 from public.person_membership m where m.guardian_id = g.id and m.user_id <> u.id)
     order by g.id limit 1;
  end if;
  if v_g is null then
    insert into public.guardian (school_id, full_name, relation, phone, email)
    values (c.school_id, v_name, left(nullif(btrim(p_relation), ''), 40), left(nullif(btrim(p_phone), ''), 20), v_email) returning id into v_g;
  end if;
  insert into public.guardian_student (guardian_id, student_id, is_primary, school_id)
  values (v_g, c.student_id, not exists (select 1 from public.guardian_student x where x.student_id = c.student_id), c.school_id)
  on conflict (guardian_id, student_id) do nothing;
  insert into public.person_membership (user_id, school_id, role, guardian_id) values (u.id, c.school_id, 'guardian', v_g)
  on conflict (user_id, school_id, role) do nothing;
  if not exists (select 1 from public.profile p where p.id = u.id) then
    insert into public.profile (id, role, full_name, school_id, guardian_id) values (u.id, 'guardian', v_name, c.school_id, v_g)
    on conflict do nothing;
  end if;
  update public.parent_code set used_at = now(), used_by = u.id, used_how = p_how, guardian_id = v_g where id = c.id;
  insert into public.parent_code_try (ip_hash, ok) values (v_ip, true);
  select slug into v_slug from public.school where id = c.school_id;
  return jsonb_build_object('ok', true, 'school_id', c.school_id, 'slug', v_slug, 'guardian_id', v_g);
end $$;

create or replace function public._ct_parent_unbind() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  begin
    if core.login_unproven(old.raw_app_meta_data) and not core.login_unproven(new.raw_app_meta_data) then
      for r in select p.id, p.guardian_id, p.student_id from public.parent_code p where p.used_by = new.id loop
        delete from public.person_membership m where m.user_id = new.id and m.guardian_id = r.guardian_id;
        delete from public.guardian_student gs where gs.guardian_id = r.guardian_id and gs.student_id = r.student_id;
        update public.parent_code set revoked_at = coalesce(revoked_at, now()),
               label = left(coalesce(label, '') || ' (unlinked: the login''s email was proven by a Google or Microsoft sign-in)', 200)
         where id = r.id;
        begin
          delete from public.profile pr where pr.id = new.id and pr.guardian_id = r.guardian_id;
        exception when others then null;  -- referred to elsewhere (leave, feedback...): the membership and child links are gone already
        end;
      end loop;
    end if;
  exception when others then raise warning 'parent code unbind failed for %: %', new.id, sqlerrm;
  end;
  return new;
end $$;
revoke all on function public._ct_parent_unbind() from public, anon, authenticated;
