-- 0841: marks files (0836-0838) follow every row rule the student's own read meets, not only "published".
--
-- A student (or parent) reading exam.v_student_subject_trend sees a mark only if: the assessment is published; it belongs to
-- the student's school, as do its type, subject, section, class and year (each table's tenant rule); and the student has an
-- enrolment row in the assessment's section (assessment_read: my_owned_sections). 0836 built the file with "published" only,
-- so a deleted enrolment, or a student moved to another school, would have left marks in the file that the view no longer
-- shows. Now the file is built from the tables with all of these, and a change of a student's enrolments or school makes the
-- file due. (A parent with two children may see a sibling's section too; the file keeps to the child's own: never more.)
-- The nightly re-check (02:30 IST) still rebuilds anything else within a day; unchanged blocks are not written again.
-- Undo: data/migrations/revert/0841_revert.sql on the server (0836's body; the two triggers dropped).

create or replace function app.result_file_body(p_student bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('v', 1, 'student_id', st.id, 'school_id', st.school_id, 'trend',
    (select coalesce(jsonb_agg(to_jsonb(t) order by t.assessed_on, t.assessment_id, t.subject_id), '[]'::jsonb) from (
       select d.subject_id, d.subject_name, d.subject_code, d.assessment_id, d.assessment_name, d.assessed_on, d.percent,
              round(d.percent - lag(d.percent) over w, 2) as delta, lag(d.percent) over w as prev_percent,
              public.grade_band(d.percent) as band, d.year_name, d.academic_year_id, d.is_current, d.term
       from (
         select a.subject_id, subj.name as subject_name, subj.code as subject_code, a.id as assessment_id, a.name as assessment_name,
                a.assessed_on, a.term, round(m.marks_obtained / nullif(a.max_marks, 0::numeric) * 100::numeric, 2) as percent,
                a.academic_year_id, ay.name as year_name, ay.is_current, m.student_id
         from exam.mark m
         join exam.assessment a on a.id = m.assessment_id and a.school_id = st.school_id and a.is_published
         join exam.assessment_type at on at.id = a.assessment_type_id and at.school_id = st.school_id and at.is_numeric
         join public.subject subj on subj.id = a.subject_id and subj.school_id = st.school_id
         join public.section sec on sec.id = a.section_id and sec.school_id = st.school_id
         join public.class cl on cl.id = sec.class_id and cl.school_id = st.school_id
         join public.academic_year ay on ay.id = a.academic_year_id and ay.school_id = st.school_id
         where m.student_id = st.id and m.school_id = st.school_id and m.marks_obtained is not null
           and exists (select 1 from public.student_enrollment e where e.student_id = st.id and e.section_id = a.section_id)
       ) d
       window w as (partition by d.student_id, d.subject_id order by d.assessed_on, d.assessment_id)) t))
  from public.student st where st.id = p_student;
$$;
revoke all on function app.result_file_body(bigint) from public, anon, authenticated;

-- A student's enrolments: added, moved, removed.
create or replace function app.rf_enrol_ins() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.result_files_mark(array(select distinct n.student_id from new_rows n));
  return null;
end $$;
create or replace function app.rf_enrol_upd() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.result_files_mark(array(
    select x.s from old_rows o join new_rows n on n.id = o.id cross join lateral (values (o.student_id), (n.student_id)) x(s)
    where (o.student_id, o.section_id) is distinct from (n.student_id, n.section_id)));
  return null;
end $$;
create or replace function app.rf_enrol_del() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.result_files_mark(array(select distinct o.student_id from old_rows o));
  return null;
end $$;
-- A student moved to another school.
create or replace function app.rf_student_upd() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.result_files_mark(array(select n.id from old_rows o join new_rows n on n.id = o.id where o.school_id is distinct from n.school_id));
  return null;
end $$;
revoke all on function app.rf_enrol_ins(), app.rf_enrol_upd(), app.rf_enrol_del(), app.rf_student_upd() from public, anon, authenticated;

drop trigger if exists result_file_insert on public.student_enrollment;
create trigger result_file_insert after insert on public.student_enrollment referencing new table as new_rows for each statement execute function app.rf_enrol_ins();
drop trigger if exists result_file_update on public.student_enrollment;
create trigger result_file_update after update on public.student_enrollment referencing old table as old_rows new table as new_rows for each statement execute function app.rf_enrol_upd();
drop trigger if exists result_file_delete on public.student_enrollment;
create trigger result_file_delete after delete on public.student_enrollment referencing old table as old_rows for each statement execute function app.rf_enrol_del();
drop trigger if exists result_file_update on public.student;
create trigger result_file_update after update on public.student referencing old table as old_rows new table as new_rows for each statement execute function app.rf_student_upd();

-- every file built again under the full rules (unchanged blocks are not written)
select app.result_files_all();
