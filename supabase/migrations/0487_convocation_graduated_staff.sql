-- 0487: marking a convocation graduated works out the caller once (not per student) for the promotion rows.
begin;
-- mark everyone on a final roll as graduated (set-based)
create or replace function public.mark_convocation_graduated(p_conv bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); c public.convocation; n int; v_staff bigint := app.my_staff_id();
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head mark students graduated'; end if;
  select * into c from public.convocation where id = p_conv and school_id = v_school for update;
  if c.id is null then raise exception 'Unknown convocation'; end if;
  if c.status <> 'final' then raise exception 'Make the roll final first'; end if;
  perform set_config('audit.quiet', 'on', true);
  -- a promotion row, as Promotion keeps one for leavers: from the batch's year to the next year, when there is one
  insert into public.promotion (school_id, student_id, from_year_id, to_year_id, from_section_id, outcome, decided_by)
  select v_school, e.student_id, b.academic_year_id, ny.id, en.section_id, 'graduated', v_staff
  from public.convocation_entry e
  join public.graduation_batch b on b.id = e.batch_id
  join public.academic_year y on y.id = b.academic_year_id
  cross join lateral (select y2.id from public.academic_year y2 where y2.school_id = v_school and y2.start_date > y.start_date order by y2.start_date limit 1) ny
  left join public.student_enrollment en on en.student_id = e.student_id and en.academic_year_id = b.academic_year_id
  where e.convocation_id = p_conv and e.graduated_at is null
  on conflict (student_id, to_year_id) do nothing;
  update public.student s set status = 'alumni', left_on = c.held_on,
         exit_remark = left('Graduated: ' || e.degree_title || coalesce(' (' || e.division || ')', ''), 200)
    from public.convocation_entry e
   where e.convocation_id = p_conv and e.graduated_at is null and s.id = e.student_id and s.status = 'active';
  update public.convocation_entry set graduated_at = now() where convocation_id = p_conv and graduated_at is null;
  get diagnostics n = row_count;
  update public.convocation set status = 'done', graduated_at = now() where id = p_conv;
  perform set_config('audit.quiet', 'off', true);
  perform app.grad_audit(v_school, 'changed', 'Convocation', p_conv, c.title || ': ' || n || ' student' || case when n = 1 then '' else 's' end || ' graduated', array['status']);
  return n;
end $$;
revoke all on function public.mark_convocation_graduated(bigint) from public, anon;
grant execute on function public.mark_convocation_graduated(bigint) to authenticated;
commit;
notify pgrst, 'reload schema';
