-- 0860 Finance Basic, part 1 (fee-merge-plan.md section 3, items 1-4; owner decisions D1, D2 and the position-account rule, 7 Dec 2026).
--
-- Every CampusTwin institution gets Eternity Finance Basic free: fees, receipts, concessions, scholarships and the gateway, and NO
-- accounting books (D1). Full Finance (books) is a paid upgrade in the same app, without moving data (0861: fin.fee_books_start).
--
--   core.plan finance/fin_basic   price 0, features books false, fees / scholarships / gateway true. Every other Finance plan gets
--                                 books true here, so no paying or trial customer loses its books (0861 refuses postings only where a
--                                 plan says books = false).
--   core.subscription.included_with  'campustwin' on a Basic subscription: never invoiced (fin._raise_invoice and fin.console_raise_all
--                                 skip it). Moving a subscription onto fin_basic by an update is refused; moving off it (the upgrade)
--                                 clears included_with, so the paid plan is billed from then on.
--   core.plan_has(org, product, feature)  true when the org's live plan of that product has the feature (features.<f> = true or
--                                 <f> listed in features.modules); false otherwise.
--   fin.basic_org                 the organisations that run Finance Basic, and (0861) when and how their books started.
--   core.ensure_basic_subscriptions(org)  gives one CampusTwin institution (a standalone school's organisation or a university's) its
--                                 Finance Basic. Rules, in order:
--                                 1. not an active CampusTwin customer: nothing.
--                                 2. the institution account already keeps Eternity Finance (any live Finance subscription that is not
--                                    Basic, one set of books or several): NOTHING is created; the campuses already reach those books
--                                    through core.link_fin_org / Finance > Settings > Linked postings (never a second Finance org, which
--                                    would break core.link_fin_org's single-org routing).
--                                 3. this organisation had Finance of its own before (any Finance subscription row that is not Basic, or
--                                    Finance settings / accounts): nothing automatic; the owner decides.
--                                 4. a university set to one Finance org per campus (D2, core.fin_layout): one Basic organisation per
--                                    campus (child of the university's organisation, same account), each campus routed to its own.
--                                 5. otherwise (standalone school, trust school, university as one): Basic on the institution's own
--                                    organisation, every campus of it routed there.
--                                 Each Basic org gets fee settings and office access (below). Campus-wise heads and receipt prefixes work
--                                 in both layouts (0861: fin.fee_receipt_series per campus).
--   core.set_finance_layout(university, per_campus)  the per-university switch (D2) both ways. Refused while the current Basic books hold
--                                 fee records (moving fees between books is not automatic) or when the account keeps paid Finance.
--   Office access (position accounts): office products are used through the institution's position logins (accounts@, cashier@,
--                                 registrar@...). In CampusTwin such a login is a staff record; its access follows its role and
--                                 positions, never the person. core.fin_basic_grant_office(fin_org) gives the logins of the campuses a
--                                 Basic org serves: a 'finance_head' position -> finance_head; staff role office -> accountant, or
--                                 cashier when the school marked it "collects only" (fees.fee_cashier); principal, management, or a
--                                 head / deputy head / governing position -> approver (D4). Teachers, transport, support, students,
--                                 guardians and applicants get nothing. Triggers on person_membership, staff (role) and staff_position
--                                 give new office logins access to an existing Basic org (only Basic orgs: a paying customer manages
--                                 its own Finance users). Access is only added here; taking it away stays in Finance > Users.
--   Automatic provisioning: the school / university sync (next to core.ensure_campustwin_subscription) and an after-insert trigger on
--                                 public.school call core.ensure_basic_subscriptions, but ONLY while core.fin_basic_config.auto_provision
--                                 is on. It ships OFF: rolling Basic out (and the one backfill, core.fin_basic_backfill, run in batches
--                                 by the owner) is a decision for the rollout, after 0861 has run for Finance customers (plan section 6).
--                                 A failure there never stops a school from being created (a warning is raised instead).
--   core.release_org              a Basic subscription does not count as "another product"; an organisation whose Basic books hold fee
--                                 records is kept (subscriptions end) instead of being deleted with its last school.
-- No data is created by this migration (no backfill runs here). Self-test: scripts/test-0860.sql.
-- Needs 0053, 0137, 0325, 0560, 0580, 0648. Idempotent.
begin;

create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;                       -- already patched
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  execute replace(d, p_find, p_repl);
end $$;

-- ------------------------------------------------------------ 1. plans and subscriptions
alter table core.subscription add column if not exists included_with text;
alter table core.subscription drop constraint if exists subscription_included_with_check;
alter table core.subscription add constraint subscription_included_with_check check (included_with is null or included_with = 'campustwin');

-- paying and trial customers keep their books: every Finance plan but Basic says so explicitly
update core.plan set features = features || '{"books": true}'::jsonb
 where product_code = 'finance' and code <> 'fin_basic' and not (features ? 'books');

insert into core.plan (product_code, code, name, price_paise, period, features)
values ('finance', 'fin_basic', 'Finance Basic', 0, 'year',
        '{"books": false, "fees": true, "scholarships": true, "gateway": true, "included_users": 1000000, "extra_user_paise": 0,
          "modules": ["fees", "scholarships", "gateway"], "included_with": "campustwin"}'::jsonb)
on conflict (product_code, code) do update set price_paise = 0, features = excluded.features, name = excluded.name;

create or replace function core.plan_has(p_org uuid, p_product text, p_feature text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select coalesce((p.features ->> p_feature) = 'true', false) or coalesce((p.features -> 'modules') ? p_feature, false)
      from core.subscription s join core.plan p on p.id = s.plan_id
     where s.org_id = p_org and s.product_code = p_product and s.status in ('trial', 'active', 'past_due', 'paused')
     order by s.started_at desc limit 1), false)
