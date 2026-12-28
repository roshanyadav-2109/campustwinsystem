-- 1170: AI wallet (owner, 29 Dec 2026): what was used today, yesterday, this month, last month and till date, feature by feature, and the recharge history on its own.
create or replace function adm.ai_statement(p_org uuid) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v uuid := core.account_of_org(p_org); v_today timestamp := date_trunc('day', now() at time zone 'Asia/Kolkata');
begin
  if not adm.has_role(p_org, 'head') then return null; end if;
  return jsonb_build_object(
    -- one row per feature and Indian day group; a use that was given back is not counted
    'periods', (select jsonb_agg(jsonb_build_object('key', p.key, 'features', coalesce(f.x, '[]'::jsonb)) order by p.n)
      from (values (1, 'today', v_today, null::timestamp), (2, 'yesterday', v_today - interval '1 day', v_today), (3, 'month', date_trunc('month', v_today), null),
                   (4, 'last_month', date_trunc('month', v_today) - interval '1 month', date_trunc('month', v_today)), (5, 'all', '-infinity'::timestamp, null)) p(n, key, a, b)
      left join lateral (select jsonb_agg(to_jsonb(m) order by m.tokens desc) x from (
        select u.feature, count(*) uses, sum(u.tokens) tokens, sum(u.free_tokens) free_tokens, sum(u.seconds) seconds, -sum(u.paise) paise
          from core.ai_use u where u.account_id = v and u.kind = 'use' and u.at >= p.a at time zone 'Asia/Kolkata' and (p.b is null or u.at < p.b at time zone 'Asia/Kolkata')
           and not exists (select 1 from core.ai_use r where r.account_id = v and r.kind = 'refund' and r.ref = u.ref) group by u.feature) m) f on true),
    'days', (select jsonb_agg(jsonb_build_object('day', to_char(d, 'FMDD Mon'), 'tokens', coalesce(t.n, 0)) order by d) from generate_series(v_today - interval '13 days', v_today, interval '1 day') d
        left join lateral (select sum(case when kind = 'refund' then -tokens else tokens end) n from core.ai_use where account_id = v and at >= d at time zone 'Asia/Kolkata' and at < (d + interval '1 day') at time zone 'Asia/Kolkata') t on true),
    'uses', coalesce((select jsonb_agg(to_jsonb(l) order by l.at desc, l.id desc) from (select id, at, kind, feature, tokens, free_tokens, seconds, paise, balance_after, by_name from core.ai_use where account_id = v and kind <> 'recharge' order by at desc, id desc limit 60) l), '[]'::jsonb),
    'recharges', coalesce((select jsonb_agg(to_jsonb(l) order by l.at desc, l.id desc) from (select id, at, paise, balance_after, ref, by_name from core.ai_use where account_id = v and kind = 'recharge' order by at desc, id desc limit 100) l), '[]'::jsonb),
    'waiting', (select jsonb_build_object('at', at, 'paise', paise, 'by_name', by_name) from core.ai_ask where account_id = v and kind = 'recharge' and status = 'open'));
end $$;
revoke all on function adm.ai_statement(uuid) from public, anon;
grant execute on function adm.ai_statement(uuid) to authenticated, service_role;
notify pgrst, 'reload schema';
