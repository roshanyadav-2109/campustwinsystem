-- 0651 (conditions check, Operations): library and transport rules.
-- 1. Unpaid library fines above the branch limit (library_rule.max_unpaid_fine, default Rs 100) stop new loans.
-- 2. Late fines skip institution holidays (holiday events for the whole institution).
-- 3. A book the borrower lost: ops_lib_lost closes the loan, marks the copy lost and charges the late fine plus the
--    replacement cost (it then shows in no-dues like any unpaid fine). Audited.
-- 4. A bus pass of a student who is no longer active shows "inactive".
-- 5. A run cannot start when the day's driver has only an expired driving licence on file.

alter table ops.library_rule add column if not exists max_unpaid_fine numeric(10,2) not null default 100 check (max_unpaid_fine >= 0);
alter table ops.library_issue add column if not exists lost_at timestamptz;
alter table ops.library_issue add column if not exists lost_charge numeric(10,2);

create or replace function app.ops_lib_fine_limit(p_branch bigint) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((select r.max_unpaid_fine from ops.library_rule r
                    where r.school_id = public.current_school_id() and (r.branch_unit_id = p_branch or r.branch_unit_id is null)
                    order by r.branch_unit_id nulls last limit 1), 100);
$$;
revoke all on function app.ops_lib_fine_limit(bigint) from public, anon;
grant execute on function app.ops_lib_fine_limit(bigint) to authenticated;

-- late days between the due date and the return day, leaving out whole-institution holidays
create or replace function app.ops_lib_late_days(p_school bigint, p_due date, p_on date) returns integer
language sql stable security definer set search_path = '' as $$
  select case when p_on <= p_due then 0 else
    (select count(*)::int from generate_series(p_due + 1, p_on, interval '1 day') d
      where not exists (select 1 from public.event e where e.school_id = p_school and e.event_type = 'holiday' and e.class_id is null
                          and d::date between e.start_date and coalesce(e.end_date, e.start_date))) end;
$$;
revoke all on function app.ops_lib_late_days(bigint, date, date) from public, anon;
grant execute on function app.ops_lib_late_days(bigint, date, date) to authenticated;

CREATE OR REPLACE FUNCTION public.ops_lib_issue(p_branch bigint, p_member_kind text, p_member_id bigint, p_code text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); v_me bigint; k record; bk record; rl record; v_open int; v_free int; v_due date; v_id bigint;
  v_today date := (now() at time zone 'Asia/Kolkata')::date; c text := trim(coalesce(p_code, ''));
