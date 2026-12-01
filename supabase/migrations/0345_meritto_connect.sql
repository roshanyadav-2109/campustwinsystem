-- =============================================================================
-- Migration 0345 - Connect Meritto (formerly NoPaperForms).
-- Meritto's "Data Connect" webhook POSTs JSON to a URL. The institution pastes
-- /api/integrations/meritto/<token> there. Only CONFIRMED students are kept
-- (the rule is configurable); everything else is acknowledged and only logged.
-- A confirmed push lands in meritto_intake (the office's review queue); accepting
-- it creates a normal admission enquiry (status "applied") that goes through the
-- usual admit flow. Repeats of the same lead update the same row, never duplicate.
-- The institution comes from the token only. Raw payloads are purged after 30 days.
-- No Finance link: the token/admission fee is a note on the admission.
-- =============================================================================
begin;

alter table public.admission_enquiry drop constraint if exists admission_enquiry_source_check;
alter table public.admission_enquiry add constraint admission_enquiry_source_check
  check (source in ('walk_in', 'phone', 'online', 'referral', 'other', 'meritto'));

create or replace function app.meritto_can() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_admin_scope(), false) or coalesce(app.is_head(), false) or coalesce(app.is_erp_coordinator(), false);
$$;
revoke all on function app.meritto_can() from public, anon;
grant execute on function app.meritto_can() to authenticated, service_role;

create table if not exists public.meritto_setting (
  school_id        bigint primary key default public.current_school_id() references public.school(id) on delete cascade,
  enabled          boolean not null default false,
  token_hash       text unique,
  token_hint       text,
  header_name      text check (header_name is null or header_name ~ '^[A-Za-z][A-Za-z0-9-]{1,40}$'),
  header_hash      text,
  events           text[] not null default '{}',            -- accepted events; empty = all
  confirmed_values text[] not null default array['admission confirmed','seat confirmed','enrolled','admitted','confirmed','fee paid','token fee paid'],
  confirmed_events text[] not null default array['token fees','payment approved'],
  auto_accept      boolean not null default false,
  mapping          jsonb not null default jsonb_build_object(
    'event','event','status','status','lead_id','lead_id','application_no','application_no','child_name','name','dob','dob','gender','gender',
    'phone','phone','email','email','guardian_name','guardian_name','address','address','programme','course','campus','campus',
    'category','category','source','source','fee_amount','fee_amount','pay_ref','payment_ref','pay_date','payment_date'),
  course_map       jsonb not null default '{}'::jsonb,       -- lower(programme text) -> class id
  updated_at       timestamptz not null default now()
);

create table if not exists public.meritto_intake (
  id             bigint generated always as identity primary key,
  school_id      bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  external_id    text not null,
  event          text,
  status         text not null default 'new' check (status in ('new', 'accepted', 'merged', 'rejected')),
  child_name     text, dob date, gender text, phone text, email text, guardian_name text, address text,
  programme      text, campus text, application_no text, category text, lead_id text, source_text text,
  fee_amount     numeric(12,2), pay_ref text, pay_date date,
  class_id       bigint references public.class(id) on delete set null,
  problems       text[] not null default '{}',
  duplicate_enquiry bigint references public.admission_enquiry(id) on delete set null,
  enquiry_id     bigint references public.admission_enquiry(id) on delete set null,
  reject_reason  text,
  raw            jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (school_id, external_id)
);
create index if not exists meritto_intake_queue_idx on public.meritto_intake (school_id, status, created_at desc);
create index if not exists meritto_intake_class_idx on public.meritto_intake (class_id);
create index if not exists meritto_intake_dup_idx on public.meritto_intake (duplicate_enquiry);
create index if not exists meritto_intake_enq_idx on public.meritto_intake (enquiry_id);

create table if not exists public.meritto_log (
  id           bigint generated always as identity primary key,
  school_id    bigint not null references public.school(id) on delete cascade,
  received_at  timestamptz not null default now(),
  event        text,
  external_id  text,
  outcome      text not null check (outcome in ('imported', 'updated', 'ignored', 'rejected', 'error', 'config')),
  detail       text,
  payload      jsonb,                                         -- masked
  intake_id    bigint references public.meritto_intake(id) on delete set null
);
create index if not exists meritto_log_recent_idx on public.meritto_log (school_id, received_at desc);
create index if not exists meritto_log_intake_idx on public.meritto_log (intake_id);

