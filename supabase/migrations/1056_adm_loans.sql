-- Eternity Admissions (1056): education loan and EMI partners. The institution lists the banks, NBFCs and fee-EMI companies it works with
-- (none are built in: the institution adds its own, with their referral link). An applicant with an offer sees "Check loan or EMI options",
-- picks a partner, the amount and tenure, and ticks consent to share their name, contact, programme and fee with that partner (DPDP: what is
-- shared, with whom, when). The office hands the referral to the partner (a list per partner to send, or the partner's own link opens with
-- the reference) and records the partner's answer (in review, approved, rejected, disbursed). Admissions never handles the money.
-- Also a fix: PostgreSQL regular expressions allow at most 255 repeats ({3,400} is refused when a value is checked), so the link checks of
-- 1045 (slot online link), 1047 (call recording, WhatsApp template name), 1049 and 1055 refused every value. Rewritten as \S+ with a length.
-- Needs 1046, 1055. Idempotent. Self-test: scripts/test-1056.sql.
begin;

-- ============================================================ 0. the regex fix
alter table adm.slot drop constraint if exists slot_online_link_check;
alter table adm.slot add constraint slot_online_link_check check (online_link is null or (online_link ~ '^https://\S{3,}$' and char_length(online_link) <= 408));
alter table adm.event drop constraint if exists event_online_link_check;
alter table adm.event add constraint event_online_link_check check (online_link is null or (online_link ~ '^https://\S{3,}$' and char_length(online_link) <= 408));
alter table adm.activity drop constraint if exists activity_recording_url_check;
alter table adm.activity add constraint activity_recording_url_check check (recording_url is null or (recording_url ~ '^https://\S{3,}$' and char_length(recording_url) <= 608));
alter table adm.template drop constraint if exists template_wa_name_check;
alter table adm.template add constraint template_wa_name_check check (wa_name is null or (wa_name ~ '^[A-Za-z0-9_-]+$' and char_length(wa_name) <= 512));
do $p$
declare d text := replace(pg_get_functiondef('adm.call_event(text,jsonb)'::regprocedure), E'\r', '');
        f text := $f$p ->> 'recording_url' ~ '^https://[^\s]{3,600}$'$f$;
        r text := $f$(p ->> 'recording_url' ~ '^https://\S{3,}$' and char_length(p ->> 'recording_url') <= 608)$f$;
        n int;
begin
  if position(f in d) = 0 then return; end if;
  n := (length(d) - length(replace(d, f, ''))) / length(f);
  if n <> 1 then raise exception 'patch anchor for adm.call_event found % times', n; end if;
  execute replace(d, f, r);
end $p$;

