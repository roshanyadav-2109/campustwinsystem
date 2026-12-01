-- 0574 People links, part 5 (LINK-B): graduates CampusTwin -> Eternity Alumni (link campustwin_alumni_graduates).
--
-- A student marked graduated in CampusTwin (status 'alumni': convocation "mark graduated", promotion of leavers) flows
-- into Alumni with name, roll number, programme, batch (graduation year), campus; email and phone ONLY when the
-- student allowed it (acad.student_alumni_share, set by the student on their portfolio page; default: not shared).
-- Alumni side: alum.link_take_graduates wraps Alumni's own import (alum._import_core, matched on source_product
-- 'campustwin' + source_ref = CampusTwin student id, never by email), never overwriting what the alumnus edited.
-- Settings "verify": "office" (default) - new records arrive as PENDING for the alumni office to verify;
--                   "auto" - they arrive verified as an institution record (as Alumni's own graduate import does).
-- Also extends the student status trigger of 0573.

begin;

select core.link_register('campustwin_alumni_graduates', 'campustwin', 'alumni', 'Graduates to Alumni',
  'Students marked graduated in CampusTwin are added to Alumni with programme, batch and campus. Email and phone go only when the student allowed it. New records wait for the alumni office to verify them, unless you choose to accept them as institution records.',
  '{"verify": "office"}'::jsonb, 30::smallint);

create table if not exists acad.student_alumni_share (
  student_id  bigint primary key references public.student(id) on delete cascade,
  school_id   bigint not null references public.school(id) on delete cascade,
  share_email boolean not null default false,
  share_phone boolean not null default false,
  updated_at  timestamptz not null default now()
);
create index if not exists student_alumni_share_school on acad.student_alumni_share (school_id);
alter table acad.student_alumni_share enable row level security;
revoke all on acad.student_alumni_share from public, anon, authenticated;
grant select on acad.student_alumni_share to service_role;

-- ------------------------------------------------------------ CampusTwin read functions
create or replace function public.link_graduate_rows(p_school bigint, p_ids bigint[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'source_ref', s.id::text, 'full_name', left(s.full_name, 150),
           'roll_number', left(coalesce(nullif(btrim(s.university_reg_no), ''), s.admission_no), 40),
           'programme', left(coalesce(pr.name, pr.cls), 120), 'campus', left(sc.name, 80),
           'batch_year', extract(year from coalesce(s.left_on, current_date))::int::text,
           'email', case when sh.share_email then s.email end, 'phone', case when sh.share_phone then left(s.phone, 20) end)), '[]'::jsonb)
  from public.student s
  join public.school sc on sc.id = s.school_id
  left join acad.student_alumni_share sh on sh.student_id = s.id
  left join lateral (select p.name, c.name cls from public.student_enrollment en
                       join public.academic_year y on y.id = en.academic_year_id
                       join public.section sec on sec.id = en.section_id join public.class c on c.id = sec.class_id
                       left join public.programme p on p.id = c.programme_id
                      where en.student_id = s.id order by y.start_date desc limit 1) pr on true
  where s.school_id = p_school and s.id = any (p_ids) and s.status = 'alumni'
$$;