alter table public.meritto_setting enable row level security;
alter table public.meritto_intake enable row level security;
alter table public.meritto_log enable row level security;
revoke all on public.meritto_setting, public.meritto_intake, public.meritto_log from anon, authenticated;
grant all on public.meritto_setting, public.meritto_intake, public.meritto_log to service_role;
-- settings (token hash inside) are read only through functions; the raw payload column is not readable
grant select (id, school_id, external_id, event, status, child_name, dob, gender, phone, email, guardian_name, address, programme, campus, application_no,
              category, lead_id, source_text, fee_amount, pay_ref, pay_date, class_id, problems, duplicate_enquiry, enquiry_id, reject_reason, created_at, updated_at)
  on public.meritto_intake to authenticated;
grant select on public.meritto_log to authenticated;
drop policy if exists meritto_intake_read on public.meritto_intake;
create policy meritto_intake_read on public.meritto_intake for select to authenticated
  using (school_id = (select public.current_school_id()) and (select app.meritto_can()));
drop policy if exists meritto_log_read on public.meritto_log;
create policy meritto_log_read on public.meritto_log for select to authenticated
  using (school_id = (select public.current_school_id()) and (select app.meritto_can()));
drop policy if exists tenant_isolation on public.meritto_intake;
create policy tenant_isolation on public.meritto_intake as restrictive for all to authenticated using (school_id = (select public.current_school_id()));
drop policy if exists tenant_isolation on public.meritto_log;
create policy tenant_isolation on public.meritto_log as restrictive for all to authenticated using (school_id = (select public.current_school_id()));

-- ---------------------------------------------------------------- helpers
create or replace function public.meritto_mask_str(s text) returns text
language sql immutable set search_path = '' as $$
  select case when s is null then null when length(s) <= 3 then '***' else left(s, 1) || repeat('*', least(greatest(length(s) - 3, 1), 12)) || right(s, 2) end;
$$;

