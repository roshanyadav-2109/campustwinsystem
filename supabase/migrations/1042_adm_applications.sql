-- Eternity Admissions, package C part 1 (1042): application forms and the applicant portal. Needs 1040, 1041. Idempotent.
-- Self-test: scripts/test-1042.sql.
--   * A FORM (head): which programmes it is for, open dates, extra questions (a small form builder: text, long text, number, date,
--     choice, yes/no), the documents it will ask for (uploads come in part 2), the application fee shown (paid through Finance, part 2).
--     Every form asks the standard college fields itself: name, birth date, gender, mobile, email, category (General/OBC/SC/ST/EWS),
--     PwD, domicile state, last exam with board, marks or "result awaited", entrance exam and score, up to three programme choices,
--     hostel and transport interest, address, parent's name and mobile.
--   * APPLICANTS never get an Eternity login. They sign in on /apply/<public code> with their email and a 6-digit one-time code
--     (hashed, 10 minutes, 5 tries, at most 5 codes an hour per email). No message is sent by Eternity yet: in the DEMO database
--     (sandbox.marker) the code comes back to the page; on live the page says codes cannot be sent until the institution connects
--     its email provider. A session is a random token (only its SHA-256 is kept), 7 days. Every portal function runs with the
--     service key and takes the token (the app keeps it in an httpOnly cookie).
--   * Save and continue: an application is a DRAFT until submitted; submitting checks the required fields, gives the number
--     (A27-00001), links the applicant's enquiry (or makes one, consent from the portal tick) and moves it to "applied".
--   * The office (row security like enquiries: scope by the first-choice programme) reviews: under review, verified (verifier or
--     head), rejected (with a reason, head), and can return it to the applicant for changes.
begin;

-- ============================================================ 1. tables
create table if not exists adm.form (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  cycle_id      bigint not null references adm.cycle(id) on delete restrict,
  name          text not null check (char_length(btrim(name)) between 2 and 120),
  programme_ids bigint[] not null default '{}',             -- empty = every open programme
  instructions  text check (instructions is null or char_length(instructions) <= 3000),
  fields        jsonb not null default '[]'::jsonb check (jsonb_typeof(fields) = 'array' and jsonb_array_length(fields) <= 60 and pg_column_size(fields) <= 40000),
  documents     jsonb not null default '[]'::jsonb check (jsonb_typeof(documents) = 'array' and jsonb_array_length(documents) <= 30),
  fee           integer check (fee is null or fee between 0 and 100000),   -- whole rupees; null = the first-choice programme's fee
  opens_on      date,
  closes_on     date,
  is_open       boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists adm_form_org on adm.form (org_id, cycle_id);
create index if not exists adm_form_cycle on adm.form (cycle_id);

create table if not exists adm.applicant (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  email        text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 160),
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz,
  unique (org_id, email)
);

create table if not exists adm.applicant_code (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  email      text not null,
  code_hash  text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',
  tries      smallint not null default 0,
  used_at    timestamptz
);
create index if not exists adm_applicant_code_email on adm.applicant_code (org_id, email, created_at desc);

create table if not exists adm.applicant_session (
  token_hash   text primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  applicant_id bigint not null references adm.applicant(id) on delete cascade,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '7 days'
);
create index if not exists adm_applicant_session_applicant on adm.applicant_session (applicant_id);
create index if not exists adm_applicant_session_org on adm.applicant_session (org_id);

