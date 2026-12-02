-- Home "Today's work" (head and office, every edition): the counts that were three separate reads (new enquiries,
-- overdue fee bills, fee letters waiting) plus two new ones (staff leave waiting for this person's decision, Desk
-- requests open), in ONE read. Security invoker: every count goes through the same row rules (RLS) as the pages
-- it links to, so nobody sees a count for rows they could not open. The page decides which counts to ask for
-- (modules, role, edition); a count not asked for is null and costs nothing.
create or replace function public.home_todo_counts(p_year bigint, p_today date, p_enquiries boolean, p_overdue boolean,
  p_letters boolean, p_staff_leave boolean, p_desk boolean)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'enquiries', case when p_enquiries then (select count(*) from public.admission_enquiry e where e.status = 'new') end,
    'overdue', case when p_overdue then (select count(*) from fees.fee_invoice i
      where i.academic_year_id = p_year and i.status in ('due', 'part') and i.due_date < p_today) end,
    'letters', case when p_letters then (select count(*) from fees.fee_letter_request r where r.status = 'pending') end,
    -- staff leave at the last step (not still with the Head of Department or Dean), not the person's own
    'staff_leave', case when p_staff_leave then (select count(*) from public.staff_leave l
      where l.academic_year_id = p_year and l.status = 'pending' and coalesce(l.step, 'final') = 'final'
        and l.staff_id is distinct from app.my_staff_id()) end,
    'desk', case when p_desk then coalesce((public.desk_req_list('campustwin', null, 'open', 1, 0) -> 'counts' ->> 'open')::int, 0) end);
$$;

revoke all on function public.home_todo_counts(bigint, date, boolean, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.home_todo_counts(bigint, date, boolean, boolean, boolean, boolean, boolean) to authenticated;

notify pgrst, 'reload schema';
