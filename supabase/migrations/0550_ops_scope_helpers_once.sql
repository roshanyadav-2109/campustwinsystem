-- =============================================================================
-- 0550: the Operations scope helpers (who sees which hostel, room, resident and
-- mess student) evaluated their "my units / my hostels" inputs once per ROW.
-- Each helper put those inputs in a one-row CTE or cross-joined subquery, which
-- Postgres inlines, so app.my_ops_unit_ids / app.opsg_runs_hostel_ids /
-- public.current_school_id ran again for every hostel, room and allocation,
-- nested three levels deep. One RLS read of 14 diet rows by mess staff made
-- ~73,000 helper calls and took 52 s (over the 8 s statement limit).
-- Same LIVE definitions and results; the inputs are now MATERIALIZED (computed
-- once per call). Grants are unchanged (create or replace keeps them).
-- =============================================================================
begin;

create or replace function app.opsg_runs_hostel_ids() returns bigint[]
language sql stable security definer set search_path = '' as $$
  with me as materialized (select app.my_staff_id() s, public.current_school_id() sc, coalesce(app.is_admin_scope(), false) adm, app.my_ops_unit_ids('staff') u)
  select coalesce(array_agg(h.id), '{}') from ops.hostel h, me
   where h.school_id = me.sc and (me.adm or (me.s is not null and h.warden_staff_id = me.s)
         or exists (select 1 from ops.ops_unit x where x.kind = 'hostel' and x.legacy_ref = h.id and x.school_id = h.school_id and x.id = any(me.u)))
$$;

create or replace function app.opsg_my_hostel_ids(p_min text default 'viewer') returns bigint[]
language sql stable security definer set search_path = '' as $$
  with u as materialized (select app.my_ops_unit_ids(p_min) ids, app.opsg_runs_hostel_ids() runs, public.current_school_id() sc)
  select coalesce(array_agg(distinct h.id), '{}') from ops.hostel h, u
   where h.school_id = u.sc
     and (h.id = any(u.runs)
          or exists (select 1 from ops.ops_unit x where x.kind = 'hostel' and x.legacy_ref = h.id and x.school_id = h.school_id
                      and (x.id = any(u.ids) or exists (select 1 from ops.ops_unit b where b.kind = 'block' and b.parent_id = x.id and b.active and b.id = any(u.ids)))))
$$;

create or replace function app.opsg_my_room_ids(p_min text default 'viewer') returns bigint[]
language sql stable security definer set search_path = '' as $$
  with u as materialized (select app.my_ops_unit_ids(p_min) ids, app.opsg_runs_hostel_ids() runs, public.current_school_id() sc)
  select coalesce(array_agg(r.id), '{}') from ops.hostel_room r, u
   where r.school_id = u.sc
     and (r.hostel_id = any(u.runs)
          or coalesce(r.block_unit_id, (select x.id from ops.ops_unit x where x.kind = 'hostel' and x.legacy_ref = r.hostel_id and x.school_id = r.school_id order by x.id limit 1)) = any(u.ids))
$$;

create or replace function app.opsg_my_student_ids(p_min text default 'viewer') returns bigint[]
language sql stable security definer set search_path = '' as $$
  with r as materialized (select app.opsg_my_room_ids(p_min) ids, public.current_school_id() sc, app.opsb_today() today)
  select coalesce(array_agg(distinct a.student_id), '{}') from ops.hostel_allocation a, r
   where a.school_id = r.sc and a.room_id = any(r.ids)
     and a.from_date <= r.today and (a.to_date is null or a.to_date >= r.today)
$$;

create or replace function app.opsg_mess_student_ids() returns bigint[]
language sql stable security definer set search_path = '' as $$
  with u as materialized (select app.my_ops_unit_ids('viewer') ids, public.current_school_id() sc, app.opsb_today() today)
  select coalesce(array_agg(distinct p.student_id), '{}') from ops.mess_plan p, u
   where p.school_id = u.sc and (p.to_date is null or p.to_date >= u.today - 31)
     and p.mess_id = any(u.ids)
$$;

commit;
notify pgrst, 'reload schema';