$$;

-- The plan allows books unless the org's live Finance plan says books = false (an org with no plan keeps today's behaviour).
create or replace function fin.plan_books(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from core.subscription s join core.plan p on p.id = s.plan_id
                      where s.org_id = p_org and s.product_code = 'finance' and s.status in ('trial', 'active', 'past_due', 'paused')
                        and p.features ->> 'books' = 'false')
$$;

-- Basic is never chosen as a plan; leaving it (the upgrade) starts billing.
create or replace function core.subscription_basic_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_basic uuid;
begin
  if new.product_code <> 'finance' then return new; end if;
  select id into v_basic from core.plan where product_code = 'finance' and code = 'fin_basic';
  if tg_op = 'INSERT' then
    if new.plan_id = v_basic then new.included_with := 'campustwin'; end if;
    return new;
  end if;
  if new.plan_id is distinct from old.plan_id then
    if new.plan_id = v_basic then
      raise exception 'Finance Basic comes free with CampusTwin; it cannot be chosen as a plan';
    end if;
    if old.plan_id = v_basic then new.included_with := null; end if;
  end if;
  return new;
end $$;
drop trigger if exists subscription_basic_guard on core.subscription;
create trigger subscription_basic_guard before insert or update on core.subscription
  for each row execute function core.subscription_basic_guard();

-- never invoiced
select pg_temp._patch('fin._raise_invoice(uuid, date)',
  E'  if s.id is null then raise exception ''Not an active Finance customer''; end if;\n',
  E'  if s.id is null then raise exception ''Not an active Finance customer''; end if;\n  if s.included_with is not null then return null; end if;   -- Finance Basic comes with CampusTwin: never billed (0860)\n');
select pg_temp._patch('fin.console_raise_all(date)',
  $a$where s.product_code = 'finance' and s.status in ('active', 'past_due', 'trial')$a$,
  $a$where s.product_code = 'finance' and s.status in ('active', 'past_due', 'trial') and s.included_with is null$a$);

