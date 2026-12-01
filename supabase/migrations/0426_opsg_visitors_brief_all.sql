-- 0426 Eternity Operations, gap filler G (7): the campus-wide visitor list for management without phone or ID details
-- (owner's decision on L8 / D-L9; 0423 removed management's direct read of public.visitor). CampusTwin's front desk page
-- uses it for management; Ops uses public.opsg_visitors_brief(unit).
begin;
create or replace function public.opsg_visitors_brief_all(p_from timestamptz default null)
returns table (id bigint, name text, phone text, purpose text, meeting text, badge_no text, in_at timestamptz, out_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select v.id, v.name, null::text, v.purpose, v.meeting, v.badge_no, v.in_at, v.out_at from public.visitor v
   where v.school_id = public.current_school_id()
     and (coalesce(app.is_management(), false) or coalesce(app.is_admin_scope(), false) or app.ops_head('front_desk'))
     and (v.in_at >= coalesce(p_from, now() - interval '1 day') or (v.out_at is null and v.in_at > now() - interval '7 days'))
   order by v.in_at desc limit 600
$$;
revoke all on function public.opsg_visitors_brief_all(timestamptz) from public, anon;
grant execute on function public.opsg_visitors_brief_all(timestamptz) to authenticated, service_role;
notify pgrst, 'reload schema';
commit;
