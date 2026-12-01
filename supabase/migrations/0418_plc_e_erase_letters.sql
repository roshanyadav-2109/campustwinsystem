-- Eternity Placement, package E follow-up (0418): erasure also removes offer letters and internship completion letters from storage.
--   plc.file_purge (package B's delete-retry queue, swept by the app) now also takes offer/ and internship/ keys (same shape:
--   placement/<org>/<kind>/<row id>/<name>); plc._erase_student queues them and clears the keys (rows stay, without the files).
-- Asked for by package D. Needs 0402, 0408, 0412. Idempotent.
begin;

alter table plc.file_purge drop constraint if exists file_purge_storage_key_check;
alter table plc.file_purge add constraint file_purge_storage_key_check
  check (storage_key ~ '^placement/[0-9a-f-]{36}/(cred|photo|resume|offer|internship)/[0-9]+/[A-Za-z0-9._-]{1,120}$');

create or replace function plc._erase_student(p_org uuid, p_student bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare s plc.student; v_user uuid;
begin
  select * into s from plc.student where org_id = p_org and id = p_student for update;
  if s.id is null or s.erased_at is not null then return; end if;
  v_user := s.user_id;
  insert into plc.file_purge (org_id, storage_key) select p_org, k from (
      select c.r2_key k from plc.credential c where c.student_id = p_student
      union all select f.r2_key from plc.resume_file f where f.student_id = p_student
      union all select p.photo_key from plc.student_profile p where p.student_id = p_student and p.photo_key is not null
      union all select o.letter_key from plc.offer o where o.student_id = p_student and o.letter_key is not null
      union all select i.completion_letter_key from plc.internship i where i.student_id = p_student and i.completion_letter_key is not null) z
   where k ~ ('^placement/' || p_org::text || '/(cred|photo|resume|offer|internship)/[0-9]+/[A-Za-z0-9._-]{1,120}$')
  on conflict do nothing;
  -- letters carry the name: the files go, the offer and internship rows stay (as counts for NIRF/NAAC)
  update plc.offer set letter_key = null, letter_name = null where student_id = p_student and letter_key is not null;
  update plc.internship set completion_letter_key = null, feedback = null where student_id = p_student and (completion_letter_key is not null or feedback is not null);
  delete from plc.change_request where student_id = p_student;
  delete from plc.credential where student_id = p_student;
  delete from plc.resume_file where student_id = p_student;
  delete from plc.resume where student_id = p_student;
  delete from plc.student_profile where student_id = p_student;
  delete from plc.academic_term where student_id = p_student;
  delete from plc.claim_code where student_id = p_student;
  if v_user is not null then delete from plc.notification where org_id = p_org and user_id = v_user; end if;
  update plc.student set full_name = 'Erased student', roll_number = 'erased-' || id, email = null, phone = null, dob = null,
         tenth_pct = null, twelfth_pct = null, diploma_pct = null, ug_pct = null, cgpa = null, source_ref = null, user_id = null, erased_at = now()
   where id = p_student;
end $$;
revoke all on function plc._erase_student(uuid, bigint) from public, anon, authenticated;
grant execute on function plc._erase_student(uuid, bigint) to service_role;

commit;
