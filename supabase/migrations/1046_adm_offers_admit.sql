-- Eternity Admissions, package E (1046): offers and the hand-off. Offers with an expiry and (when the institution wants it) approval,
-- from a merit round, a CAP allotment or by hand (management / NRI seats); the seat-acceptance fee through Finance (1044's payments);
-- acceptance in the portal or at the office; a waiting list that moves on by itself when a seat is given up; withdrawal and refund requests;
-- Admit into CampusTwin through CampusTwin's own tested admit path; the register of original documents received and returned.
-- Needs 1040-1045 and CampusTwin's admissions tables (0042-0624). Idempotent. Self-test: scripts/test-1046.sql.
--   OFFER: number OF27-00001, programme, quota, seat category (and the seat row it holds), expires on, seat-acceptance fee (the
--     programme's, or as typed), scholarship or concession promised (passed on to Finance by the office), a note on the letter.
--     settings.offer_needs_approval: an offer starts "waiting for approval" until a second admissions head (or the account owner) approves.
--     The seat is held from the moment the offer is made.
--   ACCEPTING: with no acceptance fee the applicant accepts in the portal; with a fee, paying it (online, or recorded at the office) is the
--     acceptance. Accepted offers must be completed (admitted) within settings.admit_days.
--   SEAT GIVEN UP (declined, lapsed, withdrawn): the merit-list seat is released and, with settings.auto_waitlist, the best waiting
--     applicant who fits the seat (open: anyone; a reserved category: that category; PwD: applicants with a disability) in the latest
--     published round of that programme and quota gets the seat and an offer. A daily job lapses offers past their date.
--   ADMIT (admissions head): CampusTwin's own admit (public.admit_enquiry, 0621: duplicate check across campuses, admission number, roll,
--     section, guardian, profile) runs on a bridge row in public.admission_enquiry for the programme's CampusTwin class, at that class's
--     campus. Its body moves unchanged into app._admit_enquiry_at(school, ...), which admit_enquiry now calls after its office check, so
--     there is one admit path. The student gets the applicant's email (the shared Google / Microsoft sign-in), the parent as guardian, and
--     the quota, seat category and qualifying marks on the profile.
begin;

-- ============================================================ 0. CampusTwin's admit, one path for both callers
create or replace function app._admit_enquiry_at(p_school bigint, p_enquiry bigint, p_section bigint, p_admission_no text, p_roll integer default null, p_allow_duplicate boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v_school bigint := p_school; e public.admission_enquiry; v_adm text := btrim(coalesce(p_admission_no, '')); v_seats int;
  v_dup text; v_uni bigint; v_student bigint; v_g bigint; v_class text;
begin
  select * into e from public.admission_enquiry where id = p_enquiry and school_id = v_school for update;
  if e.id is null then raise exception 'That enquiry was not found'; end if;
  if e.student_id is not null or e.status = 'admitted' then raise exception 'This child has already been admitted'; end if;
  if not exists (select 1 from public.section where id = p_section and class_id = e.class_id and school_id = v_school) then
    raise exception 'Choose a section of the class the child is joining'; end if;
  if v_adm = '' or char_length(v_adm) > 30 then raise exception 'Enter an admission number (up to 30 characters)'; end if;
  if exists (select 1 from public.student where school_id = v_school and upper(admission_no) = upper(v_adm)) then
    raise exception 'Admission number % is already used. Choose another.', v_adm; end if;
  if p_roll is not null and (p_roll < 1 or p_roll > 9999) then raise exception 'Roll no must be 1 to 9999'; end if;
  -- the seat (an offered/accepted application already holds one)
  perform pg_advisory_xact_lock(hashtextextended('admission_seat:' || e.academic_year_id || ':' || e.class_id, 0));
  select seats into v_seats from public.admission_seat where academic_year_id = e.academic_year_id and class_id = e.class_id;
  if v_seats is not null and e.status not in ('offered', 'accepted') and public.admission_taken(e.academic_year_id, e.class_id) >= v_seats then
    raise exception 'All % seats in this class are taken. Raise the seats in Admissions, Seats and merit, if the institution agrees.', v_seats;
  end if;
  -- the same child already on the rolls here or at another campus of the university
  if not coalesce(p_allow_duplicate, false) then
    select university_id into v_uni from public.school where id = v_school;
    select st.full_name || ' (' || st.admission_no || ', ' || sc.name || ')' into v_dup
      from public.student st join public.school sc on sc.id = st.school_id
     where (st.school_id = v_school or (v_uni is not null and sc.university_id = v_uni))
       and app.student_on_roll(st.status) and lower(btrim(st.full_name)) = lower(btrim(e.child_name))
       and (e.date_of_birth is null or st.dob is null or st.dob = e.date_of_birth)
       and (e.date_of_birth is not null or exists (select 1 from public.guardian_student gs join public.guardian g on g.id = gs.guardian_id
              where gs.student_id = st.id and right(regexp_replace(coalesce(g.phone, ''), '\D', '', 'g'), 10) = right(regexp_replace(e.phone, '\D', '', 'g'), 10)))
     limit 1;
    if v_dup is not null then raise exception 'DUPLICATE: % is already on the rolls with the same name and date of birth. Admit anyway only if this is a different child.', v_dup; end if;
  end if;
  perform set_config('admission.internal', 'on', true);
  insert into public.student (school_id, admission_no, full_name, dob, status) values (v_school, v_adm, e.child_name, e.date_of_birth, 'active') returning id into v_student;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status)
  values (v_school, v_student, e.academic_year_id, p_section, p_roll, 'active');
  insert into public.guardian (school_id, full_name, phone, email) values (v_school, e.guardian_name, e.phone, lower(nullif(btrim(coalesce(e.email, '')), ''))) returning id into v_g;
  insert into public.guardian_student (school_id, guardian_id, student_id, is_primary) values (v_school, v_g, v_student, true);
  select name into v_class from public.class where id = e.class_id;
  insert into public.student_profile (student_id, school_id, admission_date, admitted_class, previous_school, address_line)
  values (v_student, v_school, (now() at time zone 'Asia/Kolkata')::date, v_class, left(nullif(btrim(coalesce(e.previous_school, '')), ''), 160), left(nullif(btrim(coalesce(e.address, '')), ''), 240))
  on conflict (student_id) do nothing;
  update public.admission_enquiry set status = 'admitted', student_id = v_student, seat_claimed_at = null, decided_at = now() where id = e.id;
  perform set_config('admission.internal', 'off', true);
  return jsonb_build_object('student_id', v_student, 'admission_no', v_adm, 'year_id', e.academic_year_id);
end $function$;
revoke all on function app._admit_enquiry_at(bigint, bigint, bigint, text, integer, boolean) from public, anon, authenticated;

create or replace function public.admit_enquiry(p_enquiry bigint, p_section bigint, p_admission_no text, p_roll integer default null, p_allow_duplicate boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $function$
begin
  if not coalesce(app.is_office(), false) then raise exception 'Only the office can admit'; end if;
  return app._admit_enquiry_at(public.current_school_id(), p_enquiry, p_section, p_admission_no, p_roll, p_allow_duplicate);
end $function$;

-- ============================================================ 1. tables and settings
alter table adm.settings add column if not exists offer_days integer not null default 7 check (offer_days between 1 and 60);
alter table adm.settings add column if not exists admit_days integer not null default 15 check (admit_days between 1 and 120);
alter table adm.settings add column if not exists auto_waitlist boolean not null default true;
alter table adm.settings add column if not exists offer_needs_approval boolean not null default false;
alter table adm.settings add column if not exists letter_signatory text check (letter_signatory is null or char_length(letter_signatory) <= 120);
alter table adm.settings add column if not exists letter_terms text check (letter_terms is null or char_length(letter_terms) <= 3000);
alter table adm.programme add column if not exists accept_fee integer check (accept_fee is null or accept_fee between 0 and 10000000);
alter table adm.application add column if not exists student_id bigint;
alter table adm.application add column if not exists admitted_at timestamptz;

create table if not exists adm.offer (
  id                bigint generated always as identity primary key,
  org_id            uuid not null references core.organisation(id) on delete cascade,
  cycle_id          bigint not null references adm.cycle(id) on delete restrict,
  application_id    bigint not null references adm.application(id) on delete cascade,
  programme_id      bigint not null references adm.programme(id) on delete restrict,
  quota             text not null check (quota in ('institute', 'management', 'nri', 'state', 'tfws', 'other')),
  seat_category     text not null check (seat_category in ('open', 'obc', 'sc', 'st', 'ews', 'pwd')),
  seat_id           bigint references adm.seat(id) on delete set null,
  entry_id          bigint references adm.merit_entry(id) on delete set null,
  cap_id            bigint references adm.cap_allotment(id) on delete set null,
  offer_no          text not null,
  status            text not null default 'offered' check (status in ('waiting_approval', 'offered', 'accepted', 'declined', 'expired', 'withdrawn', 'admitted')),
  expires_on        date not null,
  admit_by          date,
  accept_fee        integer not null default 0 check (accept_fee between 0 and 10000000),
  scholarship       text check (scholarship is null or char_length(scholarship) <= 200),
  concession        integer check (concession is null or concession between 0 and 10000000),
  letter_note       text check (letter_note is null or char_length(letter_note) <= 1000),
  made_by           uuid,
  made_by_kind      text not null default 'office' check (made_by_kind in ('office', 'waitlist')),
  approved_by       uuid,
  approved_at       timestamptz,
  accepted_at       timestamptz,
  accepted_via      text check (accepted_via in ('portal', 'office', 'payment')),
  decided_at        timestamptz,
  decision_note     text check (decision_note is null or char_length(decision_note) <= 300),
  student_id        bigint,
  created_at        timestamptz not null default now(),
  unique (org_id, offer_no)
);
create unique index if not exists adm_offer_live on adm.offer (application_id) where status in ('waiting_approval', 'offered', 'accepted', 'admitted');
create index if not exists adm_offer_list on adm.offer (org_id, cycle_id, status);
create index if not exists adm_offer_seat on adm.offer (seat_id) where status in ('waiting_approval', 'offered', 'accepted', 'admitted');
create index if not exists adm_offer_programme on adm.offer (programme_id);
create index if not exists adm_offer_entry on adm.offer (entry_id);
create index if not exists adm_offer_cap on adm.offer (cap_id);
create index if not exists adm_offer_due on adm.offer (expires_on) where status = 'offered';

create table if not exists adm.request (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  application_id bigint not null references adm.application(id) on delete cascade,
  kind           text not null check (kind in ('withdraw', 'refund')),
  payment_id     bigint references adm.payment(id) on delete set null,
  reason         text not null check (char_length(btrim(reason)) between 3 and 1000),
  raised_by_kind text not null check (raised_by_kind in ('applicant', 'office')),
  raised_by      uuid,
  status         text not null default 'open' check (status in ('open', 'approved', 'rejected')),
  decided_by     uuid,
  decided_at     timestamptz,
  decision_note  text check (decision_note is null or char_length(decision_note) <= 500),
  refund_amount  integer check (refund_amount is null or refund_amount between 0 and 10000000),
  created_at     timestamptz not null default now()
);
create index if not exists adm_request_org on adm.request (org_id, status, created_at desc);
create index if not exists adm_request_app on adm.request (application_id);
create index if not exists adm_request_payment on adm.request (payment_id);

alter table adm.payment add column if not exists refund_approved_at timestamptz;
alter table adm.payment add column if not exists refund_amount integer;

create table if not exists adm.admit_log (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  application_id bigint not null references adm.application(id) on delete cascade,
  offer_id       bigint not null references adm.offer(id) on delete cascade,
  school_id      bigint not null,
  enquiry_id     bigint not null,
  student_id     bigint not null,
  admission_no   text not null,
  section_id     bigint not null,
  by_id          uuid,
  at             timestamptz not null default now()
);
create index if not exists adm_admit_log_org on adm.admit_log (org_id, at desc);
create index if not exists adm_admit_log_app on adm.admit_log (application_id);
create index if not exists adm_admit_log_offer on adm.admit_log (offer_id);

create table if not exists adm.handover (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  application_id bigint not null references adm.application(id) on delete cascade,
  item           text not null check (char_length(btrim(item)) between 2 and 120),
  action         text not null check (action in ('received', 'returned')),
  note           text check (note is null or char_length(note) <= 300),
  by_id          uuid,
  by_name        text,
  at             timestamptz not null default now()
);
create index if not exists adm_handover_app on adm.handover (application_id, at);

select adm.audit_attach('adm.offer'), adm.attach_write_guard('adm.offer');
select adm.audit_attach('adm.request'), adm.attach_write_guard('adm.request');
select adm.audit_attach('adm.handover'), adm.attach_write_guard('adm.handover');
select adm.attach_write_guard('adm.admit_log');
drop trigger if exists audit_change on adm.admit_log;

-- ============================================================ 2. seats held now also count offers
create or replace function adm._seat_taken(p_seat bigint) returns integer
language sql stable security definer set search_path = '' as $$
  select (select count(*) from adm.offer o where o.seat_id = p_seat and o.status in ('waiting_approval', 'offered', 'accepted', 'admitted'))::int
       + (select count(*) from adm.merit_entry e join adm.round r on r.id = e.round_id
           where e.seat_id = p_seat and e.result = 'allotted' and not e.released and r.status in ('published', 'closed')
             and not exists (select 1 from adm.offer o where o.application_id = e.application_id and o.status in ('waiting_approval', 'offered', 'accepted', 'admitted')))::int
       + (select count(*) from adm.cap_allotment c join adm.seat s on s.id = p_seat
           where c.programme_id = s.programme_id and c.cycle_id = s.cycle_id and c.quota = s.quota and c.seat_category = s.category and c.status = 'reported'
             and not exists (select 1 from adm.offer o where o.cap_id = c.id and o.status in ('waiting_approval', 'offered', 'accepted', 'admitted')))::int
$$;

-- ============================================================ 3. making offers
create or replace function adm._live_offer(p_app bigint) returns adm.offer
language sql stable security definer set search_path = '' as $$
  select o from adm.offer o where o.application_id = p_app and o.status in ('waiting_approval', 'offered', 'accepted', 'admitted') limit 1
$$;

-- p: {application_id, programme_id, quota, seat_category, entry_id, cap_id, expires_on, accept_fee, scholarship, concession, letter_note}
-- p_kind: office | waitlist (made by the waiting list moving on)
create or replace function adm._make_offer(p_org uuid, p jsonb, p_kind text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a adm.application; s adm.settings; v_prog bigint := (p ->> 'programme_id')::bigint; v_quota text := coalesce(nullif(p ->> 'quota', ''), 'institute');
        v_cat text := coalesce(nullif(p ->> 'seat_category', ''), 'open'); v_seat adm.seat; v_id bigint; v_no text; e adm.merit_entry; c adm.cap_allotment; v_cycle bigint;
begin
  select * into a from adm.application where id = (p ->> 'application_id')::bigint and org_id = p_org for update;
  if a.id is null then raise exception 'Unknown application'; end if;
  if a.status not in ('submitted', 'under_review', 'verified') then raise exception 'Only a sent, not rejected application can get an offer'; end if;
  if (adm._live_offer(a.id)).id is not null then raise exception 'This applicant already has an offer'; end if;
  select * into s from adm.settings where org_id = p_org;
  if nullif(p ->> 'entry_id', '') is not null then
    select * into e from adm.merit_entry where id = (p ->> 'entry_id')::bigint and application_id = a.id and org_id = p_org;
    if e.id is null or e.result <> 'allotted' or e.released then raise exception 'That merit list seat is not this applicant''s'; end if;
    select r.programme_id, r.quota into v_prog, v_quota from adm.round r where r.id = e.round_id and r.status in ('published', 'closed');
    if v_prog is null then raise exception 'Publish the merit list first'; end if;
    v_cat := e.seat_category;
  elsif nullif(p ->> 'cap_id', '') is not null then
    select * into c from adm.cap_allotment where id = (p ->> 'cap_id')::bigint and org_id = p_org;
    if c.id is null or c.application_id is distinct from a.id then raise exception 'That allotment is not this applicant''s'; end if;
    if c.status <> 'reported' then raise exception 'Mark the student reported at the institute first'; end if;
    v_prog := c.programme_id; v_quota := c.quota; v_cat := c.seat_category;
  end if;
  if v_prog is null or not exists (select 1 from adm.programme where id = v_prog and org_id = p_org) then raise exception 'Choose the programme'; end if;
  if v_prog not in (coalesce(a.programme1_id, 0), coalesce(a.programme2_id, 0), coalesce(a.programme3_id, 0)) and e.id is null and c.id is null and p_kind = 'office'
     and not adm.has_role(p_org, 'head') then raise exception 'The applicant did not choose this programme'; end if;
  v_cycle := a.cycle_id;
  perform pg_advisory_xact_lock(hashtextextended('adm.seat:' || v_prog || ':' || v_quota || ':' || v_cat, 0));
  select * into v_seat from adm.seat where programme_id = v_prog and cycle_id = v_cycle and quota = v_quota and category = v_cat;
  -- a seat row with room; a merit-list or CAP seat is already counted for this applicant, so it is not counted twice
  if v_seat.id is not null and e.id is null and c.id is null and adm._seat_taken(v_seat.id) >= v_seat.seats then
    raise exception 'No % seat is left in the % quota of this programme', v_cat, v_quota;
  end if;
  if v_seat.id is null and exists (select 1 from adm.seat where programme_id = v_prog and cycle_id = v_cycle) then
    raise exception 'This programme has no % seats in the % quota', v_cat, v_quota;
  end if;
  v_no := 'OF' || adm._cycle_label(v_cycle) || '-' || lpad(adm._next_no(p_org, 'offer', adm._cycle_label(v_cycle))::text, 5, '0');
  insert into adm.offer (org_id, cycle_id, application_id, programme_id, quota, seat_category, seat_id, entry_id, cap_id, offer_no, status, expires_on, accept_fee,
                         scholarship, concession, letter_note, made_by, made_by_kind)
  values (p_org, v_cycle, a.id, v_prog, v_quota, v_cat, v_seat.id, e.id, c.id, v_no,
          case when s.offer_needs_approval then 'waiting_approval' else 'offered' end,
          coalesce(nullif(p ->> 'expires_on', '')::date, adm.today() + s.offer_days),
          coalesce(nullif(p ->> 'accept_fee', '')::int, (select accept_fee from adm.programme where id = v_prog), 0),
          nullif(btrim(p ->> 'scholarship'), ''), nullif(p ->> 'concession', '')::int, nullif(btrim(p ->> 'letter_note'), ''),
          auth.uid(), p_kind)
  returning id into v_id;
  if (select expires_on from adm.offer where id = v_id) < adm.today() then raise exception 'The offer cannot end in the past'; end if;
  if a.lead_id is not null then
    update adm.lead set stage = 'offered' where id = a.lead_id and stage not in ('admitted', 'offered');
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
    values (p_org, a.lead_id, auth.uid(), coalesce(adm._actor_name(), case when p_kind = 'waitlist' then 'Waiting list' else 'System' end), 'system',
            left('Offer ' || v_no || ': ' || (select code from adm.programme where id = v_prog) || ', ' || v_quota || ' quota, ' || v_cat || ' seat'
                 || case when s.offer_needs_approval then ' (waiting for approval)' else '' end
                 || case when p_kind = 'waitlist' then ' (moved up from the waiting list)' else '' end, 1000),
            jsonb_build_object('application_id', a.id, 'offer_id', v_id));
  end if;
  return v_id;
end $$;

create or replace function adm.make_offer(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a adm.application;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head makes offers'; end if;
  return adm._make_offer(p_org, p, 'office');
end $$;

-- Offers to every applicant allotted a seat in a published round who has none yet. Returns how many.
create or replace function adm.offers_from_round(p_org uuid, p_round bigint, p_expires_on date default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare e record; n int := 0;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head makes offers'; end if;
  if not exists (select 1 from adm.round where id = p_round and org_id = p_org and status in ('published', 'closed')) then raise exception 'Publish the merit list first'; end if;
  for e in select x.id, x.application_id from adm.merit_entry x join adm.application a on a.id = x.application_id
            where x.round_id = p_round and x.result = 'allotted' and not x.released and a.status in ('submitted', 'under_review', 'verified')
              and not exists (select 1 from adm.offer o where o.application_id = x.application_id and o.status in ('waiting_approval', 'offered', 'accepted', 'admitted'))
            order by x.rank loop
    perform adm._make_offer(p_org, jsonb_build_object('application_id', e.application_id, 'entry_id', e.id, 'expires_on', p_expires_on), 'office');
    n := n + 1;
  end loop;
  return n;
end $$;

-- A second head (not the one who made it) or the account owner approves an offer waiting for approval.
create or replace function adm.approve_offer(p_org uuid, p_offer bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare o adm.offer;
begin
  select * into o from adm.offer where id = p_offer and org_id = p_org for update;
  if o.id is null or not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head approves offers'; end if;
  if o.status <> 'waiting_approval' then raise exception 'This offer is not waiting for approval'; end if;
  if o.made_by = auth.uid() and not adm.has_role(p_org, 'owner') then raise exception 'Another admissions head must approve an offer you made'; end if;
  update adm.offer set status = 'offered', approved_by = auth.uid(), approved_at = now(),
         expires_on = greatest(expires_on, adm.today() + (select offer_days from adm.settings where org_id = p_org)) where id = o.id;
end $$;

-- ============================================================ 4. giving a seat up and the waiting list moving on
create or replace function adm._release(o adm.offer, p_status text, p_note text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_round adm.round; e record; v_new bigint; a adm.application; v_auto boolean;
begin
  update adm.offer set status = p_status, decided_at = now(), decision_note = left(p_note, 300) where id = o.id;
  if o.entry_id is not null then update adm.merit_entry set released = true where id = o.entry_id; end if;
  if o.cap_id is not null then update adm.cap_allotment set status = 'cancelled' where id = o.cap_id; end if;
  select * into a from adm.application where id = o.application_id;
  if a.lead_id is not null then
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
    values (o.org_id, a.lead_id, auth.uid(), coalesce(adm._actor_name(), 'System'), 'system',
            left('Offer ' || o.offer_no || ' ' || p_status || coalesce(': ' || nullif(btrim(p_note), ''), ''), 1000), jsonb_build_object('offer_id', o.id));
  end if;
  select auto_waitlist into v_auto from adm.settings where org_id = o.org_id;
  if not coalesce(v_auto, false) or o.seat_id is null then return null; end if;
  -- the best waiting applicant in the latest published round of this programme and quota who fits the freed seat
  select * into v_round from adm.round r where r.programme_id = o.programme_id and r.quota = o.quota and r.status in ('published', 'closed')
   order by r.no desc limit 1;
  if v_round.id is null then return null; end if;
  select x.id, x.application_id into e from adm.merit_entry x join adm.application ap on ap.id = x.application_id
   where x.round_id = v_round.id and x.result = 'waitlist' and ap.status in ('submitted', 'under_review', 'verified')
     and (o.seat_category = 'open' or (o.seat_category = 'pwd' and ap.pwd) or ap.category = o.seat_category)
     and not exists (select 1 from adm.offer z where z.application_id = ap.id and z.status in ('waiting_approval', 'offered', 'accepted', 'admitted'))
   order by x.rank limit 1;
  if e.id is null then return null; end if;
  update adm.merit_entry set result = 'allotted', seat_id = o.seat_id, seat_category = o.seat_category, reason = 'Moved up from the waiting list' where id = e.id;
  v_new := adm._make_offer(o.org_id, jsonb_build_object('application_id', e.application_id, 'entry_id', e.id), 'waitlist');
  return v_new;
end $$;

create or replace function adm.withdraw_offer(p_org uuid, p_offer bigint, p_note text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare o adm.offer;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head withdraws offers'; end if;
  select * into o from adm.offer where id = p_offer and org_id = p_org for update;
  if o.id is null or o.status not in ('waiting_approval', 'offered', 'accepted') then raise exception 'Only an open offer can be withdrawn'; end if;
  if char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Say why'; end if;
  return adm._release(o, 'withdrawn', p_note);
end $$;

-- The daily job: offers past their date lapse; accepted seats not completed by the admit-by date lapse too. Returns how many.
create or replace function adm.expire_offers() returns integer
language plpgsql security definer set search_path = '' as $$
declare o adm.offer; n int := 0;
begin
  for o in select * from adm.offer x where (x.status = 'offered' and x.expires_on < adm.today()) or (x.status = 'accepted' and x.admit_by < adm.today())
            order by x.id for update skip locked loop
    begin
      perform adm._release(o, 'expired', case when o.status = 'accepted' then 'Not completed by the admit-by date' else 'Not accepted in time' end);
      n := n + 1;
    exception when others then
      raise warning 'adm.expire_offers: offer % (%): %', o.id, o.offer_no, sqlerrm;
    end;
  end loop;
  return n;
end $$;

-- ============================================================ 5. accepting
create or replace function adm._accept(o adm.offer, p_via text) returns void
language plpgsql security definer set search_path = '' as $$
declare a adm.application;
begin
  update adm.offer set status = 'accepted', accepted_at = now(), accepted_via = p_via,
         admit_by = adm.today() + (select admit_days from adm.settings where org_id = o.org_id) where id = o.id;
  select * into a from adm.application where id = o.application_id;
  if a.lead_id is not null then
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
    values (o.org_id, a.lead_id, auth.uid(), coalesce(adm._actor_name(), case p_via when 'portal' then 'Applicant portal' else 'Finance' end), 'system',
            'Offer ' || o.offer_no || ' accepted (' || case p_via when 'portal' then 'in the portal' when 'payment' then 'seat-acceptance fee paid' else 'at the office' end || ')',
            jsonb_build_object('offer_id', o.id));
  end if;
end $$;

-- Acceptance fee: what the live offer asks.
create or replace function adm._fee_due(p_app bigint, p_purpose text) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare a adm.application;
begin
  select * into a from adm.application where id = p_app;
  if p_purpose = 'application' then
    return coalesce((select f.fee from adm.form f where f.id = a.form_id), (select p.app_fee from adm.programme p where p.id = a.programme1_id), 0);
  end if;
  return coalesce((select o.accept_fee from adm.offer o where o.application_id = p_app and o.status in ('offered', 'accepted') limit 1), 0);
end $$;

-- After money arrives: an acceptance fee accepts the offer.
create or replace function adm._on_paid(p_payment bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare pm adm.payment; a adm.application; o adm.offer;
begin
  select * into pm from adm.payment where id = p_payment;
  select * into a from adm.application where id = pm.application_id;
  if pm.purpose = 'application' then
    update adm.application set fee_status = case when pm.status = 'waived' then 'waived' else 'paid' end where id = a.id;
  else
    select * into o from adm.offer where application_id = a.id and status = 'offered' for update;
    if o.id is not null then perform adm._accept(o, case when pm.how = 'online' then 'payment' else 'office' end); end if;
  end if;
  if a.lead_id is not null then
    insert into adm.activity (org_id, lead_id, by_name, kind, note, detail)
    values (a.org_id, a.lead_id, coalesce(adm._actor_name(), 'Finance'), 'system',
            left(case pm.purpose when 'application' then 'Application fee' else 'Seat-acceptance fee' end || ' '
                 || case pm.status when 'waived' then 'waived' else 'paid: ₹' || pm.amount || coalesce(' (receipt ' || pm.receipt_no || ')', '') end
                 || case when pm.mode = 'test' then ' [TEST, no money moved]' else '' end, 1000),
            jsonb_build_object('application_id', a.id, 'payment_id', pm.id));
  end if;
end $$;

create or replace function adm.accept_at_office(p_org uuid, p_offer bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare o adm.offer;
begin
  if not adm.has_role(p_org, 'counsellor') then raise exception 'Only counsellors and admissions heads record an acceptance'; end if;
  select * into o from adm.offer where id = p_offer and org_id = p_org for update;
  if o.id is null or not adm._app_ok(p_org, o.application_id) then raise exception 'Unknown offer'; end if;
  if o.status <> 'offered' then raise exception 'This offer is %', replace(o.status, '_', ' '); end if;
  if o.accept_fee > 0 and not exists (select 1 from adm.payment where application_id = o.application_id and purpose = 'acceptance' and status in ('paid', 'waived')) then
    raise exception 'Record the seat-acceptance fee first (or ask a head to waive it): paying it accepts the offer';
  end if;
  perform adm._accept(o, 'office');
end $$;

-- ---------- the portal: offers, accept or decline, requests
create or replace function adm.portal_offers(p_code text, p_token text, p_app bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app);
begin
  return jsonb_build_object(
    'offers', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'offer_no', o.offer_no, 'status', o.status, 'programme', p.name, 'campus', p.campus,
                  'quota', o.quota, 'seat_category', o.seat_category, 'expires_on', o.expires_on, 'admit_by', o.admit_by, 'accept_fee', o.accept_fee,
                  'scholarship', o.scholarship, 'concession', o.concession, 'letter_note', o.letter_note, 'created_at', o.created_at,
                  'fee_paid', exists (select 1 from adm.payment x where x.application_id = a.id and x.purpose = 'acceptance' and x.status in ('paid', 'waived'))) order by o.created_at desc)
                from adm.offer o join adm.programme p on p.id = o.programme_id where o.application_id = a.id and o.status <> 'waiting_approval'), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'status', r.status, 'reason', r.reason, 'decision_note', r.decision_note,
                  'created_at', r.created_at) order by r.created_at desc) from adm.request r where r.application_id = a.id), '[]'::jsonb),
    'letter', (select jsonb_build_object('name', coalesce(s.brand_name, s.display_name), 'address', s.address, 'signatory', s.letter_signatory, 'terms', s.letter_terms,
                  'applicant', a.full_name, 'app_no', a.app_no, 'dob', a.dob) from adm.settings s where s.org_id = a.org_id));
end $$;

create or replace function adm.portal_offer_respond(p_code text, p_token text, p_offer bigint, p_accept boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare s adm.applicant_session := adm._session(p_code, p_token); o adm.offer;
begin
  if s.token_hash is null then raise exception 'Your session has ended. Sign in again'; end if;
  select x.* into o from adm.offer x join adm.application a on a.id = x.application_id where x.id = p_offer and a.applicant_id = s.applicant_id for update of x;
  if o.id is null then raise exception 'Unknown offer'; end if;
  if o.status <> 'offered' then raise exception 'This offer is %', replace(o.status, '_', ' '); end if;
  if o.expires_on < adm.today() then raise exception 'This offer has lapsed'; end if;
  if not p_accept then perform adm._release(o, 'declined', 'Declined by the applicant'); return 'declined'; end if;
  if o.accept_fee > 0 then raise exception 'Pay the seat-acceptance fee to accept this offer'; end if;
  perform adm._accept(o, 'portal');
  return 'accepted';
end $$;

-- An applicant asks to withdraw the application (and give up any seat), or for a refund of a payment.
create or replace function adm._raise_request(a adm.application, p_kind text, p_reason text, p_payment bigint, p_by_kind text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if p_kind not in ('withdraw', 'refund') then raise exception 'Choose what you are asking for'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why'; end if;
  if p_kind = 'refund' and not exists (select 1 from adm.payment x where x.id = p_payment and x.application_id = a.id and x.status = 'paid' and x.amount > 0) then
    raise exception 'Choose a paid fee to refund';
  end if;
  if exists (select 1 from adm.request r where r.application_id = a.id and r.kind = p_kind and r.status = 'open' and r.payment_id is not distinct from p_payment) then
    raise exception 'This request is already with the office';
  end if;
  if p_kind = 'withdraw' and a.status = 'withdrawn' then raise exception 'This application is already withdrawn'; end if;
  insert into adm.request (org_id, application_id, kind, payment_id, reason, raised_by_kind, raised_by)
  values (a.org_id, a.id, p_kind, case when p_kind = 'refund' then p_payment end, btrim(p_reason), p_by_kind, case when p_by_kind = 'office' then auth.uid() end)
  returning id into v_id;
  if a.lead_id is not null then
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
    values (a.org_id, a.lead_id, auth.uid(), coalesce(adm._actor_name(), 'Applicant portal'), 'system',
            left(case p_kind when 'withdraw' then 'Asked to withdraw: ' else 'Asked for a refund: ' end || btrim(p_reason), 1000), jsonb_build_object('request_id', v_id));
  end if;
  return v_id;
end $$;

create or replace function adm.portal_request(p_code text, p_token text, p_app bigint, p_kind text, p_reason text, p_payment bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app);
begin
  if a.student_id is not null then raise exception 'You are admitted: ask the institution''s office about leaving or refunds'; end if;
  return adm._raise_request(a, p_kind, p_reason, p_payment, 'applicant');
end $$;

-- The head decides. Approving a withdrawal withdraws the application and gives up its seat (the waiting list moves on); approving a
-- refund puts the amount on Finance's order as refund due (Finance pays it back and records it, with its own approvals).
create or replace function adm.decide_request(p_org uuid, p_request bigint, p_approve boolean, p_note text default null, p_amount integer default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r adm.request; a adm.application; o adm.offer; pm adm.payment; v_amt int;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head decides requests'; end if;
  select * into r from adm.request where id = p_request and org_id = p_org for update;
  if r.id is null or r.status <> 'open' then raise exception 'This request is not open'; end if;
  if not p_approve and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Say why, for the applicant'; end if;
  select * into a from adm.application where id = r.application_id for update;
  if p_approve and r.kind = 'withdraw' then
    if a.student_id is not null then raise exception 'This applicant is already admitted: cancel the admission in CampusTwin'; end if;
    select * into o from adm.offer where application_id = a.id and status in ('waiting_approval', 'offered', 'accepted') for update;
    if o.id is not null then perform adm._release(o, 'withdrawn', 'Applicant withdrew'); end if;
    update adm.application set status = 'withdrawn' where id = a.id;
    update adm.merit_entry set released = true where application_id = a.id and result = 'allotted';
    update adm.booking set status = 'cancelled' where application_id = a.id and status = 'booked';
    if a.lead_id is not null then update adm.lead set stage = 'lost', lost_reason = 'other', next_follow_up_at = null where id = a.lead_id and stage <> 'admitted'; end if;
  elsif p_approve and r.kind = 'refund' then
    select * into pm from adm.payment where id = r.payment_id for update;
    v_amt := least(coalesce(p_amount, pm.amount), pm.amount);
    if v_amt <= 0 then raise exception 'Enter the amount to refund'; end if;
    update adm.payment set refund_approved_at = now(), refund_amount = v_amt where id = pm.id;
    if pm.fin_public_id is not null then
      update fin.fee_pay_order set refund_due = refund_due + v_amt,
             failure_reason = left('Refund approved by Admissions: ' || coalesce(nullif(btrim(p_note), ''), r.reason), 200)
       where public_id = pm.fin_public_id and status = 'paid';
      insert into fin.fee_pay_event (org_id, order_id, kind, detail)
      select f.org_id, f.id, 'refund_approved', jsonb_build_object('amount', v_amt, 'by', 'admissions', 'request', r.id) from fin.fee_pay_order f where f.public_id = pm.fin_public_id;
    end if;
  end if;
  update adm.request set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(btrim(p_note), ''), refund_amount = case when r.kind = 'refund' and p_approve then v_amt end where id = r.id;
end $$;

create or replace function adm.office_request(p_org uuid, p_app bigint, p_kind text, p_reason text, p_payment bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a adm.application;
begin
  if not adm.has_role(p_org, 'counsellor') or not adm._app_ok(p_org, p_app) then raise exception 'Only counsellors and admissions heads record requests'; end if;
  select * into a from adm.application where id = p_app;
  return adm._raise_request(a, p_kind, p_reason, p_payment, 'office');
end $$;

-- ============================================================ 6. Admit into CampusTwin
create or replace function adm.ct_classes(p_org uuid) returns table (class_id bigint, class_name text, school_id bigint, school_name text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name::text, s.id, s.name::text from public.class c join public.school s on s.id = c.school_id join core.organisation o on o.id = s.org_id
   where adm.has_role(p_org, 'head') and o.account_id = core.account_of_org(p_org)
   order by s.name, c.name
$$;

-- Programme set-up for the hand-off: which CampusTwin class the admitted students join, and the seat-acceptance fee.
create or replace function adm.set_programme_admit(p_org uuid, p_programme bigint, p_class bigint, p_accept_fee integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes programmes'; end if;
  if p_class is not null and not exists (select 1 from adm.ct_classes(p_org) c where c.class_id = p_class) then raise exception 'Choose a CampusTwin class of this account'; end if;
  update adm.programme set ct_class_id = p_class, accept_fee = p_accept_fee where id = p_programme and org_id = p_org;
  if not found then raise exception 'Unknown programme'; end if;
end $$;

-- Everything the Admit screen needs: the class and its sections, recent admission numbers, and what is still missing.
create or replace function adm.admit_options(p_org uuid, p_offer bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare o adm.offer; a adm.application; v_class bigint; v_school bigint;
begin
  if not adm.has_role(p_org, 'head') then return null; end if;
  select * into o from adm.offer where id = p_offer and org_id = p_org;
  if o.id is null then return null; end if;
  select * into a from adm.application where id = o.application_id;
  select ct_class_id into v_class from adm.programme where id = o.programme_id;
  select c.school_id into v_school from public.class c where c.id = v_class;
  return jsonb_build_object(
    'offer_status', o.status, 'class_id', v_class, 'class', (select name from public.class where id = v_class), 'school_id', v_school,
    'school', (select name from public.school where id = v_school),
    'linked', v_class is not null and exists (select 1 from adm.ct_classes(p_org) c where c.class_id = v_class),
    'sections', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by x.name) from public.section x where x.class_id = v_class and x.school_id = v_school), '[]'::jsonb),
    'recent_numbers', coalesce((select jsonb_agg(n) from (select st.admission_no n from public.student st where st.school_id = v_school order by st.id desc limit 5) z), '[]'::jsonb),
    'missing', to_jsonb(array_remove(array[
        case when o.status <> 'accepted' then 'The offer is not accepted yet' end,
        case when not a.docs_ok then 'Not every needed document is approved' end,
        case when o.accept_fee > 0 and not exists (select 1 from adm.payment x where x.application_id = a.id and x.purpose = 'acceptance' and x.status in ('paid', 'waived'))
             then 'Seat-acceptance fee not paid' end,
        case when a.dob is null then 'No date of birth' end], null)));
end $$;

-- p: {offer_id, section_id, admission_no, roll, allow_duplicate}
create or replace function adm.admit(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o adm.offer; a adm.application; pr adm.programme; v_school bigint; v_year bigint; v_enq bigint; r jsonb; v_student bigint; v_email text;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head admits'; end if;
  select * into o from adm.offer where id = (p ->> 'offer_id')::bigint and org_id = p_org for update;
  if o.id is null then raise exception 'Unknown offer'; end if;
  if o.status <> 'accepted' then raise exception 'Only an accepted offer can be admitted'; end if;
  select * into a from adm.application where id = o.application_id for update;
  if a.student_id is not null then raise exception 'Already admitted'; end if;
  if o.accept_fee > 0 and not exists (select 1 from adm.payment x where x.application_id = a.id and x.purpose = 'acceptance' and x.status in ('paid', 'waived')) then
    raise exception 'The seat-acceptance fee is not paid';
  end if;
  select * into pr from adm.programme where id = o.programme_id;
  if pr.ct_class_id is null or not exists (select 1 from adm.ct_classes(p_org) c where c.class_id = pr.ct_class_id) then
    raise exception 'Link programme % to its CampusTwin class first (Programmes)', pr.code;
  end if;
  select c.school_id into v_school from public.class c where c.id = pr.ct_class_id;
  v_year := public.admission_year(v_school);
  if v_year is null then raise exception 'The campus has no academic year to admit into'; end if;
  select email into v_email from adm.applicant where id = a.applicant_id;
  -- the bridge row CampusTwin's admit works on (status applied: no message to the family until "admitted")
  insert into public.admission_enquiry (school_id, academic_year_id, class_id, child_name, date_of_birth, guardian_name, phone, email, address, previous_school,
                                        message, source, status, consent_at, consent_by, score, score_note)
  values (v_school, v_year, pr.ct_class_id, left(a.full_name, 80), a.dob, left(coalesce(a.parent_name, a.full_name), 80), left(coalesce(a.parent_phone, a.phone), 16),
          left(v_email, 120), left(a.address, 300), left(nullif(concat_ws(', ', a.last_exam, a.last_exam_board), ''), 120),
          left('From Eternity Admissions: ' || a.app_no || ', offer ' || o.offer_no, 500), 'online', 'applied', a.consent_at, 'Eternity Admissions portal', null,
          left('Admissions ' || a.app_no, 200))
  returning id into v_enq;
  r := app._admit_enquiry_at(v_school, v_enq, (p ->> 'section_id')::bigint, p ->> 'admission_no', nullif(p ->> 'roll', '')::int, coalesce((p ->> 'allow_duplicate')::boolean, false));
  v_student := (r ->> 'student_id')::bigint;
  -- what CampusTwin's admit does not carry: the student's own email and gender, quota and category, the qualifying exam
  update public.student set email = coalesce(email, lower(v_email)), gender = coalesce(gender, a.gender::public.gender_type) where id = v_student;
  update public.student_profile set admission_quota = left(initcap(o.quota) || ' quota, ' || upper(o.seat_category) || ' seat' || case when a.category is not null then ' (' || upper(a.category) || ')' else '' end, 80),
         admission_programme = left(pr.name, 120), qual_exam = left(a.last_exam, 80), qual_board = left(a.last_exam_board, 80),
         qual_percent = a.last_exam_pct, prev_percent = coalesce(prev_percent, a.last_exam_pct), father_name = coalesce(father_name, left(a.parent_name, 120))
   where student_id = v_student;
  update adm.offer set status = 'admitted', student_id = v_student, decided_at = now() where id = o.id;
  update adm.application set student_id = v_student, admitted_at = now() where id = a.id;
  if a.lead_id is not null then
    update adm.lead set stage = 'admitted', next_follow_up_at = null where id = a.lead_id;
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
    values (p_org, a.lead_id, auth.uid(), adm._actor_name(), 'system',
            left('Admitted into CampusTwin: admission no ' || (r ->> 'admission_no') || ', ' || pr.code, 1000), jsonb_build_object('student_id', v_student, 'offer_id', o.id));
  end if;
  insert into adm.admit_log (org_id, application_id, offer_id, school_id, enquiry_id, student_id, admission_no, section_id, by_id)
  values (p_org, a.id, o.id, v_school, v_enq, v_student, r ->> 'admission_no', (p ->> 'section_id')::bigint, auth.uid());
  return r || jsonb_build_object('school_id', v_school, 'email', v_email);
end $$;

-- ============================================================ 7. original documents received and returned
create or replace function adm.record_handover(p_org uuid, p_app bigint, p_items text[], p_action text, p_note text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare x text; n int := 0;
begin
  if not adm.has_role(p_org, 'verifier') and not adm.has_role(p_org, 'counsellor') or not adm._app_ok(p_org, p_app) then raise exception 'You cannot record documents for this application'; end if;
  if p_action not in ('received', 'returned') then raise exception 'Choose received or returned'; end if;
  foreach x in array coalesce(p_items, '{}') loop
    if char_length(btrim(x)) < 2 then continue; end if;
    insert into adm.handover (org_id, application_id, item, action, note, by_id, by_name) values (p_org, p_app, left(btrim(x), 120), p_action, nullif(btrim(p_note), ''), auth.uid(), adm._actor_name());
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Choose at least one document'; end if;
  return n;
end $$;

-- ============================================================ 8. office lists
create or replace function adm.offer_list(p_org uuid, p_status text default null)
returns table (id bigint, offer_no text, status text, application_id bigint, app_no text, full_name text, programme text, quota text, seat_category text,
               expires_on date, admit_by date, accept_fee integer, fee_paid boolean, made_by_kind text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.id, o.offer_no, o.status, a.id, a.app_no, a.full_name, p.code, o.quota, o.seat_category, o.expires_on, o.admit_by, o.accept_fee,
         exists (select 1 from adm.payment x where x.application_id = a.id and x.purpose = 'acceptance' and x.status in ('paid', 'waived')), o.made_by_kind, o.created_at
    from adm.offer o join adm.application a on a.id = o.application_id join adm.programme p on p.id = o.programme_id
   where o.org_id = p_org and o.cycle_id = adm._current_cycle(p_org) and (p_status is null or o.status = p_status)
     and (p_org in (select adm.orgs_seeing_all()) or a.programme1_id in (select adm.my_scope_programmes()))
   order by o.created_at desc limit 2000
$$;

-- Admissions settings for offers (head).
create or replace function adm.set_offer_settings(p_org uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes offer settings'; end if;
  update adm.settings set offer_days = coalesce(nullif(p ->> 'offer_days', '')::int, offer_days), admit_days = coalesce(nullif(p ->> 'admit_days', '')::int, admit_days),
         auto_waitlist = coalesce((p ->> 'auto_waitlist')::boolean, auto_waitlist), offer_needs_approval = coalesce((p ->> 'offer_needs_approval')::boolean, offer_needs_approval),
         letter_signatory = case when p ? 'letter_signatory' then nullif(btrim(p ->> 'letter_signatory'), '') else letter_signatory end,
         letter_terms = case when p ? 'letter_terms' then nullif(btrim(p ->> 'letter_terms'), '') else letter_terms end
   where org_id = p_org;
end $$;

-- ============================================================ 9. the daily job
do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('adm-offers', '45 18 * * *', 'select adm.expire_offers()');   -- 00:15 IST
  end if;
exception when others then raise notice 'adm-offers job not scheduled: %', sqlerrm;
end $c$;

-- ============================================================ 10. row security and grants
alter table adm.offer enable row level security;
alter table adm.request enable row level security;
alter table adm.admit_log enable row level security;
alter table adm.handover enable row level security;
drop policy if exists offer_read on adm.offer;
create policy offer_read on adm.offer for select to authenticated using (application_id in (select a.id from adm.application a where a.id = offer.application_id));
drop policy if exists request_read on adm.request;
create policy request_read on adm.request for select to authenticated using (application_id in (select a.id from adm.application a where a.id = request.application_id));
drop policy if exists admit_log_read on adm.admit_log;
create policy admit_log_read on adm.admit_log for select to authenticated using (adm.has_role(org_id, 'viewer'));
drop policy if exists handover_read on adm.handover;
create policy handover_read on adm.handover for select to authenticated using (application_id in (select a.id from adm.application a where a.id = handover.application_id));

revoke all on adm.offer, adm.request, adm.admit_log, adm.handover from public, anon, authenticated;
grant select on adm.offer, adm.request, adm.admit_log, adm.handover to authenticated;
grant all on adm.offer, adm.request, adm.admit_log, adm.handover to service_role;
grant usage, select on all sequences in schema adm to authenticated, service_role;

revoke execute on all functions in schema adm from public, anon;
revoke execute on function adm._live_offer(bigint), adm._make_offer(uuid, jsonb, text), adm._release(adm.offer, text, text), adm._accept(adm.offer, text),
  adm._fee_due(bigint, text), adm._on_paid(bigint), adm._raise_request(adm.application, text, text, bigint, text), adm.expire_offers(),
  adm.portal_offers(text, text, bigint), adm.portal_offer_respond(text, text, bigint, boolean), adm.portal_request(text, text, bigint, text, text, bigint),
  adm._seat_taken(bigint) from authenticated;
grant execute on function adm.portal_offers(text, text, bigint), adm.portal_offer_respond(text, text, bigint, boolean), adm.portal_request(text, text, bigint, text, text, bigint),
  adm.expire_offers() to service_role;
grant execute on function adm.make_offer(uuid, jsonb), adm.offers_from_round(uuid, bigint, date), adm.approve_offer(uuid, bigint), adm.withdraw_offer(uuid, bigint, text),
  adm.accept_at_office(uuid, bigint), adm.decide_request(uuid, bigint, boolean, text, integer), adm.office_request(uuid, bigint, text, text, bigint),
  adm.ct_classes(uuid), adm.set_programme_admit(uuid, bigint, bigint, integer), adm.admit_options(uuid, bigint), adm.admit(uuid, jsonb),
  adm.record_handover(uuid, bigint, text[], text, text), adm.offer_list(uuid, text), adm.set_offer_settings(uuid, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
