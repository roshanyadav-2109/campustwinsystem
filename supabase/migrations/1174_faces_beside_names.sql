-- The photo and default picture beside a name, in Eternity HR and Finance (owner, 30 Dec 2026: "proper DP beside name always").
-- Only for people the asker may already open; nothing but the picture and which default drawing to use comes back.
-- Some lists only carry the staff number, so a person may be asked for by id or by number.
create or replace function hr.faces(p_org uuid, p_ids bigint[], p_codes text[] default '{}')
returns table (id bigint, code text, own boolean, photo text, gender text)
language sql stable security definer set search_path to '' as $function$
  select e.id, e.code, e.photo_key is not null,
         case when e.photo_key is null then (select s.photo_path from core.link_staff l join public.staff s on s.id = l.staff_id and s.school_id = l.school_id
           where l.hr_org = p_org and l.employee_id = e.id and s.photo_path is not null order by l.exited nulls first, l.id desc limit 1) end,
         e.gender
    from hr.employee e
   where e.org_id = p_org and (e.id = any (p_ids[1:500]) or e.code = any (p_codes[1:500])) and app.not_device() and hr.can_see_employee(p_org, e.id)
     and ((p_org <> all (hr._campus_limited())) or hr._emp_campus_ok(e.org_id, e.id, e.location_id, e.user_id, e.manager_id, hr._campus_keys()))
$function$;
revoke all on function hr.faces(uuid, bigint[], text[]) from public, anon;
grant execute on function hr.faces(uuid, bigint[], text[]) to authenticated;

create or replace function fin.payer_faces(p_org uuid, p_ids bigint[], p_codes text[] default '{}')
returns table (id bigint, code text, photo text, gender text)
language sql stable security definer set search_path to '' as $function$
  select p.id, p.admission_no, s.photo_path, s.gender
    from fin.payer p join public.student s on s.id = p.campus_student_id and s.school_id = p.campus_school_id
   where p.org_id = p_org
     -- two campuses may use the same admission number: then no photo, never the wrong one
     and (p.id = any (p_ids[1:500]) or (p.admission_no = any (p_codes[1:500])
          and not exists (select 1 from fin.payer o where o.org_id = p_org and o.admission_no = p.admission_no and o.id <> p.id))) and app.not_device() and p_org = any (fin._orgs('_fee_read'))
     and ((p_org <> all (fin._campus_limited())) or (p.org_id::text || ':' || p.campus_school_id) = any (fin._campus_keys()))
$function$;
revoke all on function fin.payer_faces(uuid, bigint[], text[]) from public, anon;
grant execute on function fin.payer_faces(uuid, bigint[], text[]) to authenticated;
notify pgrst, 'reload schema';