-- ------------------------------------------------------------ 2. state tables
create table if not exists fin.basic_org (
  org_id               uuid primary key references core.organisation(id) on delete cascade,
  since                timestamptz not null default now(),
  books_started_on     date,                 -- 0861 fin.fee_books_start: the books run from this date
  books_start_account  bigint,               -- the account the brought-forward balances were set against
  books_start_vouchers bigint[],
  books_started_by     uuid,
  books_started_at     timestamptz
);
alter table fin.basic_org enable row level security;
drop policy if exists basic_org_read on fin.basic_org;
create policy basic_org_read on fin.basic_org for select to authenticated using (fin.has_role(org_id, 'viewer'));
revoke all on fin.basic_org from public, anon, authenticated;
grant select on fin.basic_org to authenticated;
grant all on fin.basic_org to service_role;
select fin.audit_attach('fin.basic_org');
do $$ begin
  if to_regprocedure('fin.attach_write_guard(regclass)') is not null then perform fin.attach_write_guard('fin.basic_org'); end if;
end $$;

-- the automatic switch (ships off) and what the backfill has looked at
create table if not exists core.fin_basic_config (
  id             boolean primary key default true check (id),
  auto_provision boolean not null default false,
  updated_at     timestamptz not null default now()
);
insert into core.fin_basic_config (id) values (true) on conflict (id) do nothing;

-- D2: no row = the whole university keeps one Finance org
create table if not exists core.fin_layout (
  university_id bigint primary key references public.university(id) on delete cascade,
  per_campus    boolean not null default false,
  set_by        uuid,
  set_at        timestamptz not null default now()
);
-- per-campus Basic organisations (kept when the switch goes back, reused when it comes again)
create table if not exists core.fin_basic_campus (
  school_id bigint primary key references public.school(id) on delete cascade,
  org_id    uuid not null references core.organisation(id) on delete cascade
);
create index if not exists fin_basic_campus_org on core.fin_basic_campus (org_id);
create table if not exists core.fin_basic_seen (
  org_id uuid primary key references core.organisation(id) on delete cascade,
  at     timestamptz not null default now(),
  result jsonb
);
do $$ declare t text; begin
  foreach t in array array['fin_basic_config', 'fin_layout', 'fin_basic_campus', 'fin_basic_seen'] loop
    execute format('alter table core.%I enable row level security', t);
    execute format('revoke all on core.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on core.%I to service_role', t);
  end loop;
end $$;

-- ------------------------------------------------------------ 3. provisioning
create or replace function core.fin_basic_auto() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select auto_provision from core.fin_basic_config where id), false)
$$;

-- live Basic subscription on this org?
create or replace function core.fin_is_basic(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from core.subscription s where s.org_id = p_org and s.product_code = 'finance'
                  and s.status in ('trial', 'active', 'past_due', 'paused') and s.included_with = 'campustwin')
$$;

-- The Basic org that serves a campus, or null (only Basic: paying customers manage their own Finance users).
create or replace function core.fin_basic_org_of_school(p_school bigint) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select m.org_id from core.fin_basic_campus m where m.school_id = p_school and core.fin_is_basic(m.org_id)),
    (select s.org_id from public.school s where s.id = p_school and core.fin_is_basic(s.org_id)))
$$;