create table if not exists adm.application (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  cycle_id         bigint not null references adm.cycle(id) on delete restrict,
  form_id          bigint not null references adm.form(id) on delete restrict,
  applicant_id     bigint not null references adm.applicant(id) on delete restrict,
  lead_id          bigint references adm.lead(id) on delete set null,
  app_no           text,
  status           text not null default 'draft' check (status in ('draft', 'submitted', 'returned', 'under_review', 'verified', 'rejected', 'withdrawn')),
  full_name        text check (full_name is null or char_length(full_name) <= 120),
  dob              date,
  gender           text check (gender in ('female', 'male', 'other')),
  phone            text check (phone is null or phone ~ '^[0-9]{8,15}$'),
  category         text check (category in ('general', 'obc', 'sc', 'st', 'ews')),
  pwd              boolean not null default false,
  domicile_state   text check (domicile_state is null or char_length(domicile_state) <= 60),
  address          text check (address is null or char_length(address) <= 400),
  parent_name      text check (parent_name is null or char_length(parent_name) <= 120),
  parent_phone     text check (parent_phone is null or parent_phone ~ '^[0-9]{8,15}$'),
  last_exam        text check (last_exam is null or char_length(last_exam) <= 80),
  last_exam_board  text check (last_exam_board is null or char_length(last_exam_board) <= 80),
  last_exam_pct    numeric(5,2) check (last_exam_pct is null or last_exam_pct between 0 and 100),
  result_awaited   boolean not null default false,
  entrance_exam    text check (entrance_exam is null or char_length(entrance_exam) <= 60),
  entrance_score   text check (entrance_score is null or char_length(entrance_score) <= 30),
  programme1_id    bigint references adm.programme(id) on delete set null,
  programme2_id    bigint references adm.programme(id) on delete set null,
  programme3_id    bigint references adm.programme(id) on delete set null,
  wants_hostel     boolean not null default false,
  wants_transport  boolean not null default false,
  answers          jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object' and pg_column_size(answers) <= 40000),
  consent_at       timestamptz,
  consent_version  integer,
  submitted_at     timestamptz,
  reviewed_by      uuid,
  reviewed_at      timestamptz,
  review_note      text check (review_note is null or char_length(review_note) <= 1000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (form_id, applicant_id),
  unique (org_id, app_no)
);
create index if not exists adm_application_list on adm.application (org_id, cycle_id, status, submitted_at desc);
create index if not exists adm_application_applicant on adm.application (applicant_id);
create index if not exists adm_application_lead on adm.application (lead_id);
create index if not exists adm_application_p1 on adm.application (programme1_id);
create index if not exists adm_application_p2 on adm.application (programme2_id);
create index if not exists adm_application_p3 on adm.application (programme3_id);
create index if not exists adm_application_form on adm.application (form_id);
create index if not exists adm_application_cycle on adm.application (cycle_id);

select adm.audit_attach('adm.form'), adm.attach_write_guard('adm.form');
select adm.audit_attach('adm.application'), adm.attach_write_guard('adm.application');
select adm.attach_write_guard('adm.applicant');
-- sign-in bookkeeping: no trail (it would hold one row per code), always writable
drop trigger if exists audit_change on adm.applicant;
drop trigger if exists audit_change on adm.applicant_code;
drop trigger if exists audit_change on adm.applicant_session;
drop trigger if exists write_guard on adm.applicant_code;
drop trigger if exists write_guard on adm.applicant_session;

create or replace function adm.form_touch() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists form_touch on adm.form;
create trigger form_touch before update on adm.form for each row execute function adm.form_touch();
drop trigger if exists application_touch on adm.application;
create trigger application_touch before update on adm.application for each row execute function adm.form_touch();

-- ============================================================ 2. forms (head)
-- p: {id?, name, programme_ids[], instructions, fields[{key,label,type,required,options[]}], documents[{kind,label,required}], fee, opens_on, closes_on, is_open}
create or replace function adm.save_form(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; v_cycle bigint := adm._current_cycle(p_org); f jsonb; v_keys text[] := '{}'; v_progs bigint[];
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes application forms'; end if;
  if v_cycle is null then raise exception 'Set the current admission cycle in Settings first'; end if;
  if jsonb_typeof(coalesce(p -> 'fields', '[]')) <> 'array' or jsonb_typeof(coalesce(p -> 'documents', '[]')) <> 'array' then raise exception 'Fields must be a list'; end if;
  for f in select * from jsonb_array_elements(coalesce(p -> 'fields', '[]')) loop
    if coalesce(f ->> 'key', '') !~ '^[a-z][a-z0-9_]{0,39}$' then raise exception 'A question has no valid key'; end if;
    if f ->> 'key' = any (v_keys) then raise exception 'Two questions have the key %', f ->> 'key'; end if;
    v_keys := v_keys || (f ->> 'key');
    if char_length(btrim(coalesce(f ->> 'label', ''))) not between 2 and 200 then raise exception 'Every question needs a label'; end if;
    if coalesce(f ->> 'type', '') not in ('text', 'textarea', 'number', 'date', 'select', 'yesno') then raise exception 'Unknown question type %', f ->> 'type'; end if;
    if f ->> 'type' = 'select' and coalesce(jsonb_array_length(f -> 'options'), 0) < 2 then raise exception 'A choice question needs at least two options'; end if;
  end loop;
  select coalesce(array_agg(distinct x::bigint), '{}') into v_progs from jsonb_array_elements_text(coalesce(p -> 'programme_ids', '[]')) x;
  if exists (select 1 from unnest(v_progs) x where not exists (select 1 from adm.programme where id = x and org_id = p_org)) then raise exception 'Unknown programme'; end if;
  if v_id is null then
    insert into adm.form (org_id, cycle_id, name, programme_ids, instructions, fields, documents, fee, opens_on, closes_on, is_open)
    values (p_org, v_cycle, btrim(p ->> 'name'), v_progs, nullif(btrim(p ->> 'instructions'), ''), coalesce(p -> 'fields', '[]'), coalesce(p -> 'documents', '[]'),
            nullif(p ->> 'fee', '')::int, nullif(p ->> 'opens_on', '')::date, nullif(p ->> 'closes_on', '')::date, coalesce((p ->> 'is_open')::boolean, false))
    returning id into v_id;
  else
    update adm.form set name = btrim(p ->> 'name'), programme_ids = v_progs, instructions = nullif(btrim(p ->> 'instructions'), ''),
           fields = coalesce(p -> 'fields', '[]'), documents = coalesce(p -> 'documents', '[]'), fee = nullif(p ->> 'fee', '')::int,
           opens_on = nullif(p ->> 'opens_on', '')::date, closes_on = nullif(p ->> 'closes_on', '')::date, is_open = coalesce((p ->> 'is_open')::boolean, false)
     where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown form'; end if;
  end if;
  return v_id;
end $$;

-- ============================================================ 3. the portal (service role only; every call names the institution's public code)
create or replace function adm._org_by_code(p_code text) returns uuid
language sql stable security definer set search_path = '' as $$
  select s.org_id from adm.settings s where s.public_code = lower(btrim(coalesce(p_code, ''))) and adm.subscribed(s.org_id)
$$;

create or replace function adm._is_demo() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v boolean := false;
begin
  if to_regclass('sandbox.marker') is null then return false; end if;
  execute 'select exists (select 1 from sandbox.marker)' into v;
  return coalesce(v, false);
end $$;

-- A one-time code for an email. Returns {sent:false, demo_code} in the demo database, {sent:false, reason:'no_sender'} on live (no
-- provider connected: nothing can be sent yet). Too many codes: an error.
create or replace function adm.portal_code_request(p_code text, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := adm._org_by_code(p_code); v_email text := lower(btrim(coalesce(p_email, ''))); v_otp text;
begin
  if v_org is null then raise exception 'This application portal is not open'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 160 then raise exception 'Enter a valid email'; end if;
  if (select count(*) from adm.applicant_code c where c.org_id = v_org and c.email = v_email and c.created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Too many codes asked for this email. Try again in an hour';
  end if;
  v_otp := lpad((floor(random() * 1000000))::int::text, 6, '0');
  insert into adm.applicant_code (org_id, email, code_hash) values (v_org, v_email, encode(extensions.digest(v_org::text || ':' || v_email || ':' || v_otp, 'sha256'), 'hex'));
  if adm._is_demo() then return jsonb_build_object('sent', false, 'demo_code', v_otp); end if;
  return jsonb_build_object('sent', false, 'reason', 'no_sender');
end $$;

-- Check the code; make the applicant on first sign-in; open a session. Returns the session token (only its hash is kept).
create or replace function adm.portal_sign_in(p_code text, p_email text, p_otp text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := adm._org_by_code(p_code); v_email text := lower(btrim(coalesce(p_email, ''))); c adm.applicant_code; v_app bigint; v_token text;
begin
  if v_org is null then raise exception 'This application portal is not open'; end if;
  select * into c from adm.applicant_code where org_id = v_org and email = v_email and used_at is null and expires_at > now()
   order by created_at desc limit 1 for update;
  if c.id is null then raise exception 'The code has expired. Ask for a new one'; end if;
  if c.tries >= 5 then raise exception 'Too many wrong codes. Ask for a new one'; end if;
  if c.code_hash <> encode(extensions.digest(v_org::text || ':' || v_email || ':' || btrim(coalesce(p_otp, '')), 'sha256'), 'hex') then
    update adm.applicant_code set tries = tries + 1 where id = c.id;
    return null;
  end if;
  update adm.applicant_code set used_at = now() where id = c.id;
  insert into adm.applicant (org_id, email) values (v_org, v_email) on conflict (org_id, email) do update set last_seen_at = now() returning id into v_app;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into adm.applicant_session (token_hash, org_id, applicant_id) values (encode(extensions.digest(v_token, 'sha256'), 'hex'), v_org, v_app);
  delete from adm.applicant_session where applicant_id = v_app and expires_at < now();
  return v_token;
end $$;

create or replace function adm._session(p_code text, p_token text) returns adm.applicant_session
language sql stable security definer set search_path = '' as $$
  select s from adm.applicant_session s
   where s.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') and s.expires_at > now()
     and s.org_id = adm._org_by_code(p_code)
$$;

create or replace function adm.portal_sign_out(p_code text, p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from adm.applicant_session where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
$$;

-- The portal's public face: the institution, its open forms and their programmes. No session needed.
create or replace function adm.portal_public(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when s.org_id is null or not adm.subscribed(s.org_id) then null else jsonb_build_object(
    'name', coalesce(s.brand_name, s.display_name), 'consent_text', s.consent_text, 'contact_email', s.contact_email, 'phone', s.phone,
    'forms', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'closes_on', f.closes_on,
                         'programmes', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'campus', p.campus, 'fee', p.app_fee) order by p.sort, p.name), '[]'::jsonb)
                                          from adm.programme p where p.org_id = s.org_id and p.is_open and (cardinality(f.programme_ids) = 0 or p.id = any (f.programme_ids))))
                       order by f.name)
                       from adm.form f where f.org_id = s.org_id and f.cycle_id = adm._current_cycle(s.org_id) and f.is_open
                        and (f.opens_on is null or f.opens_on <= adm.today()) and (f.closes_on is null or f.closes_on >= adm.today())), '[]'::jsonb)) end
  from adm.settings s where s.public_code = lower(btrim(coalesce(p_code, '')))
