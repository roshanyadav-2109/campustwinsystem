-- Eternity Admissions: everything the new dashboard shows, in one call (28 Dec 2026).
-- The same people see the same enquiries as in adm.funnel: heads and unlimited roles all, others their own and their scope.
create or replace function adm.dashboard(p_org uuid, p_days int default null, p_programme bigint default null, p_source bigint default null, p_owner uuid default null)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare
  v_cycle bigint := adm._current_cycle(p_org); v_all boolean; v_progs bigint[]; v_tz constant text := 'Asia/Kolkata';
  v_day timestamp := date_trunc('day', now() at time zone 'Asia/Kolkata'); v_from timestamptz;
begin
  if not adm.has_role(p_org, 'viewer') then return null; end if;
  if p_days is not null and p_days not in (7, 30) then raise exception 'Choose 7 or 30 days'; end if;
  v_all := p_org in (select adm.orgs_seeing_all());
  v_progs := array(select adm.my_scope_programmes());
  v_from := (v_day - make_interval(days => coalesce(p_days, 1) - 1)) at time zone v_tz;
  return (
    with l as materialized (
      select x.id, x.full_name, x.stage, x.score, x.owner_id, x.source_id, x.programme_id, x.phone, x.attempts, x.created_at, x.last_contact_at, x.next_follow_up_at, x.opted_out_at
        from adm.lead x
       where x.org_id = p_org and x.cycle_id = v_cycle and x.merged_into is null
         and (v_all or x.owner_id = auth.uid() or x.programme_id = any (v_progs))
         and (p_programme is null or x.programme_id = p_programme) and (p_source is null or x.source_id = p_source) and (p_owner is null or x.owner_id = p_owner)
         and (p_days is null or x.created_at >= v_from)),
    open_l as (select * from l where stage not in ('lost', 'admitted')),
    src as (select g.*, coalesce(s.name, 'Not set') name, coalesce(s.kind, 'other') kind
              from (select source_id, count(*) n, count(*) filter (where stage in ('applied', 'offered', 'admitted')) a, count(*) filter (where stage = 'admitted') ad from l group by source_id) g
              left join adm.source s on s.id = g.source_id),
    -- the chart: the last 6 months, or 5 weeks for 30 days, or 7 days
    b as (select i, case when p_days = 7 then v_day - make_interval(days => 6 - i) when p_days = 30 then v_day - make_interval(days => 6 + 7 * (4 - i)) else date_trunc('month', v_day) - make_interval(months => 5 - i) end s
            from generate_series(0, case when p_days = 7 then 6 when p_days = 30 then 4 else 5 end) i),
    bb as (select i, s, case when p_days = 7 then s + interval '1 day' when p_days = 30 then s + interval '7 days' else s + interval '1 month' end e from b),
    top as (select source_id, n from src order by n desc, source_id limit 3),
    grid as (select t.source_id, t.n, bb.i, count(l.id) c
               from top t cross join bb
               left join l on l.source_id is not distinct from t.source_id and l.created_at >= bb.s at time zone v_tz and l.created_at < bb.e at time zone v_tz
              group by t.source_id, t.n, bb.i),
    -- who to call first: the enquiry's own points, how far it came, what is waiting; less for every try that failed
    rank as (select o.*, d.draft,
               least(100, greatest(1, case when o.score > 0 then round(least(o.score, 100) * 0.5) else 20 end
                 + case o.stage when 'visited' then 25 when 'visit_booked' then 20 when 'interested' then 16 when 'contacted' then 8 else 10 end
                 + case when d.draft then 15 else 0 end + case when o.next_follow_up_at < now() then 10 else 0 end
                 + case when o.stage = 'new' and o.last_contact_at is null and o.created_at > now() - interval '1 day' then 25 else 0 end
                 - least(coalesce(o.attempts, 0), 6) * 3))::int points
             from open_l o left join lateral (select true draft from adm.application a where a.lead_id = o.id and a.status = 'draft' limit 1) d on true
            where o.phone is not null and o.opted_out_at is null and o.stage in ('new', 'contacted', 'interested', 'visit_booked', 'visited')
              and (v_all or o.owner_id = auth.uid() or o.owner_id is null)
              and (o.next_follow_up_at is null or o.next_follow_up_at < (v_day + interval '1 day') at time zone v_tz)
              and (o.last_contact_at is null or o.last_contact_at < now() - interval '4 hours'))
    select jsonb_build_object(
      'cycle', (select name from adm.cycle where id = v_cycle),
      'total', (select count(*) from l),
      'stages', coalesce((select jsonb_object_agg(stage, n) from (select stage, count(*) n from l group by stage) s), '{}'::jsonb),
      'today', (select count(*) from l where created_at >= v_day at time zone v_tz),
      'late', (select count(*) from open_l where next_follow_up_at < now()),
      'unassigned', (select count(*) from open_l where owner_id is null),
      'sources', coalesce((select jsonb_agg(jsonb_build_object('id', coalesce(source_id, 0), 'name', name, 'kind', kind, 'leads', n, 'applied', a, 'admitted', ad) order by n desc, source_id) from src), '[]'::jsonb),
      'buckets', (select jsonb_agg(to_char(s, case when p_days is null then 'Mon' else 'FMDD Mon' end) order by i) from bb),
      'series', coalesce((select jsonb_agg(jsonb_build_object('id', coalesce(source_id, 0), 'values', v) order by n desc, source_id) from (select source_id, n, jsonb_agg(c order by i) v from grid group by source_id, n) g), '[]'::jsonb),
      'latest', coalesce((select jsonb_agg(to_jsonb(z) order by z.created_at desc) from (
          select l.id, l.full_name as name, p.name as programme, l.stage, s.kind as source_kind, s.name as source, l.created_at,
                 coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email) as owner, u.raw_user_meta_data ->> 'avatar_url' as photo,
                 coalesce((select max(a.at) from adm.activity a where a.lead_id = l.id), l.created_at) as at
            from (select * from l order by created_at desc limit 6) l left join adm.programme p on p.id = l.programme_id left join adm.source s on s.id = l.source_id left join auth.users u on u.id = l.owner_id) z), '[]'::jsonb),
      'call_first', case when adm.has_role(p_org, 'counsellor') then coalesce((select jsonb_agg(to_jsonb(z) order by z.points desc, z.id) from (
          select r.id, r.full_name as name, p.name as programme, r.points, r.stage, coalesce(r.draft, false) as draft, coalesce(r.attempts, 0) as attempts, r.last_contact_at, r.next_follow_up_at, r.created_at
            from (select * from rank order by points desc, id limit 3) r left join adm.programme p on p.id = r.programme_id) z), '[]'::jsonb) else '[]'::jsonb end,
      'follow', coalesce((select jsonb_agg(to_jsonb(z) order by z.next_follow_up_at) from (
          select f.id, f.full_name as name, f.stage, f.next_follow_up_at, a.kind, a.note
            from (select * from open_l where next_follow_up_at < (v_day + interval '2 days') at time zone v_tz and (v_all or owner_id = auth.uid()) order by next_follow_up_at limit 5) f
            left join lateral (select kind, note from adm.activity a where a.lead_id = f.id and a.kind in ('call', 'whatsapp', 'visit', 'email', 'sms', 'note') order by a.at desc limit 1) a on true) z), '[]'::jsonb),
      'people', coalesce((select jsonb_agg(jsonb_build_object('id', g.owner_id, 'name', coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email, 'Left the team'), 'photo', u.raw_user_meta_data ->> 'avatar_url',
                 'leads', n, 'applied', a, 'late', o) order by a desc, n desc)
          from (select owner_id, count(*) n, count(*) filter (where stage in ('applied', 'offered', 'admitted')) a, count(*) filter (where stage not in ('lost', 'admitted') and next_follow_up_at < now()) o
                  from l where owner_id is not null group by owner_id order by 3 desc, 2 desc limit 5) g left join auth.users u on u.id = g.owner_id), '[]'::jsonb)));
end $$;
revoke all on function adm.dashboard(uuid, int, bigint, bigint, uuid) from public, anon;
grant execute on function adm.dashboard(uuid, int, bigint, bigint, uuid) to authenticated, service_role;
