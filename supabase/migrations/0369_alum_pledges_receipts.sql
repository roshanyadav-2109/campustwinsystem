-- Eternity Alumni, package D (giving), part 2: public campaign pages, recognition tiers, team fundraising,
-- pledges with instalments, the donor-PAN lock, receipts for donors, 80G statement, FCRA ledger,
-- year-end summaries, reconciliation. Depends on 0368. Idempotent.
--
-- Donor PAN, address and email are never selectable by any signed-in role: finance reads them
-- through alum.donation_detail (which writes the access log), a donor reads their own receipt
-- through alum.receipt_view. Donations are written only by alum.record_donation / alum.cancel_donation
-- and by the payment recorder, so every receipt number comes from the database rules.

begin;

-- ------------------------------------------------------------ campaigns (public page, story, deadline, tiers)
alter table alum.campaign add column if not exists slug              text check (slug is null or slug ~ '^[a-z0-9][a-z0-9-]{2,59}$');
alter table alum.campaign add column if not exists story             text check (story is null or char_length(story) <= 8000);
alter table alum.campaign add column if not exists deadline          date;
alter table alum.campaign add column if not exists matching_note     text check (matching_note is null or char_length(matching_note) <= 300);
alter table alum.campaign add column if not exists is_public         boolean not null default false;
alter table alum.campaign add column if not exists show_wall         boolean not null default true;
alter table alum.campaign add column if not exists suggested_amounts numeric(15,2)[] not null default '{500,1000,5000}' check (cardinality(suggested_amounts) <= 6);
alter table alum.campaign add column if not exists min_amount        numeric(15,2) not null default 100 check (min_amount >= 1);
create unique index if not exists campaign_slug on alum.campaign (slug) where slug is not null;

-- fundraising teams (a batch, a chapter or any group) and recognition tiers
create table if not exists alum.fund_team (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  campaign_id bigint not null,
  kind        text not null default 'custom' check (kind in ('batch', 'chapter', 'custom')),
  label       text not null check (char_length(btrim(label)) between 1 and 80),
  batch_year  smallint check (batch_year is null or batch_year between 1900 and 2100),
  chapter_id  bigint,
  goal        numeric(15,2) check (goal is null or goal > 0),
  created_at  timestamptz not null default now(),
  foreign key (org_id, campaign_id) references alum.campaign (org_id, id) on delete cascade,
  unique (org_id, id)
);
create index if not exists fund_team_campaign on alum.fund_team (org_id, campaign_id);

create table if not exists alum.donor_tier (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  campaign_id bigint,                          -- null = every campaign
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  min_total   numeric(15,2) not null check (min_total > 0),
  created_at  timestamptz not null default now(),
  foreign key (org_id, campaign_id) references alum.campaign (org_id, id) on delete cascade
);
create index if not exists donor_tier_org on alum.donor_tier (org_id, campaign_id);

alter table alum.donation add column if not exists team_id bigint references alum.fund_team(id) on delete set null;
alter table alum.donation add column if not exists pan_hint text generated always as
  (case when donor_pan is null then null else left(donor_pan, 2) || 'XXXXXX' || right(donor_pan, 2) end) stored;