create or replace function public.meritto_mask(p jsonb, d int default 0) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare k text; v jsonb; r jsonb := '{}'::jsonb;
begin
  if d > 6 then return to_jsonb('...'::text); end if;
  if jsonb_typeof(p) = 'object' then
    for k, v in select * from jsonb_each(p) loop
      if jsonb_typeof(v) in ('string', 'number')
         and (k ~* 'phone|mobile|contact|email|dob|birth|aadhaar|aadhar|address|pan_|_pan|^pan$'
              or (k ~* 'name' and k !~* 'course|program|campus|college|school|stage|source|status|event')) then
        r := r || jsonb_build_object(k, public.meritto_mask_str(v #>> '{}'));
      else
        r := r || jsonb_build_object(k, public.meritto_mask(v, d + 1));
      end if;
    end loop;
    return r;
  elsif jsonb_typeof(p) = 'array' then
    return coalesce((select jsonb_agg(public.meritto_mask(e, d + 1)) from (select e from jsonb_array_elements(p) e limit 50) s), '[]'::jsonb);
  end if;
  return p;
end $$;

create or replace function public.meritto_val(p jsonb, path text) returns text
language sql immutable set search_path = '' as $$
  select case when path is null or btrim(path) = '' or jsonb_typeof(p) <> 'object' then null
              else nullif(btrim(p #>> string_to_array(btrim(path), '.')), '') end;
$$;

create or replace function public.meritto_date(s text) returns date
language plpgsql immutable set search_path = '' as $$
begin
  if s is null then return null; end if;
  s := btrim(s);
  if s ~ '^\d{4}-\d{2}-\d{2}' then return left(s, 10)::date; end if;
  if s ~ '^\d{1,2}[-/.]\d{1,2}[-/.]\d{4}' then
    return make_date(substring(s from '(\d{4})')::int, split_part(regexp_replace(s, '[/.]', '-', 'g'), '-', 2)::int, split_part(regexp_replace(s, '[/.]', '-', 'g'), '-', 1)::int);
  end if;
  return null;
exception when others then return null;
end $$;

create or replace function public.meritto_phone(s text) returns text
language sql immutable set search_path = '' as $$
  with d as (select regexp_replace(coalesce(s, ''), '\D', '', 'g') x)
  select case when length(x) = 12 and x like '91%' then right(x, 10) when length(x) between 8 and 15 then x else null end from d;
$$;

-- ---------------------------------------------------------------- accept (internal)
create or replace function public.meritto_do_accept(p_intake bigint, p_class bigint, p_merge bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare i public.meritto_intake; v_year bigint; v_enq bigint; v_note text;
begin
  select * into i from public.meritto_intake where id = p_intake for update;
  if not found or i.status <> 'new' then raise exception 'This admission was already handled.' using errcode = 'P0001'; end if;
  v_note := left(concat_ws(' ', 'From Meritto (lead ' || coalesce(i.lead_id, i.external_id) || coalesce(', application ' || i.application_no, '') || ').',
    case when i.programme is not null then 'Programme: ' || i.programme || '.' end,
    case when i.campus is not null then 'Campus: ' || i.campus || '.' end,
    case when i.category is not null then 'Category: ' || i.category || '.' end,
    case when i.fee_amount is not null then 'Token/admission fee Rs ' || i.fee_amount || coalesce(' paid ' || i.pay_date::text, '') || coalesce(', ref ' || i.pay_ref, '') || '.' end), 500);
  if p_merge is not null then
    update public.admission_enquiry e set
      date_of_birth = coalesce(e.date_of_birth, i.dob), email = coalesce(nullif(e.email, ''), left(i.email, 120)),
      address = coalesce(nullif(e.address, ''), left(i.address, 300)),
      message = left(concat_ws(' | ', nullif(e.message, ''), v_note), 500),
      status = case when e.status in ('new', 'contacted', 'visit_scheduled') then 'applied' else e.status end
     where e.id = p_merge and e.school_id = i.school_id returning e.id into v_enq;
    if v_enq is null then raise exception 'That enquiry is not at this institution.' using errcode = 'P0001'; end if;
  else
    if p_class is null or not exists (select 1 from public.class c where c.id = p_class and c.school_id = i.school_id) then
      raise exception 'Choose the class or programme for this student.' using errcode = 'P0001'; end if;
    if i.phone is null then raise exception 'This student has no valid phone number. Reject it, or ask the institution to resend it with one.' using errcode = 'P0001'; end if;
    select y.id into v_year from public.academic_year y where y.school_id = i.school_id and y.is_current;
    if v_year is null then raise exception 'No current year is set up.' using errcode = 'P0001'; end if;
    insert into public.admission_enquiry (school_id, child_name, date_of_birth, class_id, guardian_name, phone, email, address, message, source, status, academic_year_id)
    values (i.school_id, left(coalesce(i.child_name, 'Unknown'), 80), i.dob, p_class, left(coalesce(i.guardian_name, 'Parent or guardian'), 80), i.phone,
            left(i.email, 120), left(i.address, 300), v_note, 'meritto', 'applied', v_year) returning id into v_enq;
  end if;
  update public.meritto_intake set status = case when p_merge is not null then 'merged' else 'accepted' end, enquiry_id = v_enq,
         class_id = coalesce(p_class, class_id), problems = '{}', updated_at = now() where id = p_intake;
  return v_enq;
end $$;
revoke all on function public.meritto_do_accept(bigint, bigint, bigint) from public, anon, authenticated;
grant execute on function public.meritto_do_accept(bigint, bigint, bigint) to service_role;

-- ---------------------------------------------------------------- ingest (the endpoint's one call)
create or replace function public.meritto_ingest(p_token text, p_header text, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s public.meritto_setting; m jsonb; items jsonb; it jsonb;
  v_ev text; v_st text; v_ext text; v_name text; v_phone text; v_email text; v_prog text; v_class bigint; v_dup bigint; v_prob text[];
  v_fee numeric; v_id bigint; v_old public.meritto_intake; v_out text; v_det text; v_mask jsonb;
  n_imp int := 0; n_upd int := 0; n_ign int := 0; n_rej int := 0;
begin
  select * into s from public.meritto_setting where enabled and token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
  if not found then return jsonb_build_object('code', 'unauthorized'); end if;
  if s.header_hash is not null and encode(extensions.digest(coalesce(p_header, ''), 'sha256'), 'hex') <> s.header_hash then
    return jsonb_build_object('code', 'unauthorized');
  end if;
  if jsonb_typeof(p_body) = 'array' then items := (select coalesce(jsonb_agg(e), '[]') from (select e from jsonb_array_elements(p_body) e limit 50) q);
  elsif jsonb_typeof(p_body) = 'object' then items := jsonb_build_array(p_body);
  else return jsonb_build_object('code', 'bad_request'); end if;
  m := s.mapping;
  for it in select * from jsonb_array_elements(items) loop
    v_out := null; v_det := null; v_id := null; v_mask := public.meritto_mask(it); v_old := null;
    v_ev := public.meritto_val(it, m ->> 'event'); v_st := public.meritto_val(it, m ->> 'status');
    v_ext := coalesce(public.meritto_val(it, m ->> 'lead_id'), public.meritto_val(it, m ->> 'application_no'));
    if jsonb_typeof(it) <> 'object' then v_out := 'rejected'; v_det := 'Not a JSON object.';
    elsif cardinality(s.events) > 0 and (v_ev is null or not exists (select 1 from unnest(s.events) e where lower(btrim(e)) = lower(v_ev))) then
      v_out := 'ignored'; v_det := 'Event not accepted' || coalesce(': ' || v_ev, '.');
    elsif not (
        (v_st is not null and exists (select 1 from unnest(s.confirmed_values) c where lower(btrim(c)) = lower(v_st)))
        or (v_ev is not null and exists (select 1 from unnest(s.confirmed_events) c where lower(btrim(c)) = lower(v_ev)))) then
      v_out := 'ignored'; v_det := 'Not confirmed' || coalesce(' (status: ' || left(v_st, 60) || ')', '.');
    elsif v_ext is null then v_out := 'rejected'; v_det := 'No lead id or application number in the push.';
    elsif octet_length(it::text) > 32768 then v_out := 'rejected'; v_det := 'Entry too large.';
    else
      v_name := left(public.meritto_val(it, m ->> 'child_name'), 80);
      v_phone := public.meritto_phone(public.meritto_val(it, m ->> 'phone'));
      v_email := lower(left(public.meritto_val(it, m ->> 'email'), 120));
      if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then v_email := null; end if;
      v_prog := left(public.meritto_val(it, m ->> 'programme'), 120);
      v_fee := nullif(regexp_replace(coalesce(public.meritto_val(it, m ->> 'fee_amount'), ''), '[^0-9.]', '', 'g'), '')::numeric;
      select * into v_old from public.meritto_intake where school_id = s.school_id and external_id = v_ext;
      v_class := null;
      if v_prog is not null then
        v_class := nullif(s.course_map ->> lower(v_prog), '')::bigint;
        if v_class is not null and not exists (select 1 from public.class c where c.id = v_class and c.school_id = s.school_id) then v_class := null; end if;
        if v_class is null then
          select c.id into v_class from public.class c where c.school_id = s.school_id and lower(btrim(c.name)) = lower(btrim(v_prog)) order by c.id limit 1;
        end if;
      end if;
      v_prob := '{}';
      if v_name is null then v_prob := array_append(v_prob, 'No student name'::text); end if;
      if v_phone is null then v_prob := array_append(v_prob, 'No valid phone number'::text); end if;
      if v_class is null then v_prob := array_append(v_prob, ('Course not recognised' || coalesce(': ' || v_prog, ''))::text); end if;
      v_dup := null;
      if v_name is not null then
        select e.id into v_dup from public.admission_enquiry e
         where e.school_id = s.school_id and lower(btrim(e.child_name)) = lower(v_name)
           and ((v_phone is not null and e.phone = v_phone) or (v_email is not null and lower(e.email) = v_email))
           and e.id is distinct from v_old.enquiry_id
         order by e.id desc limit 1;
      end if;
      if v_dup is not null then v_prob := array_append(v_prob, 'Possible duplicate of an existing enquiry'::text); end if;
      if public.meritto_val(it, m ->> 'application_no') is not null and exists (
           select 1 from public.student st where st.school_id = s.school_id and st.admission_no = public.meritto_val(it, m ->> 'application_no')) then
        v_prob := v_prob || 'Admission number already used by a student';
      end if;
      if v_old.id is null then
        insert into public.meritto_intake (school_id, external_id, event, child_name, dob, gender, phone, email, guardian_name, address, programme, campus,
                 application_no, category, lead_id, source_text, fee_amount, pay_ref, pay_date, class_id, problems, duplicate_enquiry, raw)
        values (s.school_id, v_ext, left(v_ev, 60), v_name, public.meritto_date(public.meritto_val(it, m ->> 'dob')), left(public.meritto_val(it, m ->> 'gender'), 20),
                v_phone, v_email, left(public.meritto_val(it, m ->> 'guardian_name'), 80), left(public.meritto_val(it, m ->> 'address'), 300), v_prog,
                left(public.meritto_val(it, m ->> 'campus'), 120), left(public.meritto_val(it, m ->> 'application_no'), 60), left(public.meritto_val(it, m ->> 'category'), 60),
                left(public.meritto_val(it, m ->> 'lead_id'), 60), left(public.meritto_val(it, m ->> 'source'), 80), v_fee,
                left(public.meritto_val(it, m ->> 'pay_ref'), 80), public.meritto_date(public.meritto_val(it, m ->> 'pay_date')), v_class, v_prob, v_dup, it)
        returning id into v_id;
        v_out := 'imported';
      elsif v_old.status = 'new' then
        update public.meritto_intake set event = left(v_ev, 60), child_name = v_name, dob = public.meritto_date(public.meritto_val(it, m ->> 'dob')),
               gender = left(public.meritto_val(it, m ->> 'gender'), 20), phone = v_phone, email = v_email,
               guardian_name = left(public.meritto_val(it, m ->> 'guardian_name'), 80), address = left(public.meritto_val(it, m ->> 'address'), 300),
               programme = v_prog, campus = left(public.meritto_val(it, m ->> 'campus'), 120), application_no = left(public.meritto_val(it, m ->> 'application_no'), 60),
               category = left(public.meritto_val(it, m ->> 'category'), 60), lead_id = left(public.meritto_val(it, m ->> 'lead_id'), 60),
               source_text = left(public.meritto_val(it, m ->> 'source'), 80), fee_amount = coalesce(v_fee, fee_amount),
               pay_ref = coalesce(left(public.meritto_val(it, m ->> 'pay_ref'), 80), pay_ref), pay_date = coalesce(public.meritto_date(public.meritto_val(it, m ->> 'pay_date')), pay_date),
               class_id = v_class, problems = v_prob, duplicate_enquiry = v_dup, raw = it, updated_at = now()
         where id = v_old.id returning id into v_id;
        v_out := 'updated';
      else
        -- already accepted or rejected: only the money details follow along
        update public.meritto_intake set fee_amount = coalesce(v_fee, fee_amount), pay_ref = coalesce(left(public.meritto_val(it, m ->> 'pay_ref'), 80), pay_ref),
               pay_date = coalesce(public.meritto_date(public.meritto_val(it, m ->> 'pay_date')), pay_date), updated_at = now() where id = v_old.id;
        v_id := v_old.id; v_out := 'updated'; v_det := 'Already ' || v_old.status || '; payment details refreshed.';
      end if;
      if v_old.id is null or v_old.status = 'new' then
        if s.auto_accept and v_class is not null and cardinality(v_prob) = 0 then
          begin
            perform public.meritto_do_accept(v_id, v_class, null); v_det := 'Added to admissions automatically.';
          exception when others then v_det := 'Waiting for review: ' || left(sqlerrm, 120);
          end;
        end if;
      end if;
    end if;
    insert into public.meritto_log (school_id, event, external_id, outcome, detail, payload, intake_id)
    values (s.school_id, left(v_ev, 60), left(v_ext, 60), v_out, v_det, v_mask, v_id);
    if v_out = 'imported' then n_imp := n_imp + 1; elsif v_out = 'updated' then n_upd := n_upd + 1; elsif v_out = 'ignored' then n_ign := n_ign + 1; else n_rej := n_rej + 1; end if;
  end loop;
  return jsonb_build_object('code', 'ok', 'imported', n_imp, 'updated', n_upd, 'ignored', n_ign, 'rejected', n_rej);
end $$;
revoke all on function public.meritto_ingest(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.meritto_ingest(text, text, jsonb) to service_role;

-- ---------------------------------------------------------------- setup (staff)
create or replace function public.meritto_setup_get() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.meritto_setting; v_school bigint := public.current_school_id();
begin
  if not app.meritto_can() then raise exception 'Only the head, the ERP coordinator or the office can set up Meritto.' using errcode = 'P0001'; end if;
  insert into public.meritto_setting (school_id) values (v_school) on conflict do nothing;
  select * into s from public.meritto_setting where school_id = v_school;
  return jsonb_build_object('enabled', s.enabled, 'has_token', s.token_hash is not null, 'token_hint', s.token_hint, 'header_name', s.header_name,
    'has_header', s.header_hash is not null, 'events', to_jsonb(s.events), 'confirmed_values', to_jsonb(s.confirmed_values),
    'confirmed_events', to_jsonb(s.confirmed_events), 'auto_accept', s.auto_accept, 'mapping', s.mapping);
end $$;

create or replace function public.meritto_setup_save(p_enabled boolean, p_events text[], p_values text[], p_conf_events text[], p_auto boolean, p_mapping jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_map jsonb := '{}'::jsonb; k text; v text; v_has boolean;
begin
  if not app.meritto_can() then raise exception 'Only the head, the ERP coordinator or the office can set up Meritto.' using errcode = 'P0001'; end if;
  insert into public.meritto_setting (school_id) values (v_school) on conflict do nothing;
  select token_hash is not null into v_has from public.meritto_setting where school_id = v_school;
  if p_enabled and not v_has then raise exception 'Create the endpoint link first.' using errcode = 'P0001'; end if;
  if p_mapping is not null and jsonb_typeof(p_mapping) = 'object' then
    for k, v in select key, value #>> '{}' from jsonb_each(p_mapping) loop
      if k in ('event','status','lead_id','application_no','child_name','dob','gender','phone','email','guardian_name','address','programme','campus','category','source','fee_amount','pay_ref','pay_date')
         and v ~ '^[A-Za-z0-9_. -]{0,80}$' then v_map := v_map || jsonb_build_object(k, btrim(v)); end if;
    end loop;
  end if;
  update public.meritto_setting set enabled = coalesce(p_enabled, enabled),
    events = coalesce((select array_agg(distinct left(btrim(x), 60)) from unnest(p_events) x where btrim(x) <> ''), '{}'),
    confirmed_values = coalesce((select array_agg(distinct left(btrim(x), 60)) from unnest(p_values) x where btrim(x) <> ''), '{}'),
    confirmed_events = coalesce((select array_agg(distinct left(btrim(x), 60)) from unnest(p_conf_events) x where btrim(x) <> ''), '{}'),
    auto_accept = coalesce(p_auto, false),
    mapping = case when v_map = '{}'::jsonb then mapping else mapping || v_map end, updated_at = now()
   where school_id = v_school;
  insert into public.meritto_log (school_id, outcome, detail) values (v_school, 'config', 'Settings saved' || case when p_enabled then ' (on)' else ' (off)' end);
end $$;

create or replace function public.meritto_rotate(p_header_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_tok text; v_hv text; v_hn text := nullif(btrim(p_header_name), '');
begin
  if not app.meritto_can() then raise exception 'Only the head, the ERP coordinator or the office can set up Meritto.' using errcode = 'P0001'; end if;
  if v_hn is not null and v_hn !~ '^[A-Za-z][A-Za-z0-9-]{1,40}$' then raise exception 'The header name can have letters, digits and dashes only.' using errcode = 'P0001'; end if;
  v_tok := 'mt_' || encode(extensions.gen_random_bytes(24), 'hex');
  if v_hn is not null then v_hv := encode(extensions.gen_random_bytes(24), 'hex'); end if;
  insert into public.meritto_setting (school_id) values (v_school) on conflict do nothing;
  update public.meritto_setting set token_hash = encode(extensions.digest(v_tok, 'sha256'), 'hex'), token_hint = left(v_tok, 7) || '...' || right(v_tok, 4),
         header_name = v_hn, header_hash = case when v_hv is null then null else encode(extensions.digest(v_hv, 'sha256'), 'hex') end, updated_at = now()
   where school_id = v_school;
  insert into public.meritto_log (school_id, outcome, detail) values (v_school, 'config', 'Endpoint link rotated' || case when v_hn is not null then ' with header ' || v_hn else '' end);
  return jsonb_build_object('token', v_tok, 'header_name', v_hn, 'header_value', v_hv);
end $$;

create or replace function public.meritto_accept(p_intake bigint, p_class bigint, p_merge bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare i public.meritto_intake; v_enq bigint;
begin
  if not app.meritto_can() then raise exception 'Only the head, the ERP coordinator or the office can review Meritto admissions.' using errcode = 'P0001'; end if;
  select * into i from public.meritto_intake where id = p_intake and school_id = public.current_school_id();
  if not found then raise exception 'That admission was not found.' using errcode = 'P0001'; end if;
  v_enq := public.meritto_do_accept(p_intake, coalesce(p_class, i.class_id), p_merge);
  if p_merge is null and p_class is not null and i.programme is not null and i.class_id is distinct from p_class then
    update public.meritto_setting set course_map = course_map || jsonb_build_object(lower(i.programme), p_class) where school_id = i.school_id;
  end if;
  return v_enq;
end $$;

create or replace function public.meritto_reject(p_intake bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.meritto_can() then raise exception 'Only the head, the ERP coordinator or the office can review Meritto admissions.' using errcode = 'P0001'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Give a reason.' using errcode = 'P0001'; end if;
  update public.meritto_intake set status = 'rejected', reject_reason = left(btrim(p_reason), 300), updated_at = now()
   where id = p_intake and school_id = public.current_school_id() and status = 'new';
  if not found then raise exception 'That admission is not waiting for review.' using errcode = 'P0001'; end if;
end $$;

revoke all on function public.meritto_setup_get(), public.meritto_setup_save(boolean, text[], text[], text[], boolean, jsonb), public.meritto_rotate(text),
  public.meritto_accept(bigint, bigint, bigint), public.meritto_reject(bigint, text) from public, anon;
grant execute on function public.meritto_setup_get(), public.meritto_setup_save(boolean, text[], text[], text[], boolean, jsonb), public.meritto_rotate(text),
  public.meritto_accept(bigint, bigint, bigint), public.meritto_reject(bigint, text) to authenticated;

-- ---------------------------------------------------------------- retention
create or replace function public.meritto_purge() returns text
language plpgsql security definer set search_path = '' as $$
declare a int; b int; c int;
begin
  update public.meritto_intake set raw = null where raw is not null and updated_at < now() - interval '30 days' and status <> 'new';
  get diagnostics a = row_count;
  update public.meritto_log set payload = null where payload is not null and received_at < now() - interval '30 days';
  get diagnostics b = row_count;
  delete from public.meritto_log where received_at < now() - interval '180 days';
  get diagnostics c = row_count;
  return format('raw cleared %s, payloads cleared %s, logs removed %s', a, b, c);
end $$;
revoke all on function public.meritto_purge() from public, anon, authenticated;
grant execute on function public.meritto_purge() to service_role;
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'meritto-purge';
  perform cron.schedule('meritto-purge', '0 22 * * *', 'select public.meritto_purge()');
exception when others then raise notice 'cron not scheduled: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
commit;
