-- =============================================================================
-- 1023 Owner dashboard (company console). Owner, 16 Dec 2026. Owner and Admin only (new permission owner.dash).
--
-- One call, for a period (default: this financial year so far):
--   funnel      leads made in the period by where they stand now; quotes (latest revision) by status; won / lost and why lost
--   revenue     invoiced, collected (cleared, with TDS), waiting to clear now (cheques and DDs apart), outstanding and overdue;
--               the last 6 months invoiced vs collected
--   renewals    contracts ending in the next 90 days (1021)
--   at risk     the latest customer-health at-risk list (1022)
--   team        per person: console actions, leads made, deals won, quotes sent, payments recorded, ticket replies,
--               onboarding tasks done, last active (from the activity log and the records themselves)
-- Reads only. Self-test: scripts/test-1023.sql. Idempotent.
-- =============================================================================
begin;

insert into console.role_perm (role, perm) values ('owner', 'owner.dash'), ('admin', 'owner.dash') on conflict do nothing;

create or replace function core.console_owner_dashboard(p_email text, p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_to date := coalesce(p_to, current_date);
  v_from date := coalesce(p_from, make_date(case when extract(month from current_date) >= 4 then extract(year from current_date)::int else extract(year from current_date)::int - 1 end, 4, 1));
begin
  if not console._has(p_email, 'owner.dash') then return jsonb_build_object('error', 'Only an Owner or Admin sees the owner dashboard.'); end if;
  if v_from > v_to then return jsonb_build_object('error', 'The period starts after it ends.'); end if;
  return jsonb_build_object('ok', true, 'from', v_from, 'to', v_to,
    'funnel', (select jsonb_build_object(
        'leads', count(*), 'new', count(*) filter (where l.status = 'new'), 'contacted', count(*) filter (where l.status = 'contacted'),
        'demo_done', count(*) filter (where l.status = 'demo_done'), 'quote_sent', count(*) filter (where l.status = 'quote_sent'),
        'won', count(*) filter (where l.status = 'won'), 'lost', count(*) filter (where l.status = 'lost'),
        'quoted', count(*) filter (where exists (select 1 from sales.quote q where q.lead_id = l.id)),
        'lost_reasons', coalesce((select jsonb_agg(jsonb_build_object('reason', x.r, 'n', x.n) order by x.n desc) from (
            select coalesce(nullif(btrim(l2.lost_reason), ''), 'No reason given') r, count(*) n from sales.lead l2
             where l2.status = 'lost' and l2.created_at::date between v_from and v_to group by 1 order by 2 desc limit 5) x), '[]'::jsonb))
        from sales.lead l where l.created_at::date between v_from and v_to),
    'quotes', (select jsonb_build_object('total', count(*), 'value', coalesce(sum(q.total), 0),
        'sent', count(*) filter (where q.status in ('sent', 'viewed', 'changes_requested')), 'accepted', count(*) filter (where q.status = 'accepted'),
        'accepted_value', coalesce(sum(q.total) filter (where q.status = 'accepted'), 0),
        'lost', count(*) filter (where q.status in ('lost', 'declined', 'expired')), 'draft', count(*) filter (where q.status in ('draft', 'awaiting_approval')))
        from sales.quote q where q.created_at::date between v_from and v_to and q.revision = (select max(x.revision) from sales.quote x where x.number = q.number)),
    'revenue', jsonb_build_object(
        'invoiced', (select coalesce(sum(i.total + i.charges), 0) from billing.invoice i where i.status <> 'cancelled' and i.issue_date between v_from and v_to),
        'collected', (select coalesce(sum(p.amount + p.tds), 0) from billing.payment p where p.status = 'cleared' and coalesce(p.cleared_on, p.decided_at::date, p.recorded_at::date) between v_from and v_to),
        'pending', (select coalesce(sum(p.amount + p.tds), 0) from billing.payment p where p.status in ('received', 'deposited', 'submitted')),
        'pending_cheques', (select coalesce(sum(p.amount + p.tds), 0) from billing.payment p where p.status in ('received', 'deposited') and p.method in ('cheque', 'dd')),
        'cheques_count', (select count(*) from billing.payment p where p.status in ('received', 'deposited') and p.method in ('cheque', 'dd')),
        'outstanding', (select coalesce(sum(greatest(0, (billing._money(i.id)->>'outstanding')::numeric)), 0) from billing.invoice i where i.status = 'open'),
        'overdue', (select coalesce(sum(greatest(0, (billing._money(i.id)->>'outstanding')::numeric)), 0) from billing.invoice i where i.status = 'open' and i.due_date < current_date),
        'months', (select jsonb_agg(jsonb_build_object('month', to_char(m, 'YYYY-MM'),
              'invoiced', (select coalesce(sum(i.total + i.charges), 0) from billing.invoice i where i.status <> 'cancelled' and date_trunc('month', i.issue_date) = m),
              'collected', (select coalesce(sum(p.amount + p.tds), 0) from billing.payment p where p.status = 'cleared'
                              and date_trunc('month', coalesce(p.cleared_on, p.decided_at::date, p.recorded_at::date)) = m)) order by m)
            from generate_series(date_trunc('month', current_date) - interval '5 months', date_trunc('month', current_date), interval '1 month') m)),
    'customers', (select jsonb_build_object('total', count(*), 'live', count(*) filter (where c.live_at is not null), 'restricted', count(*) filter (where c.restricted),
        'won_in_period', count(*) filter (where c.created_at::date between v_from and v_to)) from billing.customer c),
    'renewals', coalesce((select jsonb_agg(x order by x->>'renewal_on') from (
        select jsonb_build_object('customer_id', c.id, 'customer', c.name, 'renewal_on', (k->>'renewal_on')::date, 'days', (k->>'renewal_on')::date - current_date,
                 'value', (select round((e->>'amount')::numeric) from jsonb_array_elements(k->'yearly') e order by (e->>'year')::int desc limit 1)) x
          from billing.customer c, lateral (select billing._contract(c) k) kk
         where (k->>'renewal_on')::date between current_date and current_date + 90) t), '[]'::jsonb),
    'at_risk', coalesce((select jsonb_agg(jsonb_build_object('kind', h.unit_kind, 'id', h.unit_id, 'name', h.name, 'score', h.score, 'reasons', to_jsonb(h.reasons)) order by h.score)
        from console.health_snapshot h where h.day = (select max(day) from console.health_snapshot) and h.at_risk), '[]'::jsonb),
    'health_day', (select max(day) from console.health_snapshot),
    'team', coalesce((select jsonb_agg(t.x order by (t.x->>'actions')::int desc) from (
        select jsonb_build_object('id', m.id, 'name', m.full_name, 'email', m.email, 'roles', to_jsonb(console._roles(m.email)), 'last_seen', m.last_seen_at,
          'actions', (select count(*) from console.activity a where a.actor_email = m.email and a.ok and a.at::date between v_from and v_to),
          'leads', (select count(*) from sales.lead l where l.created_by = m.email and l.created_at::date between v_from and v_to),
          'leads_owned', (select count(*) from sales.lead l where m.officer_id is not null and l.owner_officer_id = m.officer_id and l.status not in ('won', 'lost')),
          'won', (select count(*) from billing.customer c join sales.lead l on l.id = c.lead_id
                   where m.officer_id is not null and l.owner_officer_id = m.officer_id and c.created_at::date between v_from and v_to),
          'won_value', (select coalesce(sum(q.total), 0) from billing.customer c join sales.lead l on l.id = c.lead_id join sales.quote q on q.id = c.quote_id
                   where m.officer_id is not null and l.owner_officer_id = m.officer_id and c.created_at::date between v_from and v_to),
          'quotes_sent', (select count(*) from sales.quote q where q.created_by = m.email and q.sent_at::date between v_from and v_to),
          'payments', (select count(*) from billing.payment p where p.recorded_by = m.email and p.recorded_at::date between v_from and v_to),
          'ticket_replies', (select count(*) from console.activity a where a.actor_email = m.email and a.area = 'tickets' and a.action = 'replied' and a.at::date between v_from and v_to),
          'onboarding_done', (select count(*) from console.onboarding_task ot where ot.done_by = m.email and ot.done_at::date between v_from and v_to)) x
          from console.member m where m.status = 'active') t), '[]'::jsonb));
end $$;

revoke all on function core.console_owner_dashboard(text, date, date) from public, anon, authenticated;
grant execute on function core.console_owner_dashboard(text, date, date) to service_role;

notify pgrst, 'reload schema';
commit;