-- ------------------------------------------------------------ pledges
create table if not exists alum.pledge (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  member_id   bigint,
  campaign_id bigint not null,
  donor_name  text not null check (char_length(btrim(donor_name)) between 1 and 150),
  donor_email text check (donor_email is null or donor_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  total       numeric(15,2) not null check (total >= 1),
  instalments integer not null default 1 check (instalments between 1 and 60),
  frequency   text not null default 'once' check (frequency in ('once', 'monthly', 'quarterly', 'yearly')),
  first_due   date not null,
  status      text not null default 'active' check (status in ('active', 'fulfilled', 'cancelled')),
  note        text check (note is null or char_length(note) <= 500),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  foreign key (org_id, campaign_id) references alum.campaign (org_id, id),
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete set null (member_id),
  unique (org_id, id)
);
create index if not exists pledge_org_status on alum.pledge (org_id, status);
create index if not exists pledge_member on alum.pledge (org_id, member_id);

create table if not exists alum.pledge_instalment (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  pledge_id   bigint not null,
  n           integer not null,
  due_on      date not null,
  amount      numeric(15,2) not null check (amount > 0),
  donation_id bigint references alum.donation(id) on delete set null,
  reminded_on date,
  foreign key (org_id, pledge_id) references alum.pledge (org_id, id) on delete cascade,
  unique (pledge_id, n)
);
create index if not exists pledge_inst_due on alum.pledge_instalment (org_id, due_on) where donation_id is null;

-- ------------------------------------------------------------ linking a donation to a team and an instalment
create or replace function alum._link_donation(p_donation bigint, p_meta jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update alum.donation d set team_id = t.id from alum.fund_team t
   where d.id = p_donation and t.id = nullif(p_meta ->> 'team_id', '')::bigint and t.org_id = d.org_id and t.campaign_id = d.campaign_id;
  update alum.pledge_instalment i set donation_id = p_donation from alum.donation d
   where d.id = p_donation and i.id = nullif(p_meta ->> 'instalment_id', '')::bigint and i.org_id = d.org_id and i.donation_id is null
     and exists (select 1 from alum.pledge pl where pl.id = i.pledge_id and pl.org_id = d.org_id and pl.campaign_id = d.campaign_id and pl.status = 'active');
  update alum.pledge pl set status = 'fulfilled'
   where pl.status = 'active' and pl.id in (select i.pledge_id from alum.pledge_instalment i where i.donation_id = p_donation)
     and not exists (select 1 from alum.pledge_instalment x where x.pledge_id = pl.id and x.donation_id is null);
end $$;

-- a cancelled or refunded donation opens its instalment again
create or replace function alum._donation_unlink() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    update alum.pledge_instalment set donation_id = null where donation_id = new.id;
    update alum.pledge pl set status = 'active' where pl.status = 'fulfilled' and pl.org_id = new.org_id
      and exists (select 1 from alum.pledge_instalment x where x.pledge_id = pl.id and x.donation_id is null);
  end if;
  return null;
end $$;
drop trigger if exists donation_unlink on alum.donation;
create trigger donation_unlink after update on alum.donation for each row execute function alum._donation_unlink();

-- ------------------------------------------------------------ recording by hand (finance) and cancelling
create or replace function alum.record_donation(p_org uuid, p_campaign bigint, p_member bigint, p_name text, p_email text, p_pan text, p_address text,
  p_citizenship text, p_amount numeric, p_mode text, p_reference text, p_donated_on date, p_anonymous boolean default false,
  p_instalment bigint default null, p_team bigint default null)
returns table (id bigint, receipt_number text, not_eligible_why text)
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_r text; v_w text;
begin
  if not alum._money(p_org) then raise exception 'Only the owner or finance role can record donations'; end if;
  if p_donated_on is null or p_donated_on > (now() at time zone 'Asia/Kolkata')::date or p_donated_on < date '2000-01-01' then raise exception 'Choose a date that is not in the future'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then raise exception 'Enter the amount in rupees and paise'; end if;
  insert into alum.donation (org_id, campaign_id, member_id, donor_name, donor_email, donor_pan, donor_address, donor_citizenship, amount, mode, reference, donated_on, anonymous)
  values (p_org, p_campaign, p_member, btrim(p_name), nullif(btrim(p_email), ''), nullif(btrim(p_pan), ''), nullif(btrim(p_address), ''),
          coalesce(nullif(p_citizenship, ''), 'indian'), p_amount, p_mode, nullif(btrim(p_reference), ''), p_donated_on, coalesce(p_anonymous, false))
  returning alum.donation.id, alum.donation.receipt_number, alum.donation.not_eligible_why into v_id, v_r, v_w;
  perform alum._link_donation(v_id, jsonb_build_object('instalment_id', p_instalment, 'team_id', p_team));
  return query select v_id, v_r, v_w;
end $$;

create or replace function alum.cancel_donation(p_org uuid, p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare d alum.donation;
begin
  if not alum._money(p_org) then raise exception 'Only the owner or finance role can cancel donations'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason for cancelling'; end if;
  select * into d from alum.donation x where x.id = p_id and x.org_id = p_org for update;
  if d.id is null then raise exception 'That donation was not found'; end if;
  if d.payment_id is not null and exists (select 1 from alum.payment p where p.id = d.payment_id and p.status = 'paid') then
    raise exception 'This donation was paid online. Refund it from your gateway dashboard; it is cancelled here automatically when the refund arrives';
  end if;
  update alum.donation set status = 'cancelled', cancel_reason = left(btrim(p_reason), 300) where id = p_id and status = 'recorded';
end $$;

-- ------------------------------------------------------------ donor details (PAN lock) and receipts
create or replace function alum.donation_detail(p_org uuid, p_id bigint)
returns table (donor_pan text, donor_address text, donor_email text)
language plpgsql security definer set search_path = '' as $$
begin
  if not alum._money(p_org) then return; end if;
  perform alum.log_access(p_org, 'reveal_pan', 'donation:' || p_id, null, 'Donation detail');
  return query select d.donor_pan, d.donor_address, d.donor_email from alum.donation d where d.id = p_id and d.org_id = p_org;
end $$;

-- A receipt as one document: for the donor, for finance (full) and for the office (without PAN and address).
create or replace function alum.receipt_view(p_org uuid, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d alum.donation; c alum.campaign; v_full boolean; v_own boolean; v_org text; v_ent jsonb;
begin
  select * into d from alum.donation x where x.id = p_id and x.org_id = p_org;
  if d.id is null then return null; end if;
  v_own := coalesce(d.member_id is not null and d.member_id = alum.my_member(p_org), false);
  v_full := coalesce(alum._money(p_org), false) or v_own;
  if not (v_full or alum._office(p_org)) then return null; end if;
  select * into c from alum.campaign x where x.id = d.campaign_id;
  select coalesce(st.display_name, o.name) into v_org from core.organisation o left join alum.settings st on st.org_id = o.id where o.id = p_org;
  v_ent := coalesce(d.receipt_entity, jsonb_build_object('name', v_org));
  if v_full and alum._money(p_org) then perform alum.log_access(p_org, 'receipt', 'donation:' || p_id, d.receipt_number, 'Receipt viewed'); end if;
  return jsonb_build_object(
    'id', d.id, 'receipt_number', d.receipt_number, 'status', d.status, 'eligible_80g', d.eligible_80g, 'not_eligible_why', d.not_eligible_why,
    'donated_on', d.donated_on, 'amount', d.amount, 'mode', d.mode, 'reference', d.reference, 'is_test', d.is_test,
    'donor_name', d.donor_name, 'donor_citizenship', d.donor_citizenship,
    'donor_pan', case when v_full then d.donor_pan else d.pan_hint end, 'donor_address', case when v_full then d.donor_address end,
    'cancel_reason', d.cancel_reason, 'receipt_void_reason', d.receipt_void_reason,
    'campaign', jsonb_build_object('title', c.title, 'fund_type', c.fund_type), 'entity', v_ent, 'org_name', v_org, 'full', v_full);
end $$;

-- ------------------------------------------------------------ pledges
create or replace function alum.create_pledge(p_org uuid, p_member bigint, p_campaign bigint, p_name text, p_email text, p_total numeric,
  p_instalments integer, p_frequency text, p_first_due date, p_note text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_member bigint; v_id bigint; v_n integer := greatest(coalesce(p_instalments, 1), 1); v_base numeric; v_step interval; v_name text := btrim(coalesce(p_name, ''));
begin
  if auth.uid() is null or alum.role(p_org) is null then raise exception 'Sign in to continue'; end if;
  if alum._office(p_org) then v_member := p_member;
  else v_member := alum.my_member(p_org); if v_member is null then raise exception 'Only verified alumni can pledge'; end if; end if;
  if not exists (select 1 from alum.campaign c where c.id = p_campaign and c.org_id = p_org and c.active) then raise exception 'This campaign is not open for giving'; end if;
  if p_total is null or p_total < 1 or p_total <> round(p_total, 2) then raise exception 'Enter the pledge amount in rupees'; end if;
  if p_frequency not in ('once', 'monthly', 'quarterly', 'yearly') then raise exception 'Choose how often'; end if;
  if p_frequency = 'once' then v_n := 1; end if;
  if v_n > 60 or p_total / v_n < 1 then raise exception 'Too many instalments for this amount'; end if;
  if p_first_due is null or p_first_due < (now() at time zone 'Asia/Kolkata')::date - 1 then raise exception 'Choose a first due date that is not in the past'; end if;
  if v_member is not null and v_name = '' then select m.full_name into v_name from alum.member m where m.id = v_member and m.org_id = p_org; end if;
  if v_name = '' then raise exception 'Add the donor''s name'; end if;
  v_step := case p_frequency when 'monthly' then interval '1 month' when 'quarterly' then interval '3 months' when 'yearly' then interval '1 year' else interval '0' end;
  v_base := round(p_total / v_n, 2);
  insert into alum.pledge (org_id, member_id, campaign_id, donor_name, donor_email, total, instalments, frequency, first_due, note)
  values (p_org, v_member, p_campaign, v_name, nullif(lower(btrim(p_email)), ''), p_total, v_n, p_frequency, p_first_due, nullif(left(btrim(p_note), 500), ''))
  returning id into v_id;
  insert into alum.pledge_instalment (org_id, pledge_id, n, due_on, amount)
  select p_org, v_id, g, (p_first_due + v_step * (g - 1))::date, case when g = v_n then p_total - v_base * (v_n - 1) else v_base end
  from generate_series(1, v_n) g;
  return v_id;
end $$;

create or replace function alum.cancel_pledge(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in to continue'; end if;
  update alum.pledge set status = 'cancelled'
   where id = p_id and org_id = p_org and status = 'active' and (alum._office(p_org) or (member_id is not null and member_id = alum.my_member(p_org)));
  if not found then raise exception 'That pledge could not be cancelled'; end if;
end $$;

-- In-app reminders for instalments due within 3 days (and weekly when overdue). Email is off; alum.notify shows them in the bell.
create or replace function alum.pledge_sweep() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in
    select i.id, i.org_id, i.pledge_id, p.member_id from alum.pledge_instalment i join alum.pledge p on p.id = i.pledge_id
     where i.donation_id is null and p.status = 'active' and p.member_id is not null and i.due_on <= current_date + 3
       and (i.reminded_on is null or i.reminded_on < current_date - 7) order by i.due_on limit 500
  loop
    begin perform alum.notify(r.org_id, r.member_id, 'pledge_due', 'pledge:' || r.pledge_id); exception when others then null; end;
    update alum.pledge_instalment set reminded_on = current_date where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ------------------------------------------------------------ public campaign page (the Worker, service role only)
create or replace function alum.public_campaign(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c alum.campaign; e alum.issuing_entity; s alum.settings; v_raised numeric; v_donors integer; v_anon integer; v_org text; v_fcra boolean; v_80g boolean;
begin
  select * into c from alum.campaign x where x.slug = lower(p_slug) and x.is_public;
  if c.id is null or not alum.subscribed(c.org_id) then return null; end if;
  select * into e from alum.issuing_entity ie where ie.org_id = c.org_id and ie.id = c.issuing_entity_id;
  if not found then select * into e from alum.issuing_entity ie where ie.org_id = c.org_id and ie.is_default; end if;
  select * into s from alum.settings st where st.org_id = c.org_id;
  select coalesce(s.display_name, o.name) into v_org from core.organisation o where o.id = c.org_id;
  v_fcra := coalesce(e.fcra_registered, s.fcra_registered, false);
  v_80g := c.eligible_80g and coalesce(e.reg_80g, s.reg_80g) is not null;
  select coalesce(sum(d.amount), 0), count(distinct coalesce(d.member_id::text, lower(d.donor_email), lower(d.donor_name))) into v_raised, v_donors
    from alum.donation d where d.campaign_id = c.id and d.org_id = c.org_id and d.status = 'recorded' and not d.is_test;
  select count(*) into v_anon from alum.donation d where d.campaign_id = c.id and d.org_id = c.org_id and d.status = 'recorded' and not d.is_test and d.anonymous;
  return jsonb_build_object(
    'org_id', c.org_id, 'campaign_id', c.id, 'org_name', v_org, 'entity_name', coalesce(e.name, v_org), 'title', c.title, 'story', coalesce(c.story, c.description),
    'goal', c.goal, 'deadline', c.deadline, 'matching_note', c.matching_note, 'fund_type', c.fund_type, 'active', c.active and (c.deadline is null or c.deadline >= current_date),
    'suggested', to_jsonb(c.suggested_amounts), 'min_amount', c.min_amount, 'raised', v_raised, 'donors', v_donors, 'anonymous_count', v_anon,
    'tax_80g', v_80g, 'foreign_ok', v_fcra, 'show_wall', c.show_wall, 'gateway', alum.gateway_status(c.org_id),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'label', t.label, 'goal', t.goal,
        'raised', (select coalesce(sum(d.amount), 0) from alum.donation d where d.team_id = t.id and d.status = 'recorded' and not d.is_test)) order by t.label)
        from alum.fund_team t where t.campaign_id = c.id and t.org_id = c.org_id), '[]'::jsonb),
    'wall', case when c.show_wall then coalesce((
      select jsonb_agg(w.j order by w.total desc) from (
        select jsonb_build_object('name', max(d.donor_name),
                 'tier', (select t.name from alum.donor_tier t where t.org_id = c.org_id and (t.campaign_id is null or t.campaign_id = c.id) and t.min_total <= sum(d.amount) order by t.min_total desc limit 1)) j,
               sum(d.amount) total
          from alum.donation d
         where d.campaign_id = c.id and d.org_id = c.org_id and d.status = 'recorded' and not d.is_test and d.consent_recognition and not d.anonymous
         group by coalesce(d.member_id::text, lower(d.donor_email), lower(d.donor_name)) order by sum(d.amount) desc limit 50) w), '[]'::jsonb) else '[]'::jsonb end);
end $$;

-- Team leaderboard for signed-in people (the same numbers as the public page).
create or replace function alum.team_board(p_org uuid, p_campaign bigint)
returns table (team_id bigint, label text, goal numeric, raised numeric, donors bigint)
language sql stable security definer set search_path = '' as $$
  select t.id, t.label, t.goal,
         coalesce(sum(d.amount) filter (where d.status = 'recorded' and not d.is_test), 0),
         count(distinct coalesce(d.member_id::text, lower(d.donor_email), lower(d.donor_name))) filter (where d.status = 'recorded' and not d.is_test)
  from alum.fund_team t left join alum.donation d on d.team_id = t.id
  where t.org_id = p_org and t.campaign_id = p_campaign and alum.role(p_org) is not null
  group by t.id order by 4 desc, t.label
$$;

-- ------------------------------------------------------------ the finance side
create or replace function alum._fy_start(p_fy integer) returns date language sql immutable as $$ select make_date(p_fy, 4, 1) $$;

-- The statement of donations (80G): one row per receipt. Plain columns; the CA confirms the department's column order.
create or replace function alum.statement_80g(p_org uuid, p_fy integer)
returns table (receipt_number text, donated_on date, donor_name text, donor_pan text, donor_address text, donor_citizenship text, donation_type text,
               campaign text, mode text, reference text, amount numeric, donee_name text, donee_pan text, reg_80g text)
language plpgsql security definer set search_path = '' as $$
begin
  if not alum._money(p_org) then return; end if;
  perform alum.log_access(p_org, 'export', 'statement_80g:' || p_fy, 'Statement of donations ' || p_fy, 'Export');
  return query
    select d.receipt_number, d.donated_on, d.donor_name, d.donor_pan, d.donor_address, d.donor_citizenship,
           case c.fund_type when 'corpus' then 'Corpus' when 'specific' then 'Specific grant' else 'Others' end, c.title, d.mode, d.reference, d.amount,
           d.receipt_entity ->> 'name', d.receipt_entity ->> 'pan', d.receipt_entity ->> 'reg_80g'
    from alum.donation d join alum.campaign c on c.id = d.campaign_id
    where d.org_id = p_org and d.eligible_80g and d.status = 'recorded' and not d.is_test
      and d.donated_on >= alum._fy_start(p_fy) and d.donated_on < alum._fy_start(p_fy + 1)
    order by d.donated_on, d.receipt_number limit 50000;
end $$;

-- FCRA ledger: every foreign contribution of the year, including cancelled ones (marked).
create or replace function alum.fcra_ledger(p_org uuid, p_fy integer)
returns table (donated_on date, donor_name text, donor_citizenship text, amount numeric, mode text, reference text, campaign text, status text, entity text, fcra_number text)
language plpgsql security definer set search_path = '' as $$
begin
  if not alum._money(p_org) then return; end if;
  perform alum.log_access(p_org, 'export', 'fcra_ledger:' || p_fy, 'FCRA ledger ' || p_fy, 'Export');
  return query
    select d.donated_on, d.donor_name, d.donor_citizenship, d.amount, d.mode, d.reference, c.title, d.status, e.name, e.fcra_number
    from alum.donation d join alum.campaign c on c.id = d.campaign_id
    left join alum.issuing_entity e on e.org_id = d.org_id and e.id = coalesce(c.issuing_entity_id, (select x.id from alum.issuing_entity x where x.org_id = d.org_id and x.is_default))
    where d.org_id = p_org and d.fcra_flag and not d.is_test and d.donated_on >= alum._fy_start(p_fy) and d.donated_on < alum._fy_start(p_fy + 1)
    order by d.donated_on, d.id limit 50000;
end $$;

-- Year-end summary per donor (for thank-you and certificates).
create or replace function alum.donor_year_summary(p_org uuid, p_fy integer)
returns table (donor_name text, donor_pan text, donor_email text, gifts bigint, total numeric, total_80g numeric)
language plpgsql security definer set search_path = '' as $$
begin
  if not alum._money(p_org) then return; end if;
  perform alum.log_access(p_org, 'export', 'donor_summary:' || p_fy, 'Donor summary ' || p_fy, 'Export');
  return query
    select max(d.donor_name), max(d.donor_pan), max(d.donor_email), count(*), sum(d.amount), coalesce(sum(d.amount) filter (where d.eligible_80g), 0)
    from alum.donation d
    where d.org_id = p_org and d.status = 'recorded' and not d.is_test and d.donated_on >= alum._fy_start(p_fy) and d.donated_on < alum._fy_start(p_fy + 1)
    group by coalesce(d.member_id::text, upper(d.donor_pan), lower(d.donor_email), lower(d.donor_name)) order by sum(d.amount) desc limit 50000;
end $$;

-- Totals for the year: corpus versus general split, 80G, FCRA, by campaign, by mode, by month. No personal data.
create or replace function alum.giving_summary(p_org uuid, p_fy integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not alum._office(p_org) then return null; end if;
  with d as (
    select dn.*, c.fund_type, c.title from alum.donation dn join alum.campaign c on c.id = dn.campaign_id
    where dn.org_id = p_org and dn.status = 'recorded' and not dn.is_test and dn.donated_on >= alum._fy_start(p_fy) and dn.donated_on < alum._fy_start(p_fy + 1))
  select jsonb_build_object(
    'received', coalesce(sum(amount), 0), 'gifts', count(*), 'donors', count(distinct coalesce(member_id::text, lower(donor_email), lower(donor_name))),
    'with_80g', coalesce(sum(amount) filter (where eligible_80g), 0), 'fcra', coalesce(sum(amount) filter (where fcra_flag), 0),
    'corpus', coalesce(sum(amount) filter (where fund_type = 'corpus'), 0), 'specific', coalesce(sum(amount) filter (where fund_type = 'specific'), 0),
    'general', coalesce(sum(amount) filter (where fund_type = 'general'), 0),
    'online', coalesce(sum(amount) filter (where payment_id is not null), 0),
    'by_campaign', coalesce((select jsonb_agg(jsonb_build_object('title', t, 'total', s, 'gifts', n) order by s desc) from (select title t, sum(amount) s, count(*) n from d group by title) x), '[]'::jsonb),
    'by_mode', coalesce((select jsonb_agg(jsonb_build_object('mode', m, 'total', s) order by s desc) from (select mode m, sum(amount) s from d group by mode) x), '[]'::jsonb),
    'by_month', coalesce((select jsonb_agg(jsonb_build_object('month', m, 'total', s) order by m) from (select to_char(donated_on, 'YYYY-MM') m, sum(amount) s from d group by 1) x), '[]'::jsonb)
  ) into r from d;
  return r;
end $$;

-- Gateway payments against the ledger. state: ok, review, paid_no_donation, refunded, abandoned, failed.
create or replace function alum.reconcile(p_org uuid, p_from date, p_to date)
returns table (public_id text, created_at timestamptz, purpose text, amount numeric, status text, is_test boolean, provider_payment_id text, needs_review boolean,
               review_reason text, refunded_amount numeric, donation_id bigint, donation_status text, receipt_number text, state text)
language sql stable security definer set search_path = '' as $$
  select p.public_id, p.created_at, p.purpose, p.amount, p.status, p.is_test, p.provider_payment_id, p.needs_review, p.review_reason, p.refunded_amount,
         d.id, d.status, d.receipt_number,
         case when p.needs_review then 'review'
              when p.status = 'refunded' then 'refunded'
              when p.status = 'paid' and p.purpose = 'donation' and d.id is null then 'paid_no_donation'
              when p.status = 'paid' and p.purpose = 'donation' and d.status = 'cancelled' then 'review'
              when p.status in ('expired', 'created') then 'abandoned'
              when p.status = 'failed' then 'failed' else 'ok' end
  from alum.payment p left join alum.donation d on d.id = p.result_ref
  where alum._money(p_org) and p.org_id = p_org and p.created_at >= p_from and p.created_at < p_to + 1
  order by p.created_at desc limit 2000
$$;

create or replace function alum.resolve_payment(p_org uuid, p_public_id text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not alum._money(p_org) then raise exception 'Only the owner or finance role can resolve payments'; end if;
  if char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Say what you did'; end if;
  update alum.payment set needs_review = false, review_reason = left(coalesce(review_reason, '') || ' [Resolved: ' || btrim(p_note) || ']', 400)
   where public_id = p_public_id and org_id = p_org and needs_review;
  if not found then raise exception 'Nothing to resolve'; end if;
end $$;

-- ------------------------------------------------------------ row security and grants
alter table alum.fund_team enable row level security;
alter table alum.donor_tier enable row level security;
alter table alum.pledge enable row level security;
alter table alum.pledge_instalment enable row level security;

-- campaigns: the office edits; everyone with a role reads (as before)
drop policy if exists campaign_write on alum.campaign;
create policy campaign_write on alum.campaign for all to authenticated using (alum._office(org_id)) with check (alum._office(org_id));

drop policy if exists fund_team_read on alum.fund_team;
create policy fund_team_read on alum.fund_team for select to authenticated using (alum.role(org_id) is not null);
drop policy if exists fund_team_write on alum.fund_team;
create policy fund_team_write on alum.fund_team for all to authenticated using (alum._office(org_id)) with check (alum._office(org_id));
drop policy if exists donor_tier_read on alum.donor_tier;
create policy donor_tier_read on alum.donor_tier for select to authenticated using (alum.role(org_id) is not null);
drop policy if exists donor_tier_write on alum.donor_tier;
create policy donor_tier_write on alum.donor_tier for all to authenticated using (alum._office(org_id)) with check (alum._office(org_id));
drop policy if exists pledge_read on alum.pledge;
create policy pledge_read on alum.pledge for select to authenticated using (alum._office(org_id) or (member_id is not null and member_id = alum.my_member(org_id)));
drop policy if exists pledge_inst_read on alum.pledge_instalment;
create policy pledge_inst_read on alum.pledge_instalment for select to authenticated using (
  alum._office(org_id) or exists (select 1 from alum.pledge p where p.id = pledge_instalment.pledge_id and p.org_id = pledge_instalment.org_id
                                    and p.member_id is not null and p.member_id = alum.my_member(pledge_instalment.org_id)));

-- donations: read by finance, office admins and the donor; written only by the functions
drop policy if exists donation_read on alum.donation;
create policy donation_read on alum.donation for select to authenticated using (
  alum._office(org_id) or (member_id is not null and member_id = alum.my_member(org_id)));
drop policy if exists donation_staff on alum.donation;
revoke all on alum.donation from anon, authenticated;
grant select (id, org_id, campaign_id, member_id, donor_name, donor_citizenship, amount, mode, reference, donated_on, eligible_80g, not_eligible_why,
              receipt_number, status, cancelled_at, created_by, created_at, payment_id, is_test, cancel_reason, receipt_void_reason, anonymous,
              consent_recognition, fcra_flag, team_id, pan_hint) on alum.donation to authenticated;
grant all on alum.donation to service_role;

revoke all on alum.pledge, alum.pledge_instalment, alum.fund_team, alum.donor_tier from public, anon, authenticated;
grant select on alum.pledge, alum.pledge_instalment to authenticated;
grant select, insert, update, delete on alum.fund_team, alum.donor_tier to authenticated;
grant all on alum.pledge, alum.pledge_instalment, alum.fund_team, alum.donor_tier to service_role;
grant usage, select on all sequences in schema alum to authenticated, service_role;

revoke all on function
  alum._link_donation(bigint, jsonb), alum._donation_unlink(), alum.record_donation(uuid, bigint, bigint, text, text, text, text, text, numeric, text, text, date, boolean, bigint, bigint),
  alum.cancel_donation(uuid, bigint, text), alum.donation_detail(uuid, bigint), alum.receipt_view(uuid, bigint),
  alum.create_pledge(uuid, bigint, bigint, text, text, numeric, integer, text, date, text), alum.cancel_pledge(uuid, bigint), alum.pledge_sweep(),
  alum.public_campaign(text), alum.team_board(uuid, bigint), alum._fy_start(integer),
  alum.statement_80g(uuid, integer), alum.fcra_ledger(uuid, integer), alum.donor_year_summary(uuid, integer), alum.giving_summary(uuid, integer),
  alum.reconcile(uuid, date, date), alum.resolve_payment(uuid, text, text)
  from public, anon, authenticated;
grant execute on function
  alum.record_donation(uuid, bigint, bigint, text, text, text, text, text, numeric, text, text, date, boolean, bigint, bigint),
  alum.cancel_donation(uuid, bigint, text), alum.donation_detail(uuid, bigint), alum.receipt_view(uuid, bigint),
  alum.create_pledge(uuid, bigint, bigint, text, text, numeric, integer, text, date, text), alum.cancel_pledge(uuid, bigint),
  alum.team_board(uuid, bigint), alum._fy_start(integer),
  alum.statement_80g(uuid, integer), alum.fcra_ledger(uuid, integer), alum.donor_year_summary(uuid, integer), alum.giving_summary(uuid, integer),
  alum.reconcile(uuid, date, date), alum.resolve_payment(uuid, text, text)
  to authenticated;
grant execute on function alum.public_campaign(text), alum._link_donation(bigint, jsonb), alum.pledge_sweep() to service_role;

-- pledge reminders every morning (03:30 IST)
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'alum-pledge-sweep';
  perform cron.schedule('alum-pledge-sweep', '0 22 * * *', $q$select alum.pledge_sweep()$q$);
end $$;

commit;