create table if not exists adm.loan_partner (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  name           text not null check (char_length(btrim(name)) between 2 and 120),
  kind           text not null default 'nbfc' check (kind in ('bank', 'nbfc', 'emi')),
  offer_text     text check (offer_text is null or char_length(offer_text) <= 500),   -- "No-cost EMI up to 12 months", "Loans up to 20 lakh"
  referral_url   text check (referral_url is null or (referral_url ~ '^https://\S{3,}$' and char_length(referral_url) <= 408)),
  contact_email  text check (contact_email is null or contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  min_amount     integer check (min_amount is null or min_amount >= 0),
  max_amount     integer check (max_amount is null or max_amount >= 0),
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  unique (org_id, name)
);

alter table adm.loan_partner drop constraint if exists loan_partner_referral_url_check;
alter table adm.loan_partner add constraint loan_partner_referral_url_check check (referral_url is null or (referral_url ~ '^https://\S{3,}$' and char_length(referral_url) <= 408));

create table if not exists adm.loan_request (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  ref_no         text not null,
  application_id bigint not null references adm.application(id) on delete cascade,
  offer_id       bigint references adm.offer(id) on delete set null,
  partner_id     bigint not null references adm.loan_partner(id) on delete restrict,
  amount         integer not null check (amount between 1000 and 100000000),
  tenure_months  integer check (tenure_months is null or tenure_months between 1 and 240),
  consent_at     timestamptz not null,
  consent_text   text not null,
  status         text not null default 'requested' check (status in ('requested', 'shared', 'in_review', 'approved', 'rejected', 'disbursed', 'withdrawn')),
  partner_ref    text check (partner_ref is null or char_length(partner_ref) <= 80),
  note           text check (note is null or char_length(note) <= 500),
  shared_at      timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (org_id, ref_no)
);
create index if not exists adm_loan_request_app on adm.loan_request (application_id);
create index if not exists adm_loan_request_partner on adm.loan_request (partner_id, status);
create index if not exists adm_loan_request_offer on adm.loan_request (offer_id);
create index if not exists adm_loan_request_org on adm.loan_request (org_id, created_at desc);

select adm.audit_attach('adm.loan_partner'), adm.attach_write_guard('adm.loan_partner');
select adm.audit_attach('adm.loan_request'), adm.attach_write_guard('adm.loan_request');

-- p: {id?, name, kind, offer_text, referral_url, contact_email, min_amount, max_amount, is_active}
create or replace function adm.save_loan_partner(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes loan partners'; end if;
  if v_id is null then
    insert into adm.loan_partner (org_id, name, kind, offer_text, referral_url, contact_email, min_amount, max_amount, is_active)
    values (p_org, btrim(p ->> 'name'), coalesce(nullif(p ->> 'kind', ''), 'nbfc'), nullif(btrim(p ->> 'offer_text'), ''), nullif(btrim(p ->> 'referral_url'), ''),
            nullif(lower(btrim(p ->> 'contact_email')), ''), nullif(p ->> 'min_amount', '')::int, nullif(p ->> 'max_amount', '')::int, coalesce((p ->> 'is_active')::boolean, true))
    returning id into v_id;
  else
    update adm.loan_partner set name = btrim(p ->> 'name'), kind = coalesce(nullif(p ->> 'kind', ''), kind), offer_text = nullif(btrim(p ->> 'offer_text'), ''),
           referral_url = nullif(btrim(p ->> 'referral_url'), ''), contact_email = nullif(lower(btrim(p ->> 'contact_email')), ''),
           min_amount = nullif(p ->> 'min_amount', '')::int, max_amount = nullif(p ->> 'max_amount', '')::int, is_active = coalesce((p ->> 'is_active')::boolean, true)
     where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown partner'; end if;
  end if;
  return v_id;
exception when unique_violation then raise exception 'A partner with this name already exists';
end $$;

-- The portal (service role): partners and the applicant's own requests, for one application that has an offer.
create or replace function adm.portal_loans(p_code text, p_token text, p_app bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app); o adm.offer;
begin
  select * into o from adm.offer where application_id = a.id and status in ('offered', 'accepted', 'admitted') order by id desc limit 1;
  if o.id is null then return null; end if;
  return jsonb_build_object('offer_id', o.id, 'fee', o.accept_fee,
    'partners', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'kind', x.kind, 'offer_text', x.offer_text, 'min_amount', x.min_amount, 'max_amount', x.max_amount) order by x.name)
                          from adm.loan_partner x where x.org_id = a.org_id and x.is_active), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'ref_no', r.ref_no, 'partner', x.name, 'amount', r.amount, 'tenure_months', r.tenure_months, 'status', r.status,
                          'link', case when x.referral_url is not null and r.status <> 'withdrawn' then x.referral_url || case when x.referral_url like '%?%' then '&' else '?' end || 'ref=' || r.ref_no end,
                          'created_at', r.created_at) order by r.id desc)
                          from adm.loan_request r join adm.loan_partner x on x.id = r.partner_id where r.application_id = a.id), '[]'::jsonb));
end $$;

-- The applicant asks (with consent to share). One open request per partner.
create or replace function adm.portal_loan_request(p_code text, p_token text, p_app bigint, p_partner bigint, p_amount integer, p_tenure integer, p_consent boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app); o adm.offer; x adm.loan_partner; v_no text; v_txt text;
begin
  select * into o from adm.offer where application_id = a.id and status in ('offered', 'accepted', 'admitted') order by id desc limit 1;
  if o.id is null then raise exception 'Loan options open once you have an offer'; end if;
  select * into x from adm.loan_partner where id = p_partner and org_id = a.org_id and is_active;
  if x.id is null then raise exception 'Choose a partner'; end if;
  if p_consent is not true then raise exception 'Tick the consent to share your details with the partner'; end if;
  if p_amount is null or p_amount < 1000 then raise exception 'Enter the amount you need'; end if;
  if (x.min_amount is not null and p_amount < x.min_amount) or (x.max_amount is not null and p_amount > x.max_amount) then
    raise exception 'This partner lends between % and %', coalesce(x.min_amount, 0), coalesce(x.max_amount, 0);
  end if;
  if exists (select 1 from adm.loan_request r where r.application_id = a.id and r.partner_id = x.id and r.status not in ('rejected', 'withdrawn')) then
    raise exception 'You have already asked this partner';
  end if;
  v_no := 'LN' || adm._cycle_label(a.cycle_id) || '-' || lpad(adm._next_no(a.org_id, 'loan', adm._cycle_label(a.cycle_id))::text, 5, '0');
  v_txt := 'I agree that ' || coalesce((select coalesce(brand_name, display_name) from adm.settings where org_id = a.org_id), 'the institution')
        || ' may share my name, mobile, email, programme, offer and fee with ' || x.name || ' so that it can contact me about a loan or EMI.';
  insert into adm.loan_request (org_id, ref_no, application_id, offer_id, partner_id, amount, tenure_months, consent_at, consent_text)
  values (a.org_id, v_no, a.id, o.id, x.id, p_amount, p_tenure, now(), v_txt);
  if a.lead_id is not null then
    insert into adm.activity (org_id, lead_id, by_name, kind, note) values (a.org_id, a.lead_id, 'Applicant portal', 'system', left('Asked ' || x.name || ' about a loan or EMI (' || v_no || ')', 1000));
  end if;
  return v_no;