-- Subscription, Basic marker and fee settings of one Basic org. Safe to run again.
create or replace function core._fin_basic_provision(p_fin uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_plan uuid;
begin
  select id into v_plan from core.plan where product_code = 'finance' and code = 'fin_basic';
  if not exists (select 1 from core.subscription s where s.org_id = p_fin and s.product_code = 'finance'
                  and s.status in ('trial', 'active', 'past_due', 'paused')) then
    insert into core.subscription (org_id, product_code, plan_id, status, included_with, notes)
    values (p_fin, 'finance', v_plan, 'active', 'campustwin', 'Finance Basic, included with CampusTwin');
  end if;
  insert into fin.basic_org (org_id) values (p_fin) on conflict (org_id) do nothing;
  insert into fin.fee_settings (org_id, receipt_title) values (p_fin, 'Fee receipt') on conflict (org_id) do nothing;
end $$;

-- Office logins of the campuses this Basic org serves get their Finance roles (D4), membership and the Finance product.
create or replace function core.fin_basic_grant_office(p_fin uuid, p_user uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not core.fin_is_basic(p_fin) then return 0; end if;
  with campuses as (
    select substr(r.source_ref, 8)::bigint sid from core.link_fin_route r
     where r.org_id = p_fin and r.account_id = core.account_of_org(p_fin) and r.source_ref like 'school:%'),
  people as (
    select pm.user_id, st.role::text srole,
           exists (select 1 from public.staff_position sp join public.position_title t on t.id = sp.title_id
                    where sp.staff_id = st.id and t.active and t.access_type = 'finance_head'
                      and sp.starts_on <= current_date and (sp.ends_on is null or sp.ends_on >= current_date)) fh,
           exists (select 1 from public.staff_position sp join public.position_title t on t.id = sp.title_id
                    where sp.staff_id = st.id and t.active and t.access_type in ('governing', 'head', 'deputy_head')
                      and sp.starts_on <= current_date and (sp.ends_on is null or sp.ends_on >= current_date)) top,
           exists (select 1 from fees.fee_cashier c where c.school_id = pm.school_id and c.staff_id = st.id) counter_only
      from public.person_membership pm
      join public.staff st on st.id = pm.staff_id
     where pm.role = 'staff' and pm.school_id in (select sid from campuses) and st.left_on is null
       and (p_user is null or pm.user_id = p_user)),
  wanted as (
    select user_id, 'finance_head'::text r from people where fh
    union select user_id, 'approver' from people where srole in ('principal', 'management') or top
    union select user_id, 'accountant' from people where srole = 'office' and not counter_only
    union select user_id, 'cashier' from people where srole = 'office' and counter_only),
  ins as (insert into fin.role_grant (org_id, user_id, role) select p_fin, w.user_id, w.r from wanted w on conflict do nothing returning 1)
  select count(*) into n from ins;
  insert into core.membership (org_id, user_id)
  select distinct p_fin, g.user_id from fin.role_grant g where g.org_id = p_fin and (p_user is null or g.user_id = p_user)
  on conflict (org_id, user_id) do nothing;
  insert into core.product_access (membership_id, product_code)
  select m.id, 'finance' from core.membership m
   where m.org_id = p_fin and (p_user is null or m.user_id = p_user)
     and exists (select 1 from fin.role_grant g where g.org_id = p_fin and g.user_id = m.user_id)
  on conflict do nothing;
  return n;
end $$;

-- route a campus to a Finance org (never moves an existing route)
create or replace function core._fin_basic_route(p_school bigint, p_fin uuid) returns void
language sql security definer set search_path = '' as $$
  insert into core.link_fin_route (account_id, source_ref, org_id)
  values (core.account_of_org(p_fin), 'school:' || p_school, p_fin)
  on conflict (account_id, source_ref) do nothing
$$;

-- The Basic org of one campus of a university in per-campus mode (made once, reused).
create or replace function core._fin_basic_campus_org(p_school bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid; u core.organisation; v_name text;
begin
  select m.org_id into v from core.fin_basic_campus m join core.organisation o on o.id = m.org_id where m.school_id = p_school;
  if v is null then
    select o.* into u from public.school s join core.organisation o on o.id = s.org_id where s.id = p_school;
    select s.name into v_name from public.school s where s.id = p_school;
    insert into core.organisation (name, kind, parent_id, account_id, state, status)
    values (left(coalesce(v_name, u.name), 200), u.kind, u.id, u.account_id, u.state, 'active') returning id into v;
    insert into core.fin_basic_campus (school_id, org_id) values (p_school, v)
    on conflict (school_id) do update set org_id = excluded.org_id;
  end if;
  perform core._fin_basic_provision(v);
  perform core._fin_basic_route(p_school, v);
  perform core.fin_basic_grant_office(v);
  return v;
end $$;

create or replace function core.ensure_basic_subscriptions(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o core.organisation; v_uni bigint; v_ids uuid[]; c record;
begin
  select * into o from core.organisation where id = p_org;
  if o.id is null or o.status <> 'active'
     or not exists (select 1 from core.subscription s where s.org_id = p_org and s.product_code = 'campustwin' and core.sub_live(s.status)) then
    return jsonb_build_object('action', 'skipped', 'reason', 'not a CampusTwin customer');
  end if;
  -- the account already keeps Eternity Finance: those books serve the campuses (never a second Finance org)
  select array_agg(distinct s.org_id) into v_ids
    from core.subscription s join core.organisation x on x.id = s.org_id
   where x.account_id = o.account_id and x.status = 'active' and s.product_code = 'finance'
     and s.status in ('trial', 'active', 'past_due', 'paused') and s.included_with is null;
  if v_ids is not null then return jsonb_build_object('action', 'existing', 'orgs', to_jsonb(v_ids)); end if;
  -- this organisation had Finance of its own before: the owner decides
  if exists (select 1 from core.subscription s where s.org_id = p_org and s.product_code = 'finance' and s.included_with is null)
     or exists (select 1 from fin.settings x where x.org_id = p_org) or exists (select 1 from fin.account x where x.org_id = p_org) then
    return jsonb_build_object('action', 'skipped', 'reason', 'had Finance before');
  end if;

  select u.id into v_uni from public.university u where u.org_id = p_org;
  if v_uni is not null and coalesce((select l.per_campus from core.fin_layout l where l.university_id = v_uni), false) then
    v_ids := '{}';
    for c in select s.id from public.school s where s.university_id = v_uni and coalesce(s.status, 'active') <> 'deleted' order by s.id loop
      v_ids := v_ids || core._fin_basic_campus_org(c.id);
    end loop;
    return jsonb_build_object('action', 'per_campus', 'orgs', to_jsonb(v_ids));
  end if;

  perform core._fin_basic_provision(p_org);
  for c in select s.id from public.school s where s.org_id = p_org and coalesce(s.status, 'active') <> 'deleted' loop
    perform core._fin_basic_route(c.id, p_org);
  end loop;
  perform core.fin_basic_grant_office(p_org);
  return jsonb_build_object('action', 'basic', 'orgs', jsonb_build_array(p_org));
end $$;

-- D2 switch, both ways. Service role (console / CampusTwin settings) only.
create or replace function core.set_finance_layout(p_university bigint, p_per_campus boolean, p_by uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u public.university; o core.organisation; v_old uuid[]; v_now boolean;
begin
  select * into u from public.university where id = p_university;
  if u.id is null or u.org_id is null then raise exception 'University not found'; end if;
  if p_per_campus is null then raise exception 'Choose one Finance org for the university or one per campus'; end if;
  select * into o from core.organisation where id = u.org_id;
  if exists (select 1 from core.subscription s join core.organisation x on x.id = s.org_id
              where x.account_id = o.account_id and s.product_code = 'finance' and s.status in ('trial', 'active', 'past_due', 'paused')
                and s.included_with is null) then
    raise exception 'This university keeps paid Eternity Finance books; which books receive each campus is set in Finance > Settings > Linked postings';
  end if;
  v_now := coalesce((select l.per_campus from core.fin_layout l where l.university_id = p_university), false);
  if v_now = p_per_campus then return core.ensure_basic_subscriptions(u.org_id); end if;
  -- the Basic books in use now
  if v_now then
    select coalesce(array_agg(m.org_id), '{}') into v_old from core.fin_basic_campus m join public.school s on s.id = m.school_id
     where s.university_id = p_university and core.fin_is_basic(m.org_id);
  else
    v_old := case when core.fin_is_basic(u.org_id) then array[u.org_id] else '{}'::uuid[] end;
  end if;
  if exists (select 1 from fin.payer x where x.org_id = any (v_old)) or exists (select 1 from fin.fee_head x where x.org_id = any (v_old))
     or exists (select 1 from fin.fee_receipt x where x.org_id = any (v_old)) then
    raise exception 'Fees are already kept in Finance for this university. Moving them between one set of books and one per campus is not automatic; ask Eternity support';
  end if;
  update core.subscription set status = 'cancelled', cancelled_at = now()
   where org_id = any (v_old) and product_code = 'finance' and included_with = 'campustwin' and status in ('trial', 'active', 'past_due', 'paused');
  delete from core.link_fin_route r where r.account_id = o.account_id and r.org_id = any (v_old) and r.source_ref like 'school:%';
  insert into core.fin_layout (university_id, per_campus, set_by, set_at) values (p_university, p_per_campus, p_by, now())
  on conflict (university_id) do update set per_campus = excluded.per_campus, set_by = excluded.set_by, set_at = now();
  return core.ensure_basic_subscriptions(u.org_id);
end $$;

-- The one backfill (owner runs it in batches; never in a migration): CampusTwin institutions not looked at yet.
create or replace function core.fin_basic_backfill(p_limit integer default 200) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; j jsonb; v_n int := 0; v_basic int := 0; v_existing int := 0; v_per int := 0; v_skipped int := 0; v_err int := 0;
begin
  for r in select o.id from core.organisation o
            where o.status = 'active'
              and exists (select 1 from core.subscription s where s.org_id = o.id and s.product_code = 'campustwin' and core.sub_live(s.status))
              and (exists (select 1 from public.school s where s.org_id = o.id) or exists (select 1 from public.university u where u.org_id = o.id))
              and not exists (select 1 from core.fin_basic_seen x where x.org_id = o.id)
            order by o.created_at, o.id limit greatest(1, least(coalesce(p_limit, 200), 2000)) loop
    begin
      j := core.ensure_basic_subscriptions(r.id);
    exception when others then
      j := jsonb_build_object('action', 'error', 'reason', left(sqlerrm, 300));   -- delete its core.fin_basic_seen row to try again
    end;
    insert into core.fin_basic_seen (org_id, result) values (r.id, j) on conflict (org_id) do update set at = now(), result = excluded.result;
    v_n := v_n + 1;
    case j ->> 'action' when 'basic' then v_basic := v_basic + 1; when 'existing' then v_existing := v_existing + 1;
                        when 'per_campus' then v_per := v_per + 1; when 'error' then v_err := v_err + 1; else v_skipped := v_skipped + 1; end case;
  end loop;
  return jsonb_build_object('looked_at', v_n, 'basic', v_basic, 'existing_finance', v_existing, 'per_campus', v_per, 'skipped', v_skipped, 'errors', v_err,
                            'left', (select count(*) from core.organisation o where o.status = 'active'
                                       and exists (select 1 from core.subscription s where s.org_id = o.id and s.product_code = 'campustwin' and core.sub_live(s.status))
                                       and (exists (select 1 from public.school s where s.org_id = o.id) or exists (select 1 from public.university u where u.org_id = o.id))
                                       and not exists (select 1 from core.fin_basic_seen x where x.org_id = o.id)));
end $$;

-- ------------------------------------------------------------ 4. automatic calls (only while auto_provision is on)
create or replace function core._fin_basic_on_sync(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_org is null or not core.fin_basic_auto() then return; end if;
  begin
    perform core.ensure_basic_subscriptions(p_org);
  exception when others then
    raise warning 'Finance Basic was not set up for organisation %: %', p_org, sqlerrm;
  end;
end $$;

select pg_temp._patch('core.school_sync()',
  E'    returning id into new.org_id;\n    perform core.ensure_campustwin_subscription(new.org_id);\n',
  E'    returning id into new.org_id;\n    perform core.ensure_campustwin_subscription(new.org_id);\n    perform core._fin_basic_on_sync(new.org_id);   -- Finance Basic (0860)\n');
select pg_temp._patch('core.university_sync()',
  E'    returning id into new.org_id;\n    perform core.ensure_campustwin_subscription(new.org_id);\n',
  E'    returning id into new.org_id;\n    perform core.ensure_campustwin_subscription(new.org_id);\n    perform core._fin_basic_on_sync(new.org_id);   -- Finance Basic (0860)\n');

-- after the school row exists: its own route, and a new campus of a per-campus university gets its Basic org
create or replace function core._fin_basic_school_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform core._fin_basic_on_sync(new.org_id);
  return null;
end $$;
drop trigger if exists school_fin_basic on public.school;
create trigger school_fin_basic after insert or update of university_id, org_id on public.school
  for each row execute function core._fin_basic_school_trg();

-- new office logins (and changed roles or positions) get access to the Basic org of their campus
create or replace function core._fin_basic_staff_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_school bigint; v_user uuid; v_fin uuid;
begin
  if tg_table_name = 'person_membership' then
    v_school := new.school_id; v_user := new.user_id;
  else
    select pm.school_id, pm.user_id into v_school, v_user from public.person_membership pm
     where pm.staff_id = (to_jsonb(new) ->> case when tg_table_name = 'staff' then 'id' else 'staff_id' end)::bigint limit 1;
  end if;
  if v_user is null then return null; end if;
  v_fin := core.fin_basic_org_of_school(v_school);
  if v_fin is null then return null; end if;
  begin
    perform core.fin_basic_grant_office(v_fin, v_user);
  exception when others then
    raise warning 'Finance Basic access was not given to a new office login: %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists membership_fin_basic on public.person_membership;
create trigger membership_fin_basic after insert or update of staff_id on public.person_membership
  for each row when (new.role = 'staff') execute function core._fin_basic_staff_trg();
drop trigger if exists staff_fin_basic on public.staff;
create trigger staff_fin_basic after update of role on public.staff
  for each row when (new.role is distinct from old.role) execute function core._fin_basic_staff_trg();
drop trigger if exists staff_position_fin_basic on public.staff_position;
create trigger staff_position_fin_basic after insert or update of title_id, starts_on, ends_on on public.staff_position
  for each row execute function core._fin_basic_staff_trg();

-- ------------------------------------------------------------ 5. last school leaves
create or replace function core.release_org(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_org is null
     or exists (select 1 from public.school s where s.org_id = p_org)
     or exists (select 1 from public.university u where u.org_id = p_org) then
    return;
  end if;
  if exists (select 1 from core.subscription s where s.org_id = p_org and s.product_code <> 'campustwin' and s.included_with is null) then
    update core.subscription
       set status = 'cancelled', cancelled_at = now()
     where org_id = p_org and (product_code = 'campustwin' or included_with is not null)
       and status in ('trial', 'active', 'past_due', 'paused');
  elsif exists (select 1 from core.subscription s where s.org_id = p_org and s.product_code = 'campustwin') then
    if exists (select 1 from fin.payer x where x.org_id = p_org) or exists (select 1 from fin.fee_receipt x where x.org_id = p_org) then
      -- Finance Basic holds fee records: they are kept, only the subscriptions end
      update core.subscription
         set status = 'cancelled', cancelled_at = now()
       where org_id = p_org and (product_code = 'campustwin' or included_with is not null)
         and status in ('trial', 'active', 'past_due', 'paused');
    else
      delete from core.organisation where id = p_org;
    end if;
  end if;
end $$;

-- ------------------------------------------------------------ grants
revoke all on function core.plan_has(uuid, text, text), core.subscription_basic_guard(), core.fin_basic_auto(), core.fin_is_basic(uuid),
  core.fin_basic_org_of_school(bigint), core._fin_basic_provision(uuid), core.fin_basic_grant_office(uuid, uuid), core._fin_basic_route(bigint, uuid),
  core._fin_basic_campus_org(bigint), core.ensure_basic_subscriptions(uuid), core.set_finance_layout(bigint, boolean, uuid),
  core.fin_basic_backfill(integer), core._fin_basic_on_sync(uuid), core._fin_basic_school_trg(), core._fin_basic_staff_trg()
  from public, anon, authenticated;
grant execute on function core.plan_has(uuid, text, text), core.fin_is_basic(uuid), core.fin_basic_org_of_school(bigint),
  core.ensure_basic_subscriptions(uuid), core.set_finance_layout(bigint, boolean, uuid), core.fin_basic_backfill(integer),
  core.fin_basic_grant_office(uuid, uuid) to service_role;
revoke all on function fin.plan_books(uuid) from public, anon;
grant execute on function fin.plan_books(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