$$;

-- The signed-in applicant: email and their applications (any status).
create or replace function adm.portal_me(p_code text, p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s adm.applicant_session := adm._session(p_code, p_token);
begin
  if s.token_hash is null then return null; end if;
  return jsonb_build_object('email', (select email from adm.applicant where id = s.applicant_id),
    'applications', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'form_id', a.form_id, 'form', f.name, 'app_no', a.app_no, 'status', a.status,
                     'programme', p.name, 'submitted_at', a.submitted_at, 'review_note', case when a.status in ('returned', 'rejected') then a.review_note end) order by a.created_at)
             from adm.application a join adm.form f on f.id = a.form_id left join adm.programme p on p.id = a.programme1_id
            where a.applicant_id = s.applicant_id), '[]'::jsonb));
end $$;

-- One form with the applicant's own application on it (or null), for the form page.
create or replace function adm.portal_form(p_code text, p_token text, p_form bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s adm.applicant_session := adm._session(p_code, p_token); f adm.form; a adm.application;
begin
  if s.token_hash is null then return null; end if;
  select * into f from adm.form where id = p_form and org_id = s.org_id;
  if f.id is null then return null; end if;
  select * into a from adm.application where form_id = f.id and applicant_id = s.applicant_id;
  if a.id is null and not (f.is_open and (f.opens_on is null or f.opens_on <= adm.today()) and (f.closes_on is null or f.closes_on >= adm.today())) then return null; end if;
  return jsonb_build_object(
    'form', jsonb_build_object('id', f.id, 'name', f.name, 'instructions', f.instructions, 'fields', f.fields, 'documents', f.documents, 'fee', f.fee, 'closes_on', f.closes_on),
    'programmes', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'campus', p.campus, 'fee', p.app_fee, 'eligibility', p.eligibility) order by p.sort, p.name), '[]'::jsonb)
                     from adm.programme p where p.org_id = s.org_id and p.is_open and (cardinality(f.programme_ids) = 0 or p.id = any (f.programme_ids))),
    'application', case when a.id is null then null else to_jsonb(a) - 'org_id' - 'reviewed_by' - 'lead_id' - 'applicant_id' end,
    'email', (select email from adm.applicant where id = s.applicant_id));
