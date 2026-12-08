-- 0868: Operations front desk / gate: the guard takes the visitor's photo at sign-in, and a per-day visitor report (owner, 8 Dec 2026).
--   * ops.visitor.photo_key: where the photo is kept in the private file store (visitor-photos/<school>/<unit>/<uuid>.jpg). Set only
--     when the visitor is signed in (insert); never changed afterwards. The key must sit under the row's own school and unit.
--   * Photos are kept 90 days (owner's choice): the store deletes the files itself (lifecycle rule on visitor-photos/), and a nightly job
--     clears the key here so the screens stop offering them.
--   * public.ops_visitor_photo_key(id): the photo's key for anyone who can see that desk (desk staff, heads, read-only viewers), only
--     inside the 90 days. The app reads the file only after this answers.
--   * public.opsg_visitors_day(unit, day): every visitor of one day at one desk (India time), for the day report. Names, purpose, badge,
--     times and whether there is a photo; phone, ID and vehicle stay with the desk's own staff (0423).
-- No alerts (owner: not needed).

alter table ops.visitor add column if not exists photo_key text;
alter table ops.visitor drop constraint if exists visitor_photo_key_check;
alter table ops.visitor add constraint visitor_photo_key_check check (
  photo_key is null or (
    photo_key ~ '^visitor-photos/[0-9]+/[0-9]+/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
    and photo_key like 'visitor-photos/' || school_id || '/' || coalesce(ops_unit_id, -1) || '/%'));

grant insert (photo_key), select (photo_key) on ops.visitor to authenticated;

create or replace function public.ops_visitor_photo_key(p_id bigint)
returns text language sql stable security definer set search_path = '' as $$
  select v.photo_key from ops.visitor v
   where v.id = p_id and v.school_id = public.current_school_id() and v.photo_key is not null
     and v.in_at > now() - interval '90 days'
     and app.ops_in_unit(v.ops_unit_id, 'viewer')
$$;
revoke all on function public.ops_visitor_photo_key(bigint) from public, anon;
grant execute on function public.ops_visitor_photo_key(bigint) to authenticated;

create or replace function public.opsg_visitors_day(p_unit bigint, p_day date)
returns table (id bigint, name text, purpose text, meeting text, badge_no text, in_at timestamptz, out_at timestamptz, has_photo boolean)
language sql stable security definer set search_path = '' as $$
  select v.id, v.name, v.purpose, v.meeting, v.badge_no, v.in_at, v.out_at,
         (v.photo_key is not null and v.in_at > now() - interval '90 days')
    from ops.visitor v
   where v.school_id = public.current_school_id() and v.ops_unit_id = p_unit and app.ops_in_unit(p_unit, 'viewer')
     and v.in_at >= (p_day::timestamp at time zone 'Asia/Kolkata')
     and v.in_at < ((p_day + 1)::timestamp at time zone 'Asia/Kolkata')
   order by v.in_at
   limit 2000
$$;
revoke all on function public.opsg_visitors_day(bigint, date) from public, anon;
grant execute on function public.opsg_visitors_day(bigint, date) to authenticated;

-- nightly: forget photo keys older than 90 days (the files themselves expire in the store)
do $$
begin
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'visitor-photo-retention';
  perform cron.schedule('visitor-photo-retention', '20 22 * * *',
    $q$select set_config('audit.quiet', 'on', true); update ops.visitor set photo_key = null where photo_key is not null and in_at < now() - interval '90 days'$q$);
end $$;