-- Graduates of the account (backfill), newest first, at most 5000 per campus per call.
create or replace function core.link_graduates_send(p_account uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_school bigint; v_ids bigint[]; n int := 0;
begin
  if not core.link_on(p_account, 'campustwin_alumni_graduates') then return 0; end if;
  for v_school in select core.account_schools(p_account) loop
    select array_agg(id) into v_ids from (select x.id from public.link_graduate_ids(v_school) x limit 5000) z;
    n := n + coalesce(core.link_students_emit(v_school, v_ids, 'students.graduated', 'sync'), 0);
  end loop;
  return n;
end $$;

create or replace function public.link_graduate_ids(p_school bigint) returns table (id bigint)
language sql stable security definer set search_path = '' as $$
  select s.id from public.student s where s.school_id = p_school and s.status = 'alumni' order by s.left_on desc nulls last, s.id
$$;

-- Student status trigger (0573) now also sends graduates.
create or replace function public.link_people_student_status_emit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select n.school_id, array_agg(n.id) ids, array_agg(n.id) filter (where n.status = 'alumni') grads
             from new_rows n join old_rows o on o.id = n.id
            where n.status is distinct from o.status group by n.school_id loop
    if core.link_on_school(r.school_id, 'campustwin_placement_students') then
      perform core.link_students_emit(r.school_id, r.ids, 'students.changed', 'status');
    end if;
    if r.grads is not null and core.link_on_school(r.school_id, 'campustwin_alumni_graduates') then
      perform core.link_students_emit(r.school_id, r.grads, 'students.graduated', 'status');
    end if;
  end loop;
  return null;
exception when others then
  raise warning 'link events for student status not stored: %', sqlerrm;
  return null;
end $$;

-- ------------------------------------------------------------ the student's own choice
create or replace function public.my_alumni_share() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when m.student_id is null then jsonb_build_object('student', false)
         else jsonb_build_object('student', true, 'on', core.link_on_school(m.school_id, 'campustwin_alumni_graduates'),
                'share_email', coalesce(sh.share_email, false), 'share_phone', coalesce(sh.share_phone, false)) end
  from (select (select x.student_id from public.current_membership() x where x.role = 'student') student_id, public.current_school_id() school_id) m
  left join acad.student_alumni_share sh on sh.student_id = m.student_id
$$;

create or replace function public.set_my_alumni_share(p_email boolean, p_phone boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare v_student bigint; v_school bigint; v_status text;
begin
  select x.student_id, x.school_id into v_student, v_school from public.current_membership() x where x.role = 'student';
  if v_student is null then return 'Only the student can choose this.'; end if;
  insert into acad.student_alumni_share (student_id, school_id, share_email, share_phone)
  values (v_student, v_school, coalesce(p_email, false), coalesce(p_phone, false))
  on conflict (student_id) do update set share_email = excluded.share_email, share_phone = excluded.share_phone, updated_at = now();
  select status into v_status from public.student where id = v_student;
  if v_status = 'alumni' and core.link_on_school(v_school, 'campustwin_alumni_graduates') then
    perform core.link_students_emit(v_school, array[v_student], 'students.graduated', 'consent');
  end if;
  return null;
end $$;

-- ------------------------------------------------------------ Alumni side
create or replace function alum.link_take_graduates(p_org uuid, p_rows jsonb, p_pending boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_res jsonb; v_keep bigint[]; n_pending int := 0;
begin
  -- records that are still waiting stay waiting (the import would otherwise mark them verified)
  select array_agg(m.id) into v_keep from alum.member m
   where m.org_id = p_org and m.source_product = 'campustwin' and m.status = 'pending'
     and m.source_ref in (select x ->> 'source_ref' from jsonb_array_elements(p_rows) x);
  v_res := alum._import_core(p_org, 'campustwin', p_rows, false, true);
  if p_pending then
    perform set_config('alum.trusted', 'on', true);
    update alum.member m set status = 'pending', verified_via = null, verified_at = null, verified_by = null
     where m.org_id = p_org and m.status = 'verified' and m.verified_via = 'institution_record' and m.source_product = 'campustwin'
       and (m.id = any (coalesce(v_keep, '{}')) or (m.created_at >= now() and m.id in (select (j #>> '{}')::bigint from jsonb_array_elements(coalesce(v_res -> 'ids', '[]'::jsonb)) j)));
    get diagnostics n_pending = row_count;
    perform set_config('alum.trusted', 'off', true);
  end if;
  return jsonb_build_object('inserted', coalesce((v_res ->> 'inserted')::int, 0), 'updated', coalesce((v_res ->> 'updated')::int, 0),
                            'pending', n_pending, 'errors', coalesce(v_res -> 'errors', '[]'::jsonb));
end $$;

create or replace function alum.link_ct_graduates(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_set jsonb := core.link_settings(p_event.account_id, 'campustwin_alumni_graduates'); v_org uuid; v_ids bigint[]; v_rows jsonb;
begin
  if p_event.school_id is null or p_event.school_id not in (select core.account_schools(p_event.account_id)) then
    return jsonb_build_object('skipped', 'campus not in this account');
  end if;
  select o into v_org from core.account_orgs(p_event.account_id, 'alumni') o
   order by (o::text = coalesce(v_set ->> 'alumni_org', '')) desc, o limit 1;
  if v_org is null then return jsonb_build_object('skipped', 'no Alumni org'); end if;
  select array_agg(x::bigint) into v_ids from jsonb_array_elements_text(p_event.payload -> 'student_ids') x;
  v_rows := public.link_graduate_rows(p_event.school_id, v_ids);
  if jsonb_array_length(v_rows) = 0 then return jsonb_build_object('skipped', 'no graduates'); end if;
  return alum.link_take_graduates(v_org, v_rows, coalesce(v_set ->> 'verify', 'office') <> 'auto');
end $$;

revoke all on function public.link_graduate_rows(bigint, bigint[]), core.link_graduates_send(uuid), public.link_graduate_ids(bigint),
  public.link_people_student_status_emit(), alum.link_take_graduates(uuid, jsonb, boolean), alum.link_ct_graduates(core.link_event)
  from public, anon, authenticated, service_role;
revoke all on function public.my_alumni_share(), public.set_my_alumni_share(boolean, boolean) from public, anon;
grant execute on function public.my_alumni_share(), public.set_my_alumni_share(boolean, boolean) to authenticated;

select core.link_register_handler('students.graduated', 'campustwin_alumni_graduates', 'alumni', 'alum.link_ct_graduates');

commit;
notify pgrst, 'reload schema';