end $$;

-- Save (draft) or submit. p: the standard fields + programme1_id..3 + answers{} + consent (on submit).
create or replace function adm.portal_save(p_code text, p_token text, p_form bigint, p jsonb, p_submit boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s adm.applicant_session := adm._session(p_code, p_token); f adm.form; a adm.application; v_ans jsonb := '{}'::jsonb; q jsonb; v_missing text[] := '{}';
        v_p1 bigint; v_p2 bigint; v_p3 bigint; v_email text; v_lead jsonb; v_lead_id bigint; v_no text; v_ver int; v_phone text;
begin
  if s.token_hash is null then raise exception 'Your session has ended. Sign in again'; end if;
  select * into f from adm.form where id = p_form and org_id = s.org_id;
  if f.id is null then raise exception 'Unknown form'; end if;
  if not adm.writable(s.org_id) then raise exception 'Applications are closed'; end if;
  select * into a from adm.application where form_id = f.id and applicant_id = s.applicant_id for update;
  if a.id is null and not (f.is_open and (f.opens_on is null or f.opens_on <= adm.today()) and (f.closes_on is null or f.closes_on >= adm.today())) then
    raise exception 'This form is closed';
  end if;
  if a.id is not null and a.status not in ('draft', 'returned') then raise exception 'This application has been submitted and cannot be changed'; end if;
  -- programmes: only those the form offers, open, different from each other
  v_p1 := (select id from adm.programme where org_id = s.org_id and is_open and id = nullif(p ->> 'programme1_id', '')::bigint and (cardinality(f.programme_ids) = 0 or id = any (f.programme_ids)));
  v_p2 := (select id from adm.programme where org_id = s.org_id and is_open and id = nullif(p ->> 'programme2_id', '')::bigint and (cardinality(f.programme_ids) = 0 or id = any (f.programme_ids)) and id is distinct from v_p1);
  v_p3 := (select id from adm.programme where org_id = s.org_id and is_open and id = nullif(p ->> 'programme3_id', '')::bigint and (cardinality(f.programme_ids) = 0 or id = any (f.programme_ids)) and id is distinct from v_p1 and id is distinct from v_p2);
  -- the form's own questions: only its keys are kept, values as text (max 2,000 letters)
  for q in select * from jsonb_array_elements(f.fields) loop
    if coalesce(p -> 'answers' ->> (q ->> 'key'), '') <> '' then
      v_ans := v_ans || jsonb_build_object(q ->> 'key', left(p -> 'answers' ->> (q ->> 'key'), 2000));
    elsif p_submit and coalesce((q ->> 'required')::boolean, false) then
      v_missing := v_missing || (q ->> 'label');
    end if;
  end loop;
  v_phone := adm._norm_phone(p ->> 'phone');
  if v_phone is not null and v_phone !~ '^[0-9]{8,15}$' then raise exception 'Enter a valid mobile number'; end if;
  if a.id is null then
    insert into adm.application (org_id, cycle_id, form_id, applicant_id) values (s.org_id, f.cycle_id, f.id, s.applicant_id) returning * into a;
  end if;
  update adm.application set
    full_name = nullif(btrim(left(p ->> 'full_name', 120)), ''), dob = nullif(p ->> 'dob', '')::date,
    gender = case when p ->> 'gender' in ('female', 'male', 'other') then p ->> 'gender' end, phone = v_phone,
    category = case when p ->> 'category' in ('general', 'obc', 'sc', 'st', 'ews') then p ->> 'category' end,
    pwd = coalesce((p ->> 'pwd')::boolean, false), domicile_state = nullif(btrim(left(p ->> 'domicile_state', 60)), ''),
    address = nullif(btrim(left(p ->> 'address', 400)), ''), parent_name = nullif(btrim(left(p ->> 'parent_name', 120)), ''),
    parent_phone = case when adm._norm_phone(p ->> 'parent_phone') ~ '^[0-9]{8,15}$' then adm._norm_phone(p ->> 'parent_phone') end,
    last_exam = nullif(btrim(left(p ->> 'last_exam', 80)), ''), last_exam_board = nullif(btrim(left(p ->> 'last_exam_board', 80)), ''),
    last_exam_pct = case when p ->> 'last_exam_pct' ~ '^\d{1,3}(\.\d{1,2})?$' and (p ->> 'last_exam_pct')::numeric <= 100 then (p ->> 'last_exam_pct')::numeric end,
    result_awaited = coalesce((p ->> 'result_awaited')::boolean, false),
    entrance_exam = nullif(btrim(left(p ->> 'entrance_exam', 60)), ''), entrance_score = nullif(btrim(left(p ->> 'entrance_score', 30)), ''),
    programme1_id = v_p1, programme2_id = v_p2, programme3_id = v_p3,
    wants_hostel = coalesce((p ->> 'wants_hostel')::boolean, false), wants_transport = coalesce((p ->> 'wants_transport')::boolean, false),
    answers = v_ans
  where id = a.id returning * into a;
  if not p_submit then return jsonb_build_object('id', a.id, 'status', a.status); end if;

  -- submit: the standard fields every college needs
  if a.full_name is null or char_length(a.full_name) < 2 then v_missing := v_missing || 'Name'::text; end if;
  if a.dob is null then v_missing := v_missing || 'Date of birth'::text; end if;
  if a.gender is null then v_missing := v_missing || 'Gender'::text; end if;
  if a.phone is null then v_missing := v_missing || 'Mobile'::text; end if;
  if a.category is null then v_missing := v_missing || 'Category'::text; end if;
  if a.last_exam is null then v_missing := v_missing || 'Last exam'::text; end if;
  if a.last_exam_pct is null and not a.result_awaited then v_missing := v_missing || 'Marks (or tick "result awaited")'::text; end if;
  if a.programme1_id is null then v_missing := v_missing || 'First choice of programme'::text; end if;
  if cardinality(v_missing) > 0 then raise exception 'Please fill in: %', array_to_string(v_missing, ', '); end if;
  if coalesce((p ->> 'consent')::boolean, false) is not true then raise exception 'Please tick the declaration and consent'; end if;

  select email into v_email from adm.applicant where id = s.applicant_id;
  select consent_version into v_ver from adm.settings where org_id = s.org_id;
  -- the enquiry: the open one with this email or mobile in this cycle, or a new one (the portal tick is the consent)
  v_lead := adm._make_lead(s.org_id, jsonb_build_object('full_name', a.full_name, 'phone', a.phone, 'email', v_email, 'programme_id', a.programme1_id,
                                   'last_exam', a.last_exam, 'last_exam_pct', a.last_exam_pct, 'entrance_exam', a.entrance_exam, 'entrance_score', a.entrance_score,
                                   'note', 'Applied online: ' || f.name),
                           'web_form', 'ticked on the application form', false);
  v_lead_id := (v_lead ->> 'id')::bigint;
  if a.app_no is null then
    v_no := 'A' || adm._cycle_label(a.cycle_id) || '-' || lpad(adm._next_no(s.org_id, 'application', adm._cycle_label(a.cycle_id))::text, 5, '0');
  end if;
  update adm.application set status = 'submitted', submitted_at = now(), app_no = coalesce(app_no, v_no), lead_id = v_lead_id,
         consent_at = now(), consent_version = v_ver, review_note = null
   where id = a.id returning * into a;
  update adm.lead set stage = 'applied', next_follow_up_at = coalesce(next_follow_up_at, now() + interval '1 day')
   where id = v_lead_id and stage in ('new', 'contacted', 'interested', 'visit_booked', 'visited');
  insert into adm.activity (org_id, lead_id, by_name, kind, note, detail)
  values (s.org_id, v_lead_id, 'Applicant portal', 'system', 'Application ' || a.app_no || ' submitted (' || f.name || ')', jsonb_build_object('application_id', a.id));
  return jsonb_build_object('id', a.id, 'status', a.status, 'app_no', a.app_no);
end $$;

create or replace function adm.portal_withdraw(p_code text, p_token text, p_application bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare s adm.applicant_session := adm._session(p_code, p_token);
begin
  if s.token_hash is null then raise exception 'Your session has ended. Sign in again'; end if;
  update adm.application set status = 'withdrawn' where id = p_application and applicant_id = s.applicant_id and status in ('draft', 'submitted', 'returned', 'under_review');
  if not found then raise exception 'This application cannot be withdrawn now'; end if;
end $$;

-- ============================================================ 4. the office's review
-- under_review (verifier or head), verified (verifier or head), returned to the applicant for changes (verifier or head, note needed),
-- rejected (head, note needed).
create or replace function adm.review_application(p_org uuid, p_application bigint, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare a adm.application;
begin
  if not adm.has_role(p_org, 'verifier') then raise exception 'Only verifiers and admissions heads review applications'; end if;
  select * into a from adm.application where id = p_application and org_id = p_org for update;
  if a.id is null or not (p_org in (select adm.orgs_seeing_all()) or a.programme1_id in (select adm.my_scope_programmes())) then raise exception 'Unknown application'; end if;
  if p_status not in ('under_review', 'verified', 'returned', 'rejected') then raise exception 'Unknown status'; end if;
  if p_status = 'rejected' and not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head rejects an application'; end if;
  if p_status in ('returned', 'rejected') and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Say why, for the applicant'; end if;
  if a.status not in ('submitted', 'under_review', 'verified', 'returned') then raise exception 'This application is %', a.status; end if;
  update adm.application set status = p_status, reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(btrim(p_note), '') where id = a.id;
  if a.lead_id is not null then
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
    values (p_org, a.lead_id, auth.uid(), adm._actor_name(), 'system',
            'Application ' || a.app_no || ': ' || replace(p_status, '_', ' ') || coalesce(' (' || nullif(btrim(p_note), '') || ')', ''), jsonb_build_object('application_id', a.id));
  end if;
end $$;

-- ============================================================ 4b. fix (1041): the source key function ran with an empty search path
create or replace function adm.new_source_key(p_org uuid, p_source bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v text := encode(extensions.gen_random_bytes(18), 'hex');
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes sources'; end if;
  update adm.source set intake_key = v where id = p_source and org_id = p_org;
  if not found then raise exception 'Unknown source'; end if;
  return v;
end $$;

-- ============================================================ 5. row security and grants
alter table adm.form enable row level security;
alter table adm.applicant enable row level security;
alter table adm.applicant_code enable row level security;
alter table adm.applicant_session enable row level security;
alter table adm.application enable row level security;

drop policy if exists form_read on adm.form;
create policy form_read on adm.form for select to authenticated using (adm.has_role(org_id, 'viewer'));
drop policy if exists application_read on adm.application;
create policy application_read on adm.application for select to authenticated
  using (status <> 'draft' and (org_id in (select adm.orgs_seeing_all()) or programme1_id in (select adm.my_scope_programmes())));
drop policy if exists applicant_read on adm.applicant;
create policy applicant_read on adm.applicant for select to authenticated
  using (id in (select a.applicant_id from adm.application a where a.applicant_id = applicant.id));

revoke all on adm.form, adm.applicant, adm.applicant_code, adm.applicant_session, adm.application from public, anon, authenticated;
grant select on adm.form, adm.applicant, adm.application to authenticated;
grant all on adm.form, adm.applicant, adm.applicant_code, adm.applicant_session, adm.application to service_role;
grant usage, select on all sequences in schema adm to authenticated, service_role;

revoke execute on all functions in schema adm from public, anon;
revoke execute on function adm._org_by_code(text), adm._is_demo(), adm.portal_code_request(text, text), adm.portal_sign_in(text, text, text),
  adm._session(text, text), adm.portal_sign_out(text, text), adm.portal_public(text), adm.portal_me(text, text), adm.portal_form(text, text, bigint),
  adm.portal_save(text, text, bigint, jsonb, boolean), adm.portal_withdraw(text, text, bigint), adm.form_touch() from authenticated;
grant execute on function adm.portal_code_request(text, text), adm.portal_sign_in(text, text, text), adm.portal_sign_out(text, text), adm.portal_public(text),
  adm.portal_me(text, text), adm.portal_form(text, text, bigint), adm.portal_save(text, text, bigint, jsonb, boolean), adm.portal_withdraw(text, text, bigint)
  to service_role;
grant execute on function adm.save_form(uuid, jsonb), adm.review_application(uuid, bigint, text, text), adm.new_source_key(uuid, bigint) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