begin
  if not app.opsg_lib_unit(p_branch, 'staff') then raise exception 'You do not work at this library branch'; end if;
  v_me := app._opsd_me();
  perform pg_advisory_xact_lock(hashtext('opsg-lib-member:' || coalesce(p_member_kind, '') || ':' || coalesce(p_member_id, 0)));
  if p_member_kind not in ('student', 'staff') or p_member_id is null then raise exception 'Choose a member first'; end if;
  if p_member_kind = 'student' and not exists (select 1 from public.student s where s.id = p_member_id and s.school_id = v_school and s.status = 'active') then raise exception 'That student is not active here'; end if;
  if p_member_kind = 'staff' and not exists (select 1 from public.staff s where s.id = p_member_id and s.school_id = v_school and s.left_on is null) then raise exception 'That staff member is not here'; end if;
  select x.* into k from ops.library_copy x where x.school_id = v_school and (x.rfid_tag = upper(regexp_replace(c, '\s', '', 'g')) or x.barcode = c) limit 1;
  select y.* into bk from ops.library_book y where y.school_id = v_school and y.id = coalesce(k.book_id, (select x.id from ops.library_book x where x.school_id = v_school and x.accession_no = c)) for update;
  if bk.id is null then raise exception 'No copy or book has this code'; end if;
  if not bk.is_active then raise exception 'This book is withdrawn from the catalogue'; end if;
  if coalesce(k.branch_unit_id, bk.library_branch_id) is distinct from p_branch then raise exception 'This copy belongs to another branch'; end if;
  if k.id is not null and k.status <> 'available' then raise exception 'This copy is marked %', k.status; end if;
  select * into rl from app.opsd_lib_rule(p_branch);
  if exists (select 1 from ops.library_issue i where i.returned_on is null and i.due_on < v_today and i.school_id = v_school
              and ((p_member_kind = 'student' and i.student_id = p_member_id) or (p_member_kind = 'staff' and i.staff_id = p_member_id))) then
    raise exception 'This member has an overdue book. It must be returned first';
  end if;
  -- 0650s conditions check: unpaid fines above the branch limit (default Rs 100) stop new loans
  if (select coalesce(sum(i.fine_amount), 0) from ops.library_issue i where i.school_id = v_school and i.fine_amount > 0 and not coalesce(i.fine_paid, false) and not coalesce(i.fine_waived, false)
        and ((p_member_kind = 'student' and i.student_id = p_member_id) or (p_member_kind = 'staff' and i.staff_id = p_member_id)))
     > app.ops_lib_fine_limit(p_branch) then
    raise exception 'This member has unpaid library fines above Rs %. Settle them first', app.ops_lib_fine_limit(p_branch);
  end if;
  select count(*) into v_open from ops.library_issue i where i.returned_on is null and i.school_id = v_school
     and ((p_member_kind = 'student' and i.student_id = p_member_id) or (p_member_kind = 'staff' and i.staff_id = p_member_id));
  if v_open >= (case p_member_kind when 'student' then rl.max_books_student else rl.max_books_staff end) then raise exception 'This member already has % books (the limit)', v_open; end if;
  select bk.copies_total - (select count(*) from ops.library_issue i where i.book_id = bk.id and i.returned_on is null)
         - (select count(*) from ops.library_hold h where h.book_id = bk.id and h.status = 'ready' and not (p_member_kind = 'student' and h.student_id = p_member_id))
    into v_free;
  if v_free <= 0 then raise exception 'No copy of this book is free (all out or kept for a reservation)'; end if;
  if k.id is not null and exists (select 1 from ops.library_issue i where i.copy_id = k.id and i.returned_on is null) then raise exception 'This copy is already out'; end if;
  v_due := v_today + case p_member_kind when 'student' then rl.loan_days_student else rl.loan_days_staff end;
  insert into ops.library_issue (school_id, book_id, copy_id, student_id, staff_id, issued_on, due_on, issued_by, note)
  values (v_school, bk.id, k.id, case when p_member_kind = 'student' then p_member_id end, case when p_member_kind = 'staff' then p_member_id end,
          v_today, v_due, v_me, left(nullif(trim(coalesce(p_note, '')), ''), 300))
  returning id into v_id;
  if k.id is not null then update ops.library_copy set status = 'issued' where id = k.id; end if;
  if p_member_kind = 'student' then
    update ops.library_hold set status = 'collected' where book_id = bk.id and student_id = p_member_id and status in ('ready', 'waiting');
  end if;
  return jsonb_build_object('issue_id', v_id, 'due_on', v_due, 'title', bk.title, 'copy_no', k.copy_no);
end $function$;


CREATE OR REPLACE FUNCTION public.ops_lib_return(p_issue bigint DEFAULT NULL::bigint, p_code text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); v_me bigint; i record; rl record; v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_late int; v_fine numeric; c text := trim(coalesce(p_code, ''));
begin
  v_me := app._opsd_me();
  if p_issue is null and c <> '' then
    select x.id into p_issue from ops.library_issue x join ops.library_copy cp on cp.id = x.copy_id
     where cp.school_id = v_school and (cp.rfid_tag = upper(regexp_replace(c, '\s', '', 'g')) or cp.barcode = c) and x.returned_on is null limit 1;
    if p_issue is null then raise exception 'This copy is not out'; end if;
  end if;
  select x.*, b.title, b.library_branch_id book_branch into i from ops.library_issue x join ops.library_book b on b.id = x.book_id
   where x.id = p_issue and x.school_id = v_school for update of x;
  if i.id is null then raise exception 'Unknown loan'; end if;
  if i.returned_on is not null then raise exception 'Already returned'; end if;
  if not (app.ops_in_unit(i.library_branch_id, 'staff') or app.ops_in_unit(i.book_branch, 'staff')) then raise exception 'This book was lent by another branch'; end if;
  select * into rl from app.opsd_lib_rule(i.library_branch_id);
  -- 0651: institution holidays are not counted as late days
  v_late := app.ops_lib_late_days(i.school_id, i.due_on, v_today);
  v_fine := v_late * rl.fine_per_day;
  if rl.fine_cap is not null then v_fine := least(v_fine, rl.fine_cap); end if;
  update ops.library_issue set returned_on = v_today, returned_to = v_me, fine_amount = v_fine, fine_paid = (v_fine = 0) where id = i.id;
  if i.copy_id is not null then update ops.library_copy set status = 'available' where id = i.copy_id and status = 'issued'; end if;
  return jsonb_build_object('issue_id', i.id, 'title', i.title, 'days_late', v_late, 'fine', v_fine,
    'member', coalesce((select full_name from public.student where id = i.student_id), (select full_name from public.staff where id = i.staff_id)),
    'hold_ready', exists (select 1 from ops.library_hold h where h.book_id = i.book_id and h.status = 'ready' and h.ready_at > now() - interval '1 minute'));
