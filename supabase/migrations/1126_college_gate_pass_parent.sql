-- 1126 Eternity Operations: a college hostel chooses what a parent does about a going-home pass (27 December 2026).
-- Per hostel: 'none' (nothing more than today), 'told' (the parent is told when the pass is asked for) or 'approve'
-- (the parent says yes or no in CampusTwin before the warden can approve). Schools keep the rule of 0650: a going-home
-- pass a student asks for always needs a parent's OK. A parent can also say no now (the pass is declined).
alter table ops.hostel add column if not exists parent_gate text not null default 'none' check (parent_gate in ('none', 'told', 'approve'));

create or replace function app.ops_hostel_pass_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_higher boolean; v_mode text; v_vars jsonb;
begin
  if tg_op = 'INSERT' then
    new.parent_ok_at := null; new.parent_ok_by := null; new.overdue_told_at := null;
    v_higher := public.is_higher_ed(new.school_id);
    select h.parent_gate into v_mode from ops.hostel h where h.id = new.hostel_id;
    -- a night away asked for by the student: a school always needs the parent; a college only if the hostel says so
    new.needs_parent := new.kind = 'home' and new.status = 'pending' and app.my_guardian_id() is null and (not v_higher or v_mode = 'approve');
    v_vars := jsonb_build_object('out', to_char(new.out_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), 'back', to_char(new.back_by at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'));
    if new.needs_parent then
      perform public.notify_family(new.school_id, 'announcement', 'hpass:' || new.id || ':ask_parent', new.student_id, v_vars,
        'Home pass needs your OK', 'A home pass from {out} to {back} was asked for. Say yes or no in Hostel.', '/dashboard/hostel?tab=passes');
    elsif v_higher and v_mode = 'told' and new.kind = 'home' and new.status = 'pending' and app.my_guardian_id() is null then
      perform public.notify_family(new.school_id, 'announcement', 'hpass:' || new.id || ':told', new.student_id, v_vars,
        'Home pass asked for', 'A home pass from {out} to {back} was asked for.', '/dashboard/hostel?tab=passes');
    end if;
    return new;
  end if;
  new.needs_parent := old.needs_parent;
  if old.status = 'pending' and new.status = 'approved' and old.needs_parent and new.parent_ok_at is null then
    raise exception 'Waiting for a parent''s OK. The parent is asked in CampusTwin; or the parent can ask for the pass themselves.';
  end if;
  return new;
end $$;
revoke all on function app.ops_hostel_pass_rules() from public, anon;

-- the parent can say no as well
do $$
declare d text := replace(pg_get_functiondef('public.hostel_pass_step(bigint,text,text)'::regprocedure), E'\r', '');
  a text := 'if not app.runs_hostel(p.hostel_id) then raise exception';
  b text := $new$if p_step = 'parent_no' then
    if app.my_guardian_id() is null or not app.owns_student(p.student_id) then raise exception 'Only a parent of this student can say no'; end if;
    if p.status <> 'pending' or not coalesce(p.needs_parent, false) or p.parent_ok_at is not null then raise exception 'This pass does not need your answer now'; end if;
    update ops.hostel_pass set status = 'declined', decision_note = coalesce(left(nullif(trim(p_note), ''), 300), 'A parent said no') where id = p.id;
    perform public.notify_safe(p.school_id, 'announcement', 'hpass:' || p.id || ':parent_no', null, h.warden_staff_id, null,
      jsonb_build_object('who', (select full_name from public.student where id = p.student_id)), 'Parent said no', 'A parent said no to the home pass of {who}.', '/dashboard/hostel?view=passes')
    from ops.hostel h where h.id = p.hostel_id and h.warden_staff_id is not null;
    return;
  end if;
  $new$;
begin
  if position('parent_no' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'anchor not found once'; end if;
  execute replace(d, a, b || a);
end $$;

-- the setting: read by hostel staff, changed by the hostel head or the office; colleges and universities only
create or replace function public.ops_hostel_parent_gate(p_hostel bigint, p_mode text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_old text;
begin
  select parent_gate into v_old from ops.hostel where id = p_hostel and school_id = public.current_school_id() for update;
  if v_old is null or not (coalesce(app.opsb_sees_hostel(p_hostel, 'viewer'), false) or coalesce(app.runs_hostel(p_hostel), false)) then raise exception 'Unknown hostel'; end if;
  if p_mode is null then return v_old; end if;
  if not coalesce(app.opsb_hostel_head(p_hostel), false) then raise exception 'Only the hostel head or the office can change this'; end if;
  if not public.is_higher_ed(public.current_school_id()) then raise exception 'In a school a parent''s OK is always needed for a home pass'; end if;
  if p_mode not in ('none', 'told', 'approve') then raise exception 'Choose one of the three'; end if;
  update ops.hostel set parent_gate = p_mode where id = p_hostel;
  perform app.ops_audit_write('hostel', app.opsb_hostel_unit(p_hostel), 'hostel_parent_gate', 'hostel', p_hostel::text, null, jsonb_build_object('from', v_old, 'to', p_mode));
  return p_mode;
end $$;
revoke all on function public.ops_hostel_parent_gate(bigint, text) from public, anon;
grant execute on function public.ops_hostel_parent_gate(bigint, text) to authenticated;

notify pgrst, 'reload schema';