end $$;

create or replace function adm.portal_loan_withdraw(p_code text, p_token text, p_app bigint, p_request bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app);
begin
  update adm.loan_request set status = 'withdrawn', updated_at = now() where id = p_request and application_id = a.id and status in ('requested', 'shared', 'in_review');
  if not found then raise exception 'This request cannot be withdrawn now'; end if;
end $$;

-- The office: requests (head, counsellor) and their state with the partner
create or replace function adm.loan_requests(p_org uuid, p_partner bigint default null)
returns table (id bigint, ref_no text, application_id bigint, app_no text, full_name text, phone text, email text, programme text, partner text, partner_id bigint,
               amount integer, tenure_months integer, status text, partner_ref text, note text, consent_at timestamptz, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.ref_no, a.id, a.app_no, a.full_name, a.phone, (select email from adm.applicant where id = a.applicant_id), p.name, x.name, x.id,
         r.amount, r.tenure_months, r.status, r.partner_ref, r.note, r.consent_at, r.created_at
    from adm.loan_request r join adm.application a on a.id = r.application_id join adm.loan_partner x on x.id = r.partner_id
    left join adm.offer o on o.id = r.offer_id left join adm.programme p on p.id = coalesce(o.programme_id, a.programme1_id)
   where r.org_id = p_org and (p_partner is null or r.partner_id = p_partner) and (adm.has_role(p_org, 'head') or adm._app_ok(p_org, a.id))
   order by r.id desc limit 2000
$$;

-- p: {status, partner_ref, note}. Shared: the office gave the referral to the partner (only with the applicant's consent on record).
create or replace function adm.loan_update(p_org uuid, p_request bigint, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare r adm.loan_request; a adm.application;
begin
  if not adm.has_role(p_org, 'counsellor') then raise exception 'Only counsellors and admissions heads update loan requests'; end if;
  select * into r from adm.loan_request where id = p_request and org_id = p_org for update;
  if r.id is null or not adm._app_ok(p_org, r.application_id) then raise exception 'Unknown request'; end if;
  if coalesce(p ->> 'status', '') not in ('shared', 'in_review', 'approved', 'rejected', 'disbursed', 'requested') then raise exception 'Unknown state'; end if;
  if r.status = 'withdrawn' then raise exception 'The applicant withdrew this request'; end if;
  update adm.loan_request set status = p ->> 'status', partner_ref = coalesce(nullif(btrim(p ->> 'partner_ref'), ''), partner_ref), note = coalesce(nullif(btrim(p ->> 'note'), ''), note),
         shared_at = case when p ->> 'status' = 'shared' then coalesce(shared_at, now()) else shared_at end, updated_at = now()
   where id = r.id;
  select * into a from adm.application where id = r.application_id;
  if a.lead_id is not null then
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note) values (p_org, a.lead_id, auth.uid(), adm._actor_name(), 'system', left('Loan ' || r.ref_no || ': ' || (p ->> 'status'), 1000));
  end if;
end $$;

alter table adm.loan_partner enable row level security;
alter table adm.loan_request enable row level security;
drop policy if exists loan_partner_read on adm.loan_partner;
create policy loan_partner_read on adm.loan_partner for select to authenticated using (adm.has_role(org_id, 'viewer'));
revoke all on adm.loan_partner, adm.loan_request from public, anon, authenticated;
grant select on adm.loan_partner to authenticated;
grant all on adm.loan_partner, adm.loan_request to service_role;
grant usage, select on all sequences in schema adm to authenticated, service_role;

revoke execute on all functions in schema adm from public, anon;
revoke execute on function adm.portal_loans(text, text, bigint), adm.portal_loan_request(text, text, bigint, bigint, integer, integer, boolean), adm.portal_loan_withdraw(text, text, bigint, bigint) from authenticated;
grant execute on function adm.portal_loans(text, text, bigint), adm.portal_loan_request(text, text, bigint, bigint, integer, integer, boolean), adm.portal_loan_withdraw(text, text, bigint, bigint) to service_role;
grant execute on function adm.save_loan_partner(uuid, jsonb), adm.loan_requests(uuid, bigint), adm.loan_update(uuid, bigint, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
