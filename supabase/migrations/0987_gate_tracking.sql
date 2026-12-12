-- =============================================================================
-- 0987: which gate or entrance? Every visitor sign-in, visitor sign-out, gate pass leaving and gate log row written from a registered
-- tablet (0986) records the tablet and its gate, set by the database from the tablet's session (nobody can type it in). Ordinary
-- email logins with no registered tablet leave it empty. Shown on the visitor list, the photo view, the badge and the day report.
--   ops.visitor     in_device, in_gate_unit, in_gate (name of the tablet, e.g. "Main gate 1"), out_device, out_gate_unit, out_gate
--   ops.gate_log    entry_device, entry_gate_unit, entry_gate
--   ops.gate_pass   left_device, left_gate_unit, left_gate
-- The name is copied onto the row, so a later rename of the tablet does not change history.
-- opsg_visitors_day (the day report) now also returns in_gate and out_gate.
-- Self-test: scripts/test-0987.sql. Idempotent.
-- =============================================================================
begin;

alter table ops.visitor  add column if not exists in_device uuid, add column if not exists in_gate_unit bigint, add column if not exists in_gate text,
                         add column if not exists out_device uuid, add column if not exists out_gate_unit bigint, add column if not exists out_gate text;
alter table ops.gate_log add column if not exists entry_device uuid, add column if not exists entry_gate_unit bigint, add column if not exists entry_gate text;
alter table ops.gate_pass add column if not exists left_device uuid, add column if not exists left_gate_unit bigint, add column if not exists left_gate text;
create index if not exists visitor_in_gate on ops.visitor (school_id, in_gate, in_at desc) where in_gate is not null;

create or replace function app._gate_stamp() returns trigger
language plpgsql set search_path = '' as $$
declare sc jsonb := app.device_scope(); v_dev uuid; v_unit bigint; v_name text;
begin
  v_dev := (sc ->> 'device_id')::uuid; v_unit := (sc ->> 'unit_id')::bigint; v_name := sc ->> 'name';
  if tg_table_name = 'visitor' then
    if tg_op = 'INSERT' then
      new.in_device := v_dev; new.in_gate_unit := v_unit; new.in_gate := v_name;
      new.out_device := null; new.out_gate_unit := null; new.out_gate := null;
    else
      -- the sign-in stamp never changes; the sign-out stamp is set when the visitor goes out
      new.in_device := old.in_device; new.in_gate_unit := old.in_gate_unit; new.in_gate := old.in_gate;
      if old.out_at is null and new.out_at is not null then new.out_device := v_dev; new.out_gate_unit := v_unit; new.out_gate := v_name;
      else new.out_device := old.out_device; new.out_gate_unit := old.out_gate_unit; new.out_gate := old.out_gate; end if;
    end if;
  elsif tg_table_name = 'gate_log' then
    if tg_op = 'INSERT' then new.entry_device := v_dev; new.entry_gate_unit := v_unit; new.entry_gate := v_name;
    else new.entry_device := old.entry_device; new.entry_gate_unit := old.entry_gate_unit; new.entry_gate := old.entry_gate; end if;
  elsif tg_table_name = 'gate_pass' then
    if tg_op = 'UPDATE' and new.status = 'left' and old.status is distinct from 'left' then
      new.left_device := v_dev; new.left_gate_unit := v_unit; new.left_gate := v_name;
    elsif tg_op = 'UPDATE' then
      new.left_device := old.left_device; new.left_gate_unit := old.left_gate_unit; new.left_gate := old.left_gate;
    else new.left_device := null; new.left_gate_unit := null; new.left_gate := null; end if;
  end if;
  return new;
end $$;
revoke all on function app._gate_stamp() from public, anon, authenticated;

drop trigger if exists trg_gate_stamp on ops.visitor;
create trigger trg_gate_stamp before insert or update on ops.visitor for each row execute function app._gate_stamp();
drop trigger if exists trg_gate_stamp on ops.gate_log;
create trigger trg_gate_stamp before insert or update on ops.gate_log for each row execute function app._gate_stamp();
drop trigger if exists trg_gate_stamp on ops.gate_pass;
create trigger trg_gate_stamp before insert or update on ops.gate_pass for each row execute function app._gate_stamp();

drop function if exists public.opsg_visitors_day(bigint, date);
create function public.opsg_visitors_day(p_unit bigint, p_day date)
returns table (id bigint, name text, purpose text, meeting text, badge_no text, in_at timestamptz, out_at timestamptz, has_photo boolean, in_gate text, out_gate text)
language sql stable security definer set search_path = '' as $$
  select v.id, v.name, v.purpose, v.meeting, v.badge_no, v.in_at, v.out_at,
         (v.photo_key is not null and v.in_at > now() - interval '90 days'), v.in_gate, v.out_gate
    from ops.visitor v
   where v.school_id = public.current_school_id() and v.ops_unit_id = p_unit and app.ops_in_unit(p_unit, 'viewer')
     and v.in_at >= (p_day::timestamp at time zone 'Asia/Kolkata')
     and v.in_at < ((p_day + 1)::timestamp at time zone 'Asia/Kolkata')
   order by v.in_at
   limit 2000
$$;
revoke all on function public.opsg_visitors_day(bigint, date) from public, anon;
grant execute on function public.opsg_visitors_day(bigint, date) to authenticated;

notify pgrst, 'reload schema';
commit;