end $function$;


create or replace function public.ops_lib_lost(p_issue bigint, p_charge numeric, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_me bigint; i record; rl record; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_late int; v_fine numeric;
begin
  v_me := app._opsd_me();
  select x.*, b.title, b.library_branch_id book_branch into i from ops.library_issue x join ops.library_book b on b.id = x.book_id
   where x.id = p_issue and x.school_id = v_school for update of x;
  if i.id is null then raise exception 'Unknown loan'; end if;
  if i.returned_on is not null then raise exception 'This loan is already closed'; end if;
  if not (app.ops_in_unit(i.library_branch_id, 'staff') or app.ops_in_unit(i.book_branch, 'staff')) then raise exception 'This book was lent by another branch'; end if;
  if i.staff_id is not null and i.staff_id = v_me then raise exception 'Someone else must record the loss of your own loan'; end if;
  if p_charge is null or p_charge < 0 or p_charge > 100000 then raise exception 'Enter the replacement cost (0 if the borrower brings a new copy)'; end if;
  select * into rl from app.opsd_lib_rule(i.library_branch_id);
  v_late := app.ops_lib_late_days(v_school, i.due_on, v_today);
  v_fine := v_late * rl.fine_per_day;
  if rl.fine_cap is not null then v_fine := least(v_fine, rl.fine_cap); end if;
  update ops.library_issue set returned_on = v_today, returned_to = v_me, lost_at = now(), lost_charge = round(p_charge, 2),
         fine_amount = round(v_fine + p_charge, 2), fine_paid = (v_fine + p_charge = 0),
         note = left(concat_ws(' | ', nullif(note, ''), 'Lost by the borrower: late fine Rs ' || v_fine || ' + replacement Rs ' || round(p_charge, 2)
                                || coalesce(': ' || nullif(trim(p_note), ''), '')), 300)
   where id = i.id;
  if i.copy_id is not null then
    update ops.library_copy set status = 'lost', note = left('Lost by the borrower ' || to_char(now() at time zone 'Asia/Kolkata', 'DD Mon YYYY'), 200) where id = i.copy_id;
  else
    update ops.library_book set copies_total = greatest(copies_total - 1, 0) where id = i.book_id;
  end if;
  perform app.ops_audit_write('library', i.library_branch_id, 'loan_lost', 'library_issue', i.id::text, left(i.title, 160),
    jsonb_build_object('late_fine', v_fine, 'replacement', p_charge, 'note', left(trim(p_note), 200)));
  return jsonb_build_object('issue_id', i.id, 'title', i.title, 'fine', v_fine + p_charge, 'late_fine', v_fine, 'replacement', p_charge);
end $$;
revoke all on function public.ops_lib_lost(bigint, numeric, text) from public, anon;
grant execute on function public.ops_lib_lost(bigint, numeric, text) to authenticated;

CREATE OR REPLACE FUNCTION public.ops_verify_bus_pass(p_code text, p_bus bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
  v_school bigint := public.current_school_id();
  v_bus bigint := p_bus; v_pass ops.bus_pass; v_st ops.student_transport; v_route bigint; v_result text;
  v_crew boolean; v_desk boolean;
begin
  v_crew := exists (select 1 from app.my_crew_assignments()) or exists (select 1 from app.ops_my_duty_assignments());
  v_desk := coalesce(app.ops_transport_reader(), false) or exists (select 1 from app.ops_my_routes('viewer'));
  if v_school is null or not (v_crew or v_desk) then raise exception 'Not allowed.' using errcode = 'P0001'; end if;
  if (select count(*) from ops.bus_pass_scan s where s.scanned_by = auth.uid() and s.at > now() - interval '1 minute') >= 120 then
    raise exception 'Too many checks in a minute. Wait a moment.' using errcode = 'P0001';
  end if;
  if v_bus is null and v_crew then
    select a.bus_id into v_bus from ops.bus_assignment a
     where a.id in (select app.ops_my_duty_assignments()) or a.id in (select app.my_crew_assignments())
     order by (a.id in (select app.ops_my_duty_assignments())) desc limit 1;
  end if;
  select * into v_pass from ops.bus_pass bp where bp.code = v_code and bp.school_id = v_school;
  if v_pass.id is null then
    insert into ops.bus_pass_scan (school_id, pass_id, bus_id, result) values (v_school, null, v_bus, 'unknown');
    return jsonb_build_object('result', 'unknown');
  end if;
  select * into v_st from ops.student_transport st where st.id = v_pass.student_transport_id;
  if v_bus is not null then
    select a.route_id into v_route from ops.bus_assignment a
      join public.academic_year y on y.id = a.academic_year_id and y.is_current and y.school_id = v_school
     where a.bus_id = v_bus and a.is_active limit 1;
  end if;
  v_result := case
    when v_pass.status = 'revoked' then 'revoked'
    when v_pass.valid_to is not null and v_pass.valid_to < app.school_today() then 'expired'
    when (select s.status from public.student s where s.id = v_pass.student_id) is distinct from 'active' then 'inactive'
    when v_st.id is null or not v_st.is_active or v_st.academic_year_id is distinct from app.current_year_id() then 'inactive'
    when v_route is not null and v_route <> v_st.route_id then 'wrong_route'
    else 'ok' end;
  insert into ops.bus_pass_scan (school_id, pass_id, bus_id, result) values (v_school, v_pass.id, v_bus, v_result);
  return jsonb_build_object(
    'result', v_result,
    'student', (select s.full_name from public.student s where s.id = v_pass.student_id),
    'admission_no', (select s.admission_no from public.student s where s.id = v_pass.student_id),
    'class', (select case when c.name is null then sec.name else c.name || '-' || sec.name end
                from public.student_enrollment e join public.section sec on sec.id = e.section_id
                left join public.class c on c.id = sec.class_id
               where e.student_id = v_pass.student_id and e.academic_year_id = v_pass.academic_year_id limit 1),
    'route', (select r.code || ' ' || r.name from ops.route r where r.id = v_st.route_id),
    'pickup', (select s.name from ops.route_stop s where s.id = v_st.pickup_stop_id and (v_desk or v_result <> 'wrong_route')),
    'drop', (select s.name from ops.route_stop s where s.id = v_st.drop_stop_id and (v_desk or v_result <> 'wrong_route')),
    'valid_to', v_pass.valid_to,
    'fee_overdue', v_desk and exists (select 1 from fees.fee_invoice i join fees.fee_invoice_line li on li.invoice_id = i.id and li.kind = 'transport'
                            where i.student_id = v_pass.student_id and i.academic_year_id = v_pass.academic_year_id
                              and i.status <> 'paid' and coalesce(i.paid_amount, 0) < i.amount and i.due_date < app.school_today()));
end $function$;


CREATE OR REPLACE FUNCTION public.ops_start_trip(p_assignment bigint, p_shift text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_a ops.bus_assignment; v_id bigint; v_status text;
begin
  if p_shift not in ('morning', 'afternoon') then raise exception 'Choose morning or afternoon.' using errcode = 'P0001'; end if;
  select * into v_a from ops.bus_assignment a
   where a.id = p_assignment and a.school_id = public.current_school_id() and a.is_active
     and (app.ops_transport_admin() or a.id in (select app.ops_my_assignments('staff'))
          or a.id in (select app.my_crew_assignments()) or a.id in (select app.ops_my_duty_assignments()));
  if v_a.id is null then raise exception 'Not allowed.' using errcode = 'P0001'; end if;
  -- 0651: no run with a driver whose driving licence on file has expired
  if exists (select 1 from ops.bus_document d
              where d.school_id = v_a.school_id and d.kind = 'driving_licence' and d.expires_on < app.school_today()
                and d.staff_id = coalesce((select du.driver_staff_id from ops.transport_duty du where du.bus_assignment_id = v_a.id and du.on_date = app.school_today()
                                             and du.shift::text = p_shift and du.status = 'planned' and du.driver_staff_id is not null limit 1), v_a.driver_staff_id)
                and not exists (select 1 from ops.bus_document d2 where d2.school_id = d.school_id and d2.staff_id = d.staff_id and d2.kind = 'driving_licence'
                                  and (d2.expires_on is null or d2.expires_on >= app.school_today()))) then
    raise exception 'The driver''s licence on file has expired. Choose another driver for today or add the renewed licence.' using errcode = 'P0001';
  end if;
  select t.id, t.status::text into v_id, v_status from ops.trip t
   where t.bus_assignment_id = v_a.id and t.service_date = app.school_today() and t.shift = p_shift::public.trip_shift;
  if v_id is not null then
    if v_status <> 'running' then raise exception 'This run has already finished today.' using errcode = 'P0001'; end if;
    return v_id;
  end if;
  insert into ops.trip (bus_assignment_id, service_date, shift, school_id, started_by)
  values (v_a.id, app.school_today(), p_shift::public.trip_shift, v_a.school_id, auth.uid())
  on conflict (bus_assignment_id, service_date, shift) do nothing
  returning id into v_id;
  if v_id is null then
    select t.id into v_id from ops.trip t where t.bus_assignment_id = v_a.id and t.service_date = app.school_today() and t.shift = p_shift::public.trip_shift;
  end if;
  return v_id;
end $function$;


notify pgrst, 'reload schema';
